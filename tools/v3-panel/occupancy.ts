// Post-hoc, read-only analysis of the archived R7fit regroup intervals.
// Use exact start and final active ticks. No state from the next order is used.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  unpackFormationIdx,
} from '@battlelab/simulation-core';
import { createMission, RULES_REVISION, validateScenario } from '@battlelab/scenario-schema';

const {
  values: { out },
} = parseArgs({ options: { out: { type: 'string' } } });
assert.ok(out);
const ref = JSON.parse(readFileSync('benchmarks/v3/diagnostics/assembly/R7fit.json', 'utf8'));
assert.equal(RULES_REVISION, ref.revision);
const game = createMission('grand');
game.mission!.revision = 4;
game.commanders = {
  version: 1,
  sides: [
    { aggression: 95, creativity: 90, discipline: 25 },
    { aggression: 15, creativity: 35, discipline: 85 },
  ],
};
const world = new BattleSimulation(validateScenario(game).value!, false);
const round = (v: number) => Math.round(1000 * v) / 1000;
const groups = world.mission!.current.groups;
type Points = ReturnType<BattleSimulation['inspectSlots']>;
const distance = (x: number, z: number) => Math.hypot(x, z);

function sample(group: number, points: Points) {
  const grid = new Map<number, number[]>();
  const a = world.kinematicsA;
  // Two board unit cells cover this board without key aliasing.
  const key = (x: number, z: number) => Math.floor(x / 2) + 4096 * Math.floor(z / 2);
  for (let i = 0; i < world.agentCount; i++) {
    const word = world.identityPacked[i];
    if (unpackLifecycle(word) > LifecycleState.ROUTING || world.mission!.carried[i]) continue;
    const cell = key(a[4 * i], a[4 * i + 1]);
    if (!grid.has(cell)) grid.set(cell, []);
    grid.get(cell)!.push(i);
  }
  const n = points.length;
  assert.ok(n > 0);
  let dx = 0,
    dz = 0,
    err = 0,
    away = 0,
    own = 0,
    other = 0,
    crowded = 0;
  const distances = [];
  let xx = 0,
    xz = 0,
    tx = 0,
    tz = 0;
  for (const p of points) {
    const gap = distance(p.targetX - p.x, p.targetZ - p.z);
    distances.push(gap);
    err += gap;
    xx += p.x;
    xz += p.z;
    tx += p.targetX;
    tz += p.targetZ;
    dx += p.targetX - p.x;
    dz += p.targetZ - p.z;
    if (gap < 4) continue;
    away++;
    let inside = false,
      outside = false;
    const k = key(p.targetX, p.targetZ);
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++) {
        const ids = grid.get(k + u + 4096 * v);
        if (!ids) continue;
        for (const i of ids) {
          if (i === p.member || (a[4 * i] - p.targetX) ** 2 + (a[4 * i + 1] - p.targetZ) ** 2 > 1) continue;
          if (unpackFormationIdx(world.identityPacked[i]) === group) inside = true;
          else outside = true;
        }
      }
    if (inside) own++;
    if (outside) other++;
    if (inside || outside) crowded++;
  }
  distances.sort((a, b) => a - b);
  let spread = 0,
    real = 0,
    imag = 0,
    aligned = 0;
  for (const p of points) {
    const x = p.x - xx / n,
      z = p.z - xz / n,
      u = p.targetX - tx / n,
      v = p.targetZ - tz / n;
    spread += x * x + z * z + u * u + v * v;
    real += x * u + z * v;
    imag += x * v - z * u;
    aligned += distance(x - u, z - v);
  }
  const rms = (s: number) => round(Math.sqrt(Math.max(0, s / n)));
  return {
    tick: world.tick,
    n,
    mean: round(err / n),
    median: round(distances[Math.floor(n / 2)]),
    p90: round(distances[Math.floor(0.9 * n)]),
    offset: round(distance(dx, dz) / n),
    recenteredMean: round(aligned / n),
    rms: rms(spread - 2 * real + (dx * dx + dz * dz) / n),
    centeredRms: rms(spread - 2 * real),
    rigidRms: rms(spread - 2 * distance(real, imag)),
    away,
    own,
    other,
    crowded,
  };
}
function shifts(begin: Points, end: Points) {
  const starts = new Map(begin.map((p) => [p.member, p]));
  let kept = 0,
    members = 0,
    goals = 0,
    swapped = 0;
  for (const p of end) {
    const q = starts.get(p.member);
    if (!q) continue;
    kept++;
    members += distance(q.x - p.x, q.z - p.z);
    goals += distance(q.targetX - p.targetX, q.targetZ - p.targetZ);
    if (q.slot !== p.slot) swapped++;
  }
  assert.ok(kept);
  return { kept, members: round(members / kept), goals: round(goals / kept), swapped };
}
type Attempt = { group: number; start: { tick: number }; end: { tick: number }; rejoined: boolean };
const active = new Map<
  number,
  { first: ReturnType<typeof sample>; points: Points; timeouts: number; joined: number }
>();
const checks = ref.attempts as Attempt[];
const records = [];
while (world.tick < ref.result.tick) {
  world.step();
  if (world.tick % 2400 === 0) console.log(world.tick, records.length);
  for (const [index, a] of checks.entries()) {
    const g = groups[a.group];
    if (world.tick === a.start.tick) {
      assert.equal(g.intent, 'reform');
      const points = world.inspectSlots(a.group);
      active.set(index, {
        first: sample(a.group, points),
        points,
        timeouts: g.stats.reformTimeouts,
        joined: g.stats.rejoined,
      });
    }
    if (world.tick === a.end.tick - 1) {
      assert.equal(g.intent, 'reform');
      const pending = active.get(index)!;
      const points = world.inspectSlots(a.group);
      const last = sample(a.group, points);
      records.push({
        index,
        group: a.group,
        first: pending.first,
        last,
        shift: shifts(pending.points, points),
        result: 'pending',
      });
    }
    if (world.tick === a.end.tick) {
      const pending = active.get(index)!;
      const row = records.find((r) => r.index === index)!;
      const joined = g.stats.rejoined > pending.joined;
      assert.equal(joined, a.rejoined);
      row.result = joined ? 'joined' : g.stats.reformTimeouts > pending.timeouts ? 'timeout' : 'other';
      active.delete(index);
    }
  }
}
assert.equal(active.size, 0);
assert.equal(records.length, ref.summary.orders);
assert.equal(records.filter((r) => r.result === 'timeout').length, ref.result.behavior.stats.reformTimeouts);
assert.equal(world.getStateDigest(), ref.summary.digest);
writeFileSync(out, JSON.stringify({ version: 1, digest: ref.summary.digest, records }) + '\n', {
  flag: 'wx',
});
console.log('Matched', records.length, world.getStateDigest());
