import { mkdirSync, writeFileSync, renameSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { serializeScenario, parseScenarioJson } from '@battlelab/scenario-schema';
import { fixtures, type Fixture } from './manifest.js';
import { Audit } from './audit.js';

const { values: v } = parseArgs({
  options: {
    out: { type: 'string', default: 'test-results/v3-lab' },
    series: { type: 'string' },
    cases: { type: 'string' },
    repeat: { type: 'boolean' },
    pilot: { type: 'boolean' },
    export: { type: 'boolean' },
  },
});
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const code = ['pnpm-lock.yaml'];
for (const dir of ['content/units', 'content/formations', 'content/factions'])
  for (const file of readdirSync(dir).sort()) if (file.endsWith('.json')) code.push(join(dir, file));
for (const d of [
  'packages/simulation-core/src',
  'packages/scenario-schema/src',
  'packages/terrain/src',
  'tools/v3-lab',
]) {
  for (const x of readdirSync(d, { recursive: true, encoding: 'utf8' }).sort())
    if (x.endsWith('.ts')) code.push(join(d, x));
}
const source = sha(code.map((f) => f + ' ' + sha(readFileSync(f, 'utf8'))).join('\n'));
const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const changes = execFileSync('git', ['status', '--porcelain', '--', ...code], { encoding: 'utf8' });
if (changes && !v.pilot) throw Error('Record the source first, or use --pilot for unqualified diagnostics');
const quota = '/sys/fs/cgroup/cpu.max';
const env = {
  system: os.platform(),
  arch: os.arch(),
  cpu: os.cpus()[0].model,
  quota: existsSync(quota) ? readFileSync(quota, 'utf8').trim() : null,
  node: process.version,
  v8: process.versions.v8,
  build: head,
};
const cast = (n: number) => Math.round(n * 1000) / 1000;
const mem = (tick: number) => {
  const { heapUsed, rss, arrayBuffers } = process.memoryUsage();
  return [tick, ...[heapUsed, rss, arrayBuffers].map((n) => cast(n / 1048576))];
};
const chosen = fixtures().filter(
  (f) =>
    (!v.series || v.series.split(',').includes(f.series)) && (!v.cases || v.cases.split(',').includes(f.id)),
);
assert.ok(chosen.length > 0, 'No fixtures');
assert.equal(new Set(chosen.map((f) => f.id)).size, chosen.length);
if (v.cases) assert.equal(chosen.length, new Set(v.cases.split(',')).size, 'Unknown case name');
mkdirSync(v.out, { recursive: true });
console.log('Cases', chosen.length, source, env.node, env.build, v.pilot ? 'diagnostic' : 'record');
let failed = 0;
function measure({ scene, id, series }: Fixture) {
  const parsed = parseScenarioJson(serializeScenario(scene));
  assert.ok(parsed.ok && parsed.value?.mission, id + ' ' + parsed.errors.join(', '));
  const json = serializeScenario(parsed.value),
    input = sha(json);
  const path = join(v.out, id + '.json');
  if (v.export) {
    writeFileSync(join(v.out, id + '.battlelab.json'), json);
    return;
  }
  const prev = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
  if (prev) {
    assert.equal(source, prev.source, 'Code changed, use a new evidence directory');
    assert.equal(input, prev.input);
    assert.equal(env.node, prev.env.node);
    assert.equal(!!v.pilot, prev.diagnostic);
    if (!v.repeat) {
      if (prev.failed.length) failed++;
      console.log('Recovered', id, prev.result.digest);
      return;
    }
  }
  global.gc?.();
  const start = performance.now(),
    cpu = process.cpuUsage();
  const w = new BattleSimulation(parsed.value, false);
  const audit = new Audit(w);
  const clock = parsed.value.mission.seconds * 20;
  const steps: number[] = [],
    samples = [mem(0)];
  const initMs = performance.now() - start;
  while (w.tick < clock && w.winnerArmyId === -1) {
    const at = performance.now();
    w.step();
    steps.push(performance.now() - at);
    audit.step();
    if (w.tick % 1200 === 0) {
      samples.push(mem(w.tick));
      if (series === 'stress')
        console.log('T+', w.tick / 20, w.mission!.current.score.present.join('/'), samples.at(-1)![1]);
    }
  }
  const result = audit.finish();
  const elapsed = performance.now() - start;
  const used = process.cpuUsage(cpu);
  const issues = Object.keys(result.failures);
  const { behavior: b, motion: m } = result;
  if (series === 'stress') {
    if (w.tick !== 24000) issues.push('early finish');
    if (!result.outcome.present.every((n) => n > 0)) issues.push('presence');
    if (m.maxAvenues < 2 || m.maxContested < 2 || !m.contactAndMovement || !m.central)
      issues.push('concurrent streets');
    if (!m.changed || !b.reserves.every((n) => n > 0) || b.delivered !== scene.mission!.orders.length)
      issues.push('orders');
    if (!m.movingAndDelivery || !b.stats.donated) issues.push('transfer');
    if (!m.commandedLate || m.lateTravel < 5) issues.push('late movement');
  }
  if (scene.mission!.opening === 'sealed' && result.outcome.arrived[0]) issues.push('sealed entry');
  if (/^gate-(traffic|river)(-extended)?$/.test(id)) {
    const asked = scene.mission!.orders.filter((o) => o.order === 'leave').map((o) => o.group);
    const selected = m.transit.filter((t) => asked.includes(t.id));
    if (selected.length !== 2 || !selected.some((row) => row.insideOnce))
      issues.push('absent return request');
    const reverse = selected.reduce((count, r) => count + r.back, 0);
    const entrants = selected.reduce((count, r) => count + r.insideOnce, 0);
    if (reverse < 100 || reverse < 0.8 * entrants) issues.push('insufficient return across opening');
    if (id.endsWith('-extended')) {
      const completed = selected.reduce((count, r) => count + r.completed, 0);
      if (!completed || completed < 0.9 * reverse) issues.push('insufficient physical exit after return');
      if (selected.some((r) => r.departing > 0)) issues.push('return order unfinished');
    }
  }
  if (m.nearbyPeak === null) issues.push('no spacing sample');
  const runtime = cast(steps.reduce((sum, x) => sum + x, 0));
  steps.sort((a, b) => a - b);
  const p = (q: number) => cast(steps[Math.min(steps.length - 1, Math.floor(q * steps.length))]);
  samples.push(mem(w.tick));
  global.gc?.();
  const stats = {
    initMs: cast(initMs),
    elapsedMs: cast(elapsed),
    cpuMs: cast((used.user + used.system) / 1000),
    stepMs: runtime,
    p50: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
    max: p(1),
    slow: steps.filter((n) => n > 50).length,
    gc: !!global.gc,
    samples,
    live: mem(w.tick),
  };
  const record = {
    version: 1,
    diagnostic: !!v.pilot,
    env,
    source,
    input,
    id,
    series,
    stats,
    result,
    failed: issues,
  };
  if (prev) {
    assert.deepEqual(prev.result, result, 'Repeat conflict ' + id);
    assert.deepEqual(prev.failed, record.failed);
    writeFileSync(join(v.out, id + '.repeat.json'), JSON.stringify(record) + '\n');
  } else {
    writeFileSync(path + '.tmp', JSON.stringify(record) + '\n');
    renameSync(path + '.tmp', path);
  }
  if (issues.length) failed++;
  console.log(
    id,
    w.tick,
    result.outcome.winner,
    result.outcome.reason,
    result.outcome.present.join('/'),
    result.digest,
    issues.length ? issues.join(',') : 'OK',
    stats.p95,
    stats.elapsedMs / 1000,
  );
}
for (const f of chosen) measure(f);
console.log('Complete', chosen.length, 'with observations requiring review', failed);
if (failed) process.exitCode = 1;
