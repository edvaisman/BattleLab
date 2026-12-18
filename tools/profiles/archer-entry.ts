/** One order test. Choose the first fresh press on a spent bow group with
 * insufficient presence BEFORE knowing whether the movement correction fires.
 * Compare both paths from the last shared tick. No later order is treated. */
import assert from 'node:assert/strict';
import { BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';
import {
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';
import {
  enableEmptyQuiverClear,
  isPressOrder,
} from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { schedule, startConfig, type Start } from './archer-battles.js';

export function requiredInside(active: number) {
  return Math.max(1, Math.ceil(0.62 * active));
}
function candidates(w: BattleSimulation) {
  const s = w.mission!.current;
  return w.formations
    .filter((f) => {
      const g = s.groups[f.index];
      return (
        g.field!.gear.volley === 'bow' &&
        g.tokens === 0 &&
        g.active > 0 &&
        f.aliveCount > 0 &&
        !f.isRouting &&
        !g.lock &&
        g.field!.inside < requiredInside(g.active)
      );
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
const group = (w: BattleSimulation, i: number) => w.mission!.current.groups[i];
function restore(w: BattleSimulation, cp: SimSnapshot, except?: number) {
  const fork = new BattleSimulation(structuredClone(w.scenario), false);
  const formations =
    except === undefined ? undefined : w.formations.filter((f) => f.index !== except).map((f) => f.id);
  enableEmptyQuiverClear(fork, { formations });
  fork.resumeMission(structuredClone(cp));
  return fork;
}
export function position(w: BattleSimulation, i: number) {
  const g = group(w, i),
    f = w.formations[i];
  const [a, b] = w.mission!.current.score.controlTicks!;
  return { inside: g.field!.inside, alive: f.aliveCount, margin: f.armyId ? b - a : a - b };
}
type State = ReturnType<typeof position>;
export function track(initial: State) {
  return { peak: initial.inside, entry: 0, peopleTicks: 0, last: initial };
}
export function sameOrder(w: BattleSimulation, tick: number, i: number) {
  const g = group(w, i);
  return (
    g.field!.order.tick === tick && !g.lock && !w.formations[i].isRouting && !!w.formations[i].aliveCount
  );
}
export function record(s: ReturnType<typeof track>, run: BattleSimulation, i: number, need: number) {
  const v = position(run, i);
  s.last = v;
  s.peopleTicks += v.inside;
  s.peak = Math.max(s.peak, v.inside);
  if (!s.entry && v.inside >= need) s.entry = run.tick;
}
function outcome(w: BattleSimulation) {
  while (w.winnerArmyId < 0 && w.tick < w.scenario.mission!.seconds * 20) w.step();
  assert(w.winnerArmyId >= 0);
  return {
    winner: w.winnerArmyId,
    tick: w.tick,
    control: w.mission!.current.score.controlTicks!.slice(),
    digest: w.getStateDigest(),
  };
}
function test(w: BattleSimulation, i: number, cp: SimSnapshot, initial: State, need: number) {
  const t = w.tick;
  const other = restore(w, cp, i);
  const check = restore(w, cp);
  other.step();
  check.step();
  assert.equal(check.getStateDigest(), w.getStateDigest());
  assert.deepEqual(w.mission!.current.generalDecision, other.mission!.current.generalDecision);
  for (const [j, g] of w.mission!.current.groups.entries()) {
    const h = group(other, j);
    assert.deepEqual(g.field!.order, h.field!.order);
    if (i !== j) assert.deepEqual(g.field!.leg, h.field!.leg);
  }
  const standard = track(initial),
    follow = track(initial);
  let last = t - 1,
    firstTargetChange = 0;
  for (let step = 0; step < 400; step++) {
    if (step > 0) {
      if (w.winnerArmyId >= 0 || other.winnerArmyId >= 0) break;
      w.step();
      other.step();
    }
    if (!sameOrder(w, t, i) || !sameOrder(other, t, i)) break;
    last = w.tick;
    if (!firstTargetChange && group(w, i).field!.leg?.z !== group(other, i).field!.leg?.z)
      firstTargetChange = w.tick;
    for (const [s, run] of [
      [standard, w],
      [follow, other],
    ] as const) {
      record(s, run, i, need);
    }
  }
  // Replay exactly the joint window. Restore the usual experiment before
  // either side receives another assignment, or at 20 seconds, whichever comes first.
  let challenger = restore(w, cp, i);
  while (challenger.tick < last) challenger.step();
  if (challenger.tick === other.tick) assert.equal(challenger.getStateDigest(), other.getStateDigest());
  if (challenger.winnerArmyId < 0) {
    const resumed = restore(challenger, challenger.captureSnapshot());
    assert.equal(resumed.getStateDigest(), challenger.getStateDigest());
    challenger = resumed;
  }
  const result = outcome(challenger);
  const ordinary = outcome(w);
  if (!firstTargetChange) assert.deepEqual(result, ordinary);
  return {
    unit: w.formations[i].id,
    side: w.formations[i].armyId,
    t,
    last,
    need,
    initial,
    standard,
    follow,
    firstTargetChange,
    result,
    ordinary,
  };
}
export function probe(start: Start) {
  const w = new BattleSimulation(startConfig(start), false);
  enableEmptyQuiverClear(w);
  while (w.winnerArmyId < 0 && w.tick < w.scenario.mission!.seconds * 20) {
    if ((w.tick + 1 - GENERAL_INITIAL_REVIEW) % GENERAL_REVIEW_INTERVAL !== 0) {
      w.step();
      continue;
    }
    const possible = candidates(w).map((f) => ({
      i: f.index,
      initial: position(w, f.index),
      need: requiredInside(group(w, f.index).active),
    }));
    const save = possible.length ? w.captureSnapshot() : undefined;
    w.step();
    if (!save) continue;
    for (const { i, initial, need } of possible) {
      const order = group(w, i).field!.order;
      if (order.tick !== w.tick || !isPressOrder(order)) continue;
      const { ordinary, ...trial } = test(w, i, save, initial, need);
      return { ...start, ordinary, trial };
    }
  }
  return { ...start, ordinary: outcome(w), trial: null };
}
if (process.argv[1]?.endsWith('/profiles/archer-entry.ts')) {
  const starts = schedule();
  const [first = 0, stride = 1, stop = starts.length] = process.argv.slice(2).map(Number);
  assert(
    [first, stride, stop].every(Number.isInteger) &&
      first >= 0 &&
      stride > 0 &&
      first < stop &&
      stop <= starts.length,
  );
  for (let i = first; i < stop; i += stride) console.log(JSON.stringify({ i, ...probe(starts[i]) }));
}
