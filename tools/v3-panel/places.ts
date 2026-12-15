// Offline only. Inspect the space around actual assigned places at the
// last active tick of each attempt. No intervention in world or orders.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  unpackFormationIdx,
} from '@battlelab/simulation-core';
import { getPresetById, missionVariant, RULES_REVISION, validateScenario } from '@battlelab/scenario-schema';
assert(process.argv[2], 'Pass a new observation output path');
const source = JSON.parse(readFileSync('benchmarks/v3/diagnostics/space/classic9.json', 'utf8'));
assert.equal(source.summary.revision, RULES_REVISION);
const raw = missionVariant(getPresetById('siege_10k')!);
raw.mission!.revision = 7;
const w = new BattleSimulation(validateScenario(raw).value!, false);
const round = (n: number) => Math.round(n * 100) / 100;
const samples = [];
const selected = new Set(
  w.formations.filter((f) => f.armyId === 0 && !source.people[f.index].specialist).map((f) => f.index),
);
// Both vanguards leave play before the late screenshot times. Show
// those same two groups on approach, apart from the attempt samples.
const marks = [1200, 2400];
function inspect(group: number) {
  const f = w.formations[group],
    g = w.mission!.current.groups[group];
  const current = w
    .inspectSlots(group)
    .filter((c) => !c.seated && unpackLifecycle(w.identityPacked[c.member]) === LifecycleState.ALIVE);
  const distances = current.map((c) => c.distance).sort((a, b) => a - b);
  assert(current.length > 0);
  const median = (distances[(current.length - 1) >> 1] + distances[current.length >> 1]) / 2;
  const raw = current.map((c) => [
    c.member,
    c.slot,
    round(c.x),
    round(c.z),
    round(c.targetX),
    round(c.targetZ),
  ]);
  const tally = { same: 0, ally: 0, other: 0, clear: 0 };
  const who: Record<string, number> = {};
  let beyond = 0,
    total = 0,
    farSum = 0;
  const pose = w.kinematicsA;
  // -2 means a small gap. -1 means no other active member within a unit.
  const neighbor: number[] = [];
  for (const c of current) {
    total += Math.min(50, c.distance);
    if (c.distance < 4) {
      neighbor.push(-2);
      continue;
    }
    beyond++;
    farSum += Math.min(50, c.distance);
    let nearest = -1,
      r2 = 1;
    for (let i = 0; i < w.agentCount; i++) {
      if (
        i === c.member ||
        unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE ||
        w.mission!.carried[i]
      )
        continue;
      const d = pose[i * 4] - c.targetX;
      if (d * d >= r2) continue;
      const e = pose[i * 4 + 1] - c.targetZ,
        k = d * d + e * e;
      if (k < r2) {
        r2 = k;
        nearest = unpackFormationIdx(w.identityPacked[i]);
      }
    }
    neighbor.push(nearest);
    if (nearest < 0) tally.clear++;
    else {
      who[String(nearest)] = (who[String(nearest)] || 0) + 1;
      if (group === nearest) tally.same++;
      else if (w.formations[nearest].armyId === f.armyId) tally.ally++;
      else tally.other++;
    }
  }
  return {
    tick: w.tick,
    group,
    name: f.name,
    intent: g.intent,
    n: current.length,
    mean: round(total / Math.max(1, current.length)),
    median: round(median),
    p90: round(distances[Math.ceil(current.length * 0.9) - 1]),
    beyond,
    errShare: round(farSum / Math.max(0.001, total)),
    tally,
    who,
    neighbor,
    guide: round(Math.hypot(f.centroidX - f.anchorX, f.centroidZ - f.anchorZ)),
    raw,
  };
}
while (w.winnerArmyId < 0 && w.tick < source.summary.tick) {
  w.step();
  for (const a of source.attempts)
    if (a.end.tick === w.tick + 1 && selected.has(a.group)) {
      samples.push({ ...inspect(a.group), finished: a.rejoined, attemptEnd: a.end.tick });
    }
  if (marks.includes(w.tick)) for (const i of [1, 6]) samples.push(inspect(i));
  if (w.tick % 1200 === 0) console.log('tick', w.tick, 'samples', samples.length);
}
assert.equal(w.getStateDigest(), source.summary.digest);
assert.equal(samples.length, source.summary.ordinary[0].orders + marks.length * 2);
const names = w.formations.map((f) => f.name);
writeFileSync(
  process.argv[2],
  JSON.stringify({ revision: RULES_REVISION, digest: w.getStateDigest(), names, samples }) + '\n',
  {
    flag: 'wx',
  },
);
