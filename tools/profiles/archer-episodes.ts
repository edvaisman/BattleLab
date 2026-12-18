/** Inspect an immediate and a late response to a push. These two starts
 * were chosen after observing a survival gain and an adverse example.
 * The script records orders and scoring after each step. */
import assert from 'node:assert/strict';
import { BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';
import {
  enableEmptyQuiverClear,
  isPressOrder,
} from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { schedule, startConfig } from './archer-battles.js';
import { requiredInside } from './archer-entry.js';

const work = [
  { i: 0, unit: 'side1_4', issued: 4120, t: 4120 },
  { i: 9, unit: 'side1_4', issued: 7220, t: 7714 },
];
type Episode = (typeof work)[number];
function trace({ i, unit, issued, t }: Episode) {
  const cfg = startConfig(schedule()[i]);
  const make = (obey: boolean, save?: SimSnapshot) => {
    const w = new BattleSimulation(structuredClone(cfg), false);
    enableEmptyQuiverClear(w, { mode: obey ? 'press-entry' : 'hold' });
    if (save) w.resumeMission(structuredClone(save));
    return w;
  };
  const w = make(false),
    j = w.formations.findIndex((f) => f.id === unit);
  assert(j >= 0);
  const group = (r: BattleSimulation) => r.mission!.current.groups[j];
  const sample = (r: BattleSimulation) => {
    const f = r.formations[j],
      a = group(r),
      v = a.field!,
      s = r.mission!.current.score;
    const round = (value: number) => Math.round(value * 100) / 100;
    return {
      t: r.tick,
      x: round(f.centroidX),
      z: round(f.centroidZ),
      alive: f.aliveCount,
      active: a.active,
      inside: v.inside,
      needed: requiredInside(a.active),
      stock: a.tokens,
      issued: v.order.tick,
      press: isPressOrder(v.order),
      action: a.intent,
      reason: a.reason,
      aim: v.leg ? [round(v.leg.x), round(v.leg.z)] : null,
      contact: v.front ? round(v.front.distance) : null,
      stress: round(v.stress),
      routing: f.isRouting,
      control: s.controlTicks!.slice(),
      zone: s.zones[0].inside.slice(),
    };
  };
  const history: ReturnType<typeof sample>[] = [];
  let lastInPosition = 0,
    firstSpent = 0;
  while (w.tick < t - 1) {
    w.step();
    const g = group(w);
    if (!firstSpent && !g.tokens) firstSpent = w.tick;
    if (w.tick >= issued && g.field!.inside >= requiredInside(g.active)) lastInPosition = w.tick;
    if (w.tick >= issued - 1 && (w.tick === issued - 1 || w.tick === t - 1 || w.tick % 20 === 0))
      history.push(sample(w));
  }
  const prefix = w.getStateDigest(),
    cp = w.captureSnapshot();
  const paths = ['hold', 'entry', 'once'] as const;
  const arms = paths.map((id) => ({
    id,
    r: make(id !== 'hold', cp),
    entry: 0,
    peak: 0,
    firstLoss: 0,
    motion: 0,
    arrival: 0,
    trace: [] as ReturnType<typeof sample>[],
  }));
  const initial = sample(w),
    need = initial.needed;
  for (const a of arms) assert.equal(a.r.getStateDigest(), prefix);
  const finalTick = t + 399;
  while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
    w.step();
    for (const a of arms) {
      if (a.r.winnerArmyId >= 0) continue;
      const r = a.r;
      r.step();
      assert.equal(r.tick, w.tick);
      const g = group(r),
        v = g.field!,
        f = r.formations[j];
      if (r.tick === t) {
        assert(isPressOrder(v.order) && v.order.tick === issued && !g.lock && !g.tokens && !v.urgent);
        assert.deepEqual(w.mission!.current.generalDecision, r.mission!.current.generalDecision);
        for (const [k, ref] of w.mission!.current.groups.entries()) {
          const test = r.mission!.current.groups[k];
          assert.deepEqual(ref.field!.order, test.field!.order);
          if (k !== j) assert.deepEqual(ref.field!.leg, test.field!.leg);
        }
        if (a.id !== 'hold') assert.notEqual(v.leg!.z, group(w).field!.leg!.z);
      }
      if (r.tick <= finalTick) {
        assert.equal(v.order.tick, issued);
        if (!a.entry && v.inside >= need) a.entry = r.tick;
        a.peak = Math.max(a.peak, v.inside);
        if (!a.firstLoss && f.aliveCount < initial.alive) a.firstLoss = r.tick;
        if (!a.motion && Math.abs(f.centroidZ - w.formations[j].centroidZ) >= 1) a.motion = r.tick;
        if (!a.arrival && v.inside >= requiredInside(g.active)) a.arrival = r.tick;
        if (
          r.tick === t ||
          r.tick % 20 === 0 ||
          r.tick === finalTick ||
          [a.entry, a.firstLoss, a.motion].includes(r.tick)
        )
          a.trace.push(sample(r));
        // Permit one approach to the original target. For all later decisions
        // restore Hold after reaching it or after the measured window.
        if (a.id === 'once' && (a.entry === r.tick || (!a.entry && r.tick === finalTick))) {
          const restored = make(false, r.captureSnapshot());
          assert.equal(restored.getStateDigest(), r.getStateDigest());
          a.r = restored;
        }
      }
    }
  }
  assert.equal(w.getStateDigest(), arms[0].r.getStateDigest());
  const results = arms.map(({ id, r, ...rest }) => {
    while (r.winnerArmyId < 0 && r.tick < cfg.mission!.seconds * 20) r.step();
    assert(r.winnerArmyId >= 0);
    assert(rest.trace.at(-1)?.t === finalTick);
    return { id, ...rest, final: sample(r), winner: r.winnerArmyId, digest: r.getStateDigest() };
  });
  return { i, unit, issued, t, prefix, initial, firstSpent, lastInPosition, history, results };
}
for (const row of work) console.log(JSON.stringify(trace(row)));
