/** Exploratory controls and independent starts. Never feed these results back into selection. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { PairResult } from './match.js';
import { readLedger } from './ledger.js';
import { pairedDifference, summarize } from './summary.js';

const { values } = parseArgs({
  options: {
    runs: { type: 'string' },
    out: { type: 'string' },
    workers: { type: 'string', default: '4' },
  },
});
const base = 'benchmarks/v3/neural';
const out = values.out ?? base;
const file = (name: string) => join(out, 'replication' + name);
const read = (path: string) => readFileSync(path, 'utf8');
const rows = (path: string): PairResult[] =>
  read(path)
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const woods = 'neon_long_orchard_wooded';
const primary = ['v3_district', 'neon_salt_plain_standard', woods];
const experiments = ['release-only', 'zero-memory', '173-0', '173-40', '174-0', '174-40', '175-0', '175-40'];
const run = values.runs;
const training = readLedger(join(base, 'training.json'));
const bundle = 'packages/simulation-core/src/v3/neural/weights.json';
assert.equal(hash(bundle), training.deployed_sha256);
const sources: Record<string, string> = {};
const collected: (PairResult & { experiment: string })[] = [];
if (run) {
  assert(values.out && !existsSync(out), 'Use a fresh output directory');
  mkdirSync(out, { recursive: true });
  for (const seed of [173, 174, 175]) {
    const dir = join(run, seed === 173 ? 'mixed' : 'rep-' + seed);
    const ledger = join(out, 'ledger-' + seed + '.json');
    execFileSync('python3', ['-B', 'tools/neural/training_log.py', dir, '--selected', '40', '--out', ledger]);
    if (seed === 173) assert.deepEqual(JSON.parse(read(ledger)), training);
    for (const update of [0, 40]) {
      const name = seed + '-' + update;
      const actor = join(out, name + '.json');
      execFileSync('python3', [
        '-B',
        'tools/neural/freeze.py',
        join(dir, 'policy-' + String(update).padStart(4, '0') + '.json'),
        actor,
      ]);
      sources[name] = hash(actor);
    }
  }
} else {
  Object.assign(sources, JSON.parse(read(file('.json'))).sources);
  for (const row of read(file('.jsonl')).trim().split('\n')) collected.push(JSON.parse(row));
}
for (const seed of [173, 174, 175]) {
  const info = seed === 173 ? training : readLedger(join(out, 'ledger-' + seed + '.json'));
  assert.deepEqual(info.config, { ...training.config, seed });
  assert.equal(info.selected_games, 1920);
  assert.equal(info.selected, 40);
  assert.equal(info.updates.length, seed === 173 ? 100 : 40);
  for (const [id, total] of Object.entries(training.by_map))
    assert.equal(info.by_map[id] * training.games, total * info.games);
  assert.equal(sources[seed + '-0'], info.initial_sha256);
  assert.equal(sources[seed + '-40'], info.deployed_sha256);
}
assert.equal(new Set(Object.values(sources)).size, 6);
const reference = rows(join(base, 'fair/pairs.jsonl')).filter((r) => r.id === woods);
const reports = [];
let count = 0;
for (const experiment of experiments) {
  const control = experiment === 'release-only' || experiment === 'zero-memory';
  const pairs = control ? 100 : 24;
  const first = control ? 20000000 : 21000000;
  const ids = control ? [woods] : primary;
  if (run) {
    const dir = join(out, experiment);
    const candidate = control ? experiment : experiment === '173-40' ? 'neural-v1' : dir + '.json';
    execFileSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'tools/neural/bench.ts',
        '--candidate',
        candidate,
        '--out',
        dir,
        '--pairs',
        String(pairs),
        '--first',
        String(first),
        '--workers',
        values.workers,
        ...ids,
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
    const config = JSON.parse(read(join(dir, 'summary.json'))).config;
    assert.deepEqual(config, {
      first,
      pairs,
      ids,
      opponent: 'fair',
      candidate:
        experiment === 'release-only'
          ? experiment
          : {
              mode: control ? 'zero-memory' : 'neural-v1',
              sha256: control ? training.deployed_sha256 : sources[experiment],
            },
    });
    collected.push(...rows(join(dir, 'pairs.jsonl')).map((r) => ({ experiment, ...r })));
  }
  const byGame = (name: string, id: string) => collected.filter((r) => r.experiment === name && r.id === id);
  for (const id of ids) {
    const sample = byGame(experiment, id);
    assert.equal(sample.length, pairs);
    for (const [i, r] of sample.entries()) assert.equal(r.seed, first + i);
    const difference = control
      ? pairedDifference(reference, sample)
      : experiment.endsWith('-40')
        ? pairedDifference(sample, byGame(experiment.replace('-40', '-0'), id))
        : undefined;
    reports.push({ experiment, ...summarize(sample), difference });
    count += sample.length;
  }
  console.log('Verified', experiment, ids.length * pairs, 'pairs');
}
assert.equal(collected.length, count);
assert.equal(count, 632);
const report = JSON.stringify({ sources, reports }, null, 2) + '\n';
if (run) {
  writeFileSync(file('.jsonl'), collected.map((r) => JSON.stringify(r) + '\n').join(''));
  writeFileSync(file('.json'), report);
} else assert.equal(read(file('.json')), report, 'Supplemental report does not match paired rows');
console.log('Verified', 2 * count, 'additional games.');
