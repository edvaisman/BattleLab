/** Test Gemini's empty-quiver diagnosis in the actual profile game.
 * Only the offline runs explicitly opt in. The single-review test returns
 * to the regular planner by loading its post-review snapshot in a fresh world. */
import assert from 'node:assert/strict';
import { FIELD_RULES, profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';
import { enableEmptyQuiverClear } from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';

const cfg = profileGame('v3_contested_ridge', 18100000)!;
cfg.mission!.generals = ['balanced-v1', 'disciplined-v1'];
// Ridge also has a historical v4 setup. Use the field launcher’s rules.
cfg.mission!.commandRules = FIELD_RULES;
const unit = 'side0_5';
const trigger = 3405;
const i = cfg.formations.findIndex((f) => f.id === unit);
assert(i >= 0);
const group = (w: BattleSimulation) => w.mission!.current.groups[i];

function make(enabled: boolean, cp?: SimSnapshot) {
  const w = new BattleSimulation(structuredClone(cfg), false);
  if (enabled) enableEmptyQuiverClear(w);
  if (cp) w.resumeMission(structuredClone(cp));
  return w;
}
function position(w: BattleSimulation) {
  const f = w.formations[i],
    g = group(w);
  const a = g.field!.order,
    leg = g.field!.leg;
  return {
    tick: w.tick,
    alive: f.aliveCount,
    stock: g.tokens,
    x: f.centroidX,
    z: f.centroidZ,
    task: a.task,
    method: a.method,
    order: a.tick,
    anchor: [a.x, a.z],
    intent: g.intent,
    target: leg ? [leg.x, leg.z] : null,
    reason: g.reason,
  };
}
function counts(w: BattleSimulation) {
  return {
    alive: [0, 1].map((s) => w.formations.reduce((n, f) => n + (f.armyId === s ? f.aliveCount : 0), 0)),
    bows: Object.fromEntries(
      w.formations
        .filter((f) => w.mission!.current.groups[f.index].field?.gear.volley === 'bow')
        .map((f) => [f.id, f.aliveCount]),
    ),
  };
}
function finish(w: BattleSimulation) {
  while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) w.step();
  assert(w.winnerArmyId >= 0);
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    control: w.mission!.current.score.controlTicks,
    archers: w.formations[i].aliveCount,
    ...counts(w),
    digest: w.getStateDigest(),
  };
}

const live = make(false);
while (live.tick < trigger - 1) live.step();
const checkpoint = live.captureSnapshot();
const common = live.getStateDigest();
const ordinary = make(false, checkpoint),
  continuous = make(true, checkpoint);
assert.equal(ordinary.getStateDigest(), common);
assert.equal(continuous.getStateDigest(), common);
const before = position(live);
for (const world of [live, ordinary, continuous]) world.step();
assert.equal(ordinary.getStateDigest(), live.getStateDigest());
const original = position(ordinary),
  revised = position(continuous);
assert.equal(original.stock, 0);
assert.equal(group(live).field!.gear.volley, 'bow');
assert.equal(original.intent, 'join');
assert.equal(revised.intent, original.intent);
assert.deepEqual(ordinary.mission!.current.generalDecision, continuous.mission!.current.generalDecision);
for (const [j, g] of ordinary.mission!.current.groups.entries()) {
  const other = continuous.mission!.current.groups[j];
  assert.deepEqual(g.field!.order, other.field!.order);
  if (j !== i) assert.deepEqual(g.field!.leg, other.field!.leg);
}
assert(original.target && revised.target);
assert.equal(original.target[0], revised.target[0]);
assert(original.target[1] < before.z);
assert(Math.abs(revised.target[1] - before.z) < 0.5);
console.error('Same command, two destinations', before.z, original.target[1], revised.target[1]);

