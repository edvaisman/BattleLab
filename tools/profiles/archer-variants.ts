/** Four whole-battle policies. All four share a stop clock for the casualty
 * comparison. The narrower causal test for one order lives in archer-entry. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  enableEmptyQuiverClear,
  isPressOrder,
} from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import {
  counters,
  counts,
  finish,
  observe,
  schedule,
  startConfig,
  type Field,
  type Start,
} from './archer-battles.js';
import { position, record, requiredInside, sameOrder, track } from './archer-entry.js';

const rules = ['ordinary', 'hold', 'outside', 'press-entry'] as const;
type Mode = (typeof rules)[number];
const group = (r: Field, i: number) => r.w.mission!.current.groups[i];

function before(r: Field) {
  return r.bows.map((f) => ({
    i: f.index,
    id: f.id,
    initial: position(r.w, f.index),
    need: requiredInside(group(r, f.index).active),
  }));
}
function difference(a: Field, b: Field, previous: ReturnType<typeof before>) {
  const affected = previous
    .filter(({ i }) => group(a, i).field!.leg?.z !== group(b, i).field!.leg?.z)
    .sort((u, v) => (u.id < v.id ? -1 : u.id > v.id ? 1 : 0));
  if (!affected.length) return null;
  const left = a.w.mission!.current,
    right = b.w.mission!.current;
  assert.deepEqual(left.generalDecision, right.generalDecision);
  for (const [j, g] of left.groups.entries()) assert.deepEqual(g.field!.order, right.groups[j].field!.order);
  for (const { i } of affected) {
    const g = group(a, i),
      h = group(b, i),
      x = g.field!,
      y = h.field!;
    assert(isPressOrder(x.order) && !g.tokens && !h.tokens && !g.lock && !h.lock);
    assert(!x.urgent && !y.urgent && x.leg && y.leg);
    assert.equal(x.leg.intent, 'join');
    assert.equal(x.leg.intent, y.leg.intent);
    assert.equal(x.leg.x, y.leg.x);
    const home = Math.sign(g.homeZ - left.score.zones[0].z) || (a.w.formations[i].armyId === 0 ? 1 : -1);
    assert((x.leg.z - y.leg.z) * home > 0);
  }
  const { i, id, initial, need } = affected[0];
  return {
    i,
    unit: id,
    side: a.w.formations[i].armyId,
    initial,
    need,
    t: a.w.tick,
    issued: group(a, i).field!.order.tick,
    changed: affected.map((row) => row.id),
    last: a.w.tick - 1,
    hold: track(initial),
    press: track(initial),
  };
}
function view(r: Field) {
  const inside = r.w.mission!.current.score.zones[0].inside.slice();
  return { ...counts(r), inside };
}
function four<T>(fn: (mode: Mode) => T) {
  return Object.fromEntries(rules.map((mode) => [mode, fn(mode)])) as Record<Mode, T>;
}
export function variations(start: Start) {
  const cfg = startConfig(start);
  const contexts = four((mode) => {
    const r = counters(new BattleSimulation(structuredClone(cfg), false));
    if (mode !== 'ordinary') enableEmptyQuiverClear(r.w, { mode });
    return r;
  });
  const all = Object.values(contexts);
  const base = contexts.hold,
    other = contexts['press-entry'];
  assert.equal(new Set(all.map((r) => r.w.getStateDigest())).size, 1);
  let divergence: ReturnType<typeof difference> = null;
  let common: { tick: number; arms: Record<Mode, ReturnType<typeof view>> } | undefined;
  for (let tick = 1; tick <= cfg.mission!.seconds * 20; tick++) {
    const previous = !divergence ? before(base) : null;
    for (const r of all) {
      if (r.w.winnerArmyId >= 0) continue;
      r.w.step();
      observe(r);
      assert.equal(r.w.tick, tick);
    }
    if (!common && all.some((r) => r.w.winnerArmyId >= 0))
      common = { tick, arms: four((m) => view(contexts[m])) };
    if (previous && !divergence) divergence = difference(base, other, previous);
    const d = divergence;
    if (
      d &&
      tick - d.t < 400 &&
      d.last === tick - 1 &&
      base.w.tick === tick &&
      other.w.tick === tick &&
      sameOrder(base.w, d.issued, d.i) &&
      sameOrder(other.w, d.issued, d.i)
    ) {
      d.last = tick;
      record(d.hold, base.w, d.i, d.need);
      record(d.press, other.w, d.i, d.need);
    }
    if (all.every((r) => r.w.winnerArmyId >= 0)) break;
  }
  assert(common);
  const final = four((mode) => finish(contexts[mode]));
  assert.equal(common.tick, Math.min(...Object.values(final).map((e) => e.tick)));
  if (!divergence) assert.deepEqual(final.hold, final['press-entry']);
  return { ...start, common, final, divergence };
}

export const variantIndices = () =>
  schedule()
    .map((_, i) => i)
    .filter((i) => i < 80 || i >= 240);
if (process.argv[1]?.endsWith('/profiles/archer-variants.ts')) {
  const starts = schedule(),
    ids = variantIndices();
  const [first = 0, stride = 1, stop = ids.length] = process.argv.slice(2).map(Number);
  assert(
    [first, stride, stop].every(Number.isInteger) &&
      first >= 0 &&
      stride > 0 &&
      stop <= ids.length &&
      first < stop,
  );
  for (let j = first; j < stop; j += stride) {
    const i = ids[j];
    console.log(JSON.stringify({ i, ...variations(starts[i]) }));
  }
}
