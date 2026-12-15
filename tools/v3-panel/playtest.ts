import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { fixtures } from '../v3-lab/manifest.js';
import type { Audit } from '../v3-lab/audit.js';

const {
  values: { dir, out },
} = parseArgs({
  options: { dir: { type: 'string' }, out: { type: 'string', default: 'benchmarks/v3/playtest' } },
});
const source = '56be6d54bda397f5362bb6c3a1adc84767ad9ccb0ab5ffe0580360f539a08753';
const builds = new Set([
  'cc109516850eb70b4fb2e3c76a82dbec347b1bff',
  'd888624a499b4c0746d6a14e01d438bb3ba6f91b',
]);
const fields = ['crossroads', 'ridge', 'junction'];
const court = ['contest', 'open', 'sealed'].map((key) => 'court-320901-' + key);
const repeated = [
  'gate-switch',
  'gate-traffic',
  'gate-river',
  'ridge-mounted',
  'district-stress',
  'peer',
  ...court,
];
const ids = [
  ...fields,
  'gate',
  'district',
  'crossroads-drills',
  'gate-sealed',
  'gate-traffic-extended',
  'gate-river-extended',
  ...repeated,
];
const manifest = new Map(fixtures().map((f) => [f.id, f]));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const path = join(out, 'r7');
const saved = dir
  ? []
  : readFileSync(path + '.ndjson', 'utf8')
      .trimEnd()
      .split('\n');
const rows: string[] = [];
const overview = ids.map((id) => {
  const fixture = manifest.get(id)!;
  fixture.scene.mission!.revision = 7;
  const parsed = parseScenarioJson(serializeScenario(fixture.scene));
  assert.ok(parsed.ok && parsed.value?.mission, id);
  const game = parsed.value,
    options = parsed.value.mission;
  const input = sha(serializeScenario(game));
  function read(suffix = '') {
    const line = dir ? readFileSync(join(dir, id + suffix + '.json'), 'utf8').trimEnd() : saved[rows.length];
    const item = JSON.parse(line);
    assert.equal(item.id, id);
    assert.equal(item.version, 1);
    assert.equal(item.series, fixture.series);
    assert.equal(item.diagnostic, false);
    assert.equal(item.source, source);
    assert.equal(item.input, input);
    assert.ok(builds.has(item.env.build));
    assert.deepEqual(item.failed, []);
    assert.deepEqual(item.result.failures, {});
    rows.push(line);
    return item.result as ReturnType<Audit['finish']>;
  }
  const r = read();
  if (repeated.includes(id)) assert.deepEqual(read('.repeat'), r, 'Repeat mismatch ' + id);
  const { roll: a, outcome: o, motion: m, behavior: b, tasks } = r;
  assert.match(r.digest, /^[a-f0-9]{16}$/);
  assert.ok(r.tick > 0 && r.tick <= options.seconds * 20 && o.reason && [0, 1, 2].includes(o.winner));
  assert.equal(a.rendered, null);
  assert.ok(tasks.paths.maxServed <= 2 && tasks.policy.maxServed <= 8 && !tasks.paths.exhausted);
  assert.ok(m.nearby[1] > 0 && m.nearbyPeak !== null);
  assert.equal(r.perGroup.length, game.formations.length);
  for (const i of [0, 1] as const) {
    const team = game.formations.filter((f) => f.armyId === i);
    const count = team.reduce((sum, f) => sum + f.count, 0);
    assert.equal(a.assigned[i], count);
    assert.equal(o.present[i] + o.withdrawn[i] + a.out[i], count);
    assert.equal(a.independent[i], team.length);
    assert.ok(a.participants[i] >= 0 && a.participants[i] <= count);
    const releases = b.releases.filter((d) => d.team === i);
    assert.equal(b.reserves[i], releases.length);
    for (const d of releases)
      if (d.cause === 'report')
        assert.ok(
          d.observed >= 0 &&
            d.received - d.observed >= 20 &&
            d.received <= d.tick &&
            d.tick - d.observed < 120 &&
            b.messagesReceived[i] > 0,
        );
    if (fields.includes(id)) {
      assert.ok(a.participants[i] >= count * 0.1 && a.groupsInPlay[i] >= 3);
      if (team.some((f) => f.duty === 'reserve')) assert.ok(b.reserves[i] > 0);
    }
  }
  if (options.opening === 'sealed') assert.equal(o.arrived[0], 0);
  if (id === 'gate-switch') {
    const [first, second, last] = m.topology;
    assert.equal(m.topology.length, 3);
    assert.deepEqual(first, [0, 4]);
    assert.deepEqual(second, [800, 4, 5]);
    assert.ok(last[0] > second[0] && last.length === 2 && last[1] === 5);
  }
  if (id === 'district-stress') {
    assert.equal(r.tick, 24000);
    assert.deepEqual(a.transports, [36, 24]);
    assert.ok(m.maxContested >= 2 && m.maxAvenues >= 2 && m.contactAndMovement > 0 && m.central && m.changed);
    assert.ok(m.movingAndDelivery && b.stats.donated > 0 && b.stats.donated === b.stats.received);
    assert.ok(o.present.every((n) => n > 0) && b.reserves.every((n) => n > 0));
    assert.equal(b.delivered, 132);
    assert.equal(b.delivered, options.orders.length);
    assert.ok(m.commandedLate && m.lateTravel >= 5);
  }
  if (id === 'ridge-mounted') {
    const riders = game.formations.flatMap((f, i) => (f.rider === 'outrider' ? [r.perGroup[i]] : []));
    assert.equal(riders.length, 2);
    // Cumulative group travel, tokens spent and participating members.
    assert.ok(riders.every((row) => Number(row[9]) > 5 && Number(row[15]) > 0 && Number(row[16]) > 0));
  }
  let returns;
  if (/^gate-(traffic|river)/.test(id)) {
    const asked = options.orders.filter((o) => o.order === 'leave').map((o) => o.group);
    const subset = m.transit.filter((t) => asked.includes(t.id));
    assert.equal(subset.length, 2);
    const sum = (key: 'insideOnce' | 'back' | 'completed' | 'departing') =>
      subset.reduce((n, t) => n + t[key], 0);
    const entered = sum('insideOnce'),
      back = sum('back'),
      exited = sum('completed'),
      pending = sum('departing');
    assert.ok(back >= 100 && back >= 0.8 * entered && exited <= back && back <= entered);
    if (id.endsWith('-extended')) assert.ok(exited >= 0.9 * back && !pending);
    returns = { entered, back, exited, pending };
  }
  return {
    id,
    seconds: r.tick / 20,
    winner: o.winner,
    reason: o.reason,
    digest: r.digest,
    participants: a.participants,
    groups: a.groupsInPlay,
    reserves: b.reserves,
    returns,
  };
});
const raw = rows.join('\n') + '\n';
const summary = JSON.stringify({ revision: 7, source, sha256: sha(raw), repeated, overview }, null, 2) + '\n';
if (dir) {
  writeFileSync(path + '.ndjson', raw, { flag: 'wx' });
  writeFileSync(path + '.json', summary, { flag: 'wx' });
} else {
  assert.equal(saved.length, rows.length);
  assert.equal(readFileSync(path + '.json', 'utf8'), summary);
}
console.log('Verified', ids.length, 'playtest cases and', repeated.length, 'fresh-world repeats');