// Both experimental branches share the first change of direction. A fresh
// unmodified simulation keeps that accepted leg and makes all later choices.
const once = make(false, continuous.captureSnapshot());
assert.equal(once.getStateDigest(), continuous.getStateDigest());
const steps = [];
let reissued: { tick: number; once: number; ongoing: number } | undefined;
let firstMotion: number | undefined, firstLossDifference: number | undefined;
const support = ordinary.formations[i];
while (
  ordinary.tick < Math.min(trigger + 500, cfg.mission!.seconds * 20) &&
  ordinary.winnerArmyId < 0 &&
  continuous.winnerArmyId < 0
) {
  ordinary.step();
  continuous.step();
  once.step();
  if (!reissued) {
    const a = group(once).field!.leg,
      b = group(continuous).field!.leg;
    if (a && b && a.z !== b.z) reissued = { tick: once.tick, once: a.z, ongoing: b.z };
  }
  let sum = 0,
    n = 0;
  for (let j = support.startAgentIdx; j < support.startAgentIdx + support.initialCount; j++) {
    if (ordinary.hp[j] <= 0 || continuous.hp[j] <= 0) continue;
    sum += continuous.kinematicsA[4 * j + 1] - ordinary.kinematicsA[4 * j + 1];
    n++;
  }
  if (n && sum / n >= 1) firstMotion ??= ordinary.tick;
  if (support.aliveCount !== continuous.formations[i].aliveCount) firstLossDifference ??= ordinary.tick;
  if ([20, 100, 250, 500].includes(ordinary.tick - trigger)) {
    steps.push({
      tick: ordinary.tick,
      samePeople: n,
      meanSeparationZ: n ? sum / n : null,
      originalAlive: support.aliveCount,
      revisedAlive: continuous.formations[i].aliveCount,
      onceAlive: once.formations[i].aliveCount,
    });
  }
}
assert(firstMotion && firstLossDifference && reissued);
while (
  ordinary.winnerArmyId < 0 &&
  once.winnerArmyId < 0 &&
  continuous.winnerArmyId < 0 &&
  ordinary.tick < cfg.mission!.seconds * 20
) {
  ordinary.step();
  once.step();
  continuous.step();
}
const commonTime = {
  tick: ordinary.tick,
  ordinary: counts(ordinary),
  once: counts(once),
  continuous: counts(continuous),
};
const baseline = finish(live);
assert.deepEqual(finish(ordinary), baseline);
const single = finish(once);
const ongoing = finish(continuous);
assert.equal(baseline.digest, '1bde4edb25880095');
assert.equal(baseline.archers, 30);
assert.equal(ongoing.archers, 101);
assert.equal(ongoing.winner, baseline.winner);
assert.deepEqual(ongoing.control, baseline.control);

// Exchange the two Generals on the same board. Measure the first different
// instruction and both armies at the same time, including a possible no-op.
function mirrorCheck() {
  const swapped = structuredClone(cfg);
  swapped.mission!.generals = ['disciplined-v1', 'balanced-v1'];
  const a = new BattleSimulation(structuredClone(swapped), false);
  const b = new BattleSimulation(structuredClone(swapped), false);
  enableEmptyQuiverClear(b);
  let first: { tick: number; unit: string; stock: number; previous: number; revised: number } | undefined;
  while (a.winnerArmyId < 0 && b.winnerArmyId < 0 && a.tick < swapped.mission!.seconds * 20) {
    a.step();
    b.step();
    if (first) continue;
    for (const f of a.formations) {
      const g = a.mission!.current.groups[f.index],
        h = b.mission!.current.groups[f.index];
      const old = g.field!.leg,
        alt = h.field!.leg;
      if (old && alt && old.z !== alt.z) {
        first = { tick: a.tick, unit: f.id, stock: g.tokens, previous: old.z, revised: alt.z };
        assert.equal(g.field!.gear.volley, 'bow');
        assert.equal(g.tokens, 0);
        break;
      }
    }
  }
  const commonTime = { tick: a.tick, ordinary: counts(a), revised: counts(b) };
  const original = finish(a),
    revised = finish(b);
  assert.equal(original.digest, '033826a8dbdec59e');
  return { generals: swapped.mission!.generals, first: first ?? null, commonTime, original, revised };
}

console.log(
  JSON.stringify(
    {
      field: FIELD_RULES,
      map: cfg.id,
      seed: cfg.seed,
      generals: cfg.mission!.generals,
      unit,
      common,
      before,
      original,
      revised,
      reissued,
      commonTime,
      firstMotion,
      firstLossDifference,
      steps,
      baseline,
      single,
      ongoing,
      mirror: mirrorCheck(),
    },
    null,
    2,
  ),
);
