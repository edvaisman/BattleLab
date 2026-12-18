/** Do archers repeat an advance after satisfying the same order? This
 * comparison changes only whether that same push can reopen. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  enableEmptyQuiverClear,
  firstEntryStudy,
  isPressOrder,
} from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { counters, counts, finish, observe, schedule, startConfig, type Start } from './archer-battles.js';
import { position, record, requiredInside, sameOrder, track } from './archer-entry.js';
import { variantIndices } from './archer-variants.js';

const group = (w: BattleSimulation, i: number) => w.mission!.current.groups[i];
export function renewal(start: Start) {
  const config = startConfig(start);
  const a = counters(new BattleSimulation(structuredClone(config), false));
  const b = counters(new BattleSimulation(structuredClone(config), false));
  const repeat = a.w,
    once = b.w;
  enableEmptyQuiverClear(repeat, { mode: 'press-entry' });
  const log = firstEntryStudy(once);
  const last = new Map<string, { issued: number; at: number }>();
  const formations = a.bows.slice().sort((u, v) => (u.id < v.id ? -1 : u.id > v.id ? 1 : 0));
  assert.equal(repeat.getStateDigest(), once.getStateDigest());
  function prior() {
    return formations.map((f) => ({
      id: f.id,
      i: f.index,
      initial: position(repeat, f.index),
      need: requiredInside(group(repeat, f.index).active),
    }));
  }
  function difference(before: ReturnType<typeof prior>) {
    const changed = before.filter(({ i }) => group(repeat, i).field!.leg?.z !== group(once, i).field!.leg?.z);
    if (!changed.length) return null;
    const now = repeat.mission!.current,
      other = once.mission!.current;
    assert.deepEqual(now.generalDecision, other.generalDecision);
    for (const [i, g] of now.groups.entries()) assert.deepEqual(g.field!.order, other.groups[i].field!.order);
    for (const { id, i } of changed) {
      const g = now.groups[i],
        h = other.groups[i],
        v = g.field!,
        q = h.field!;
      assert(!g.lock && !h.lock && !g.tokens && !h.tokens && !v.urgent && !q.urgent && isPressOrder(v.order));
      assert(v.leg && q.leg && v.leg.intent === 'join' && q.leg.intent === 'join');
      assert.equal(v.leg.x, q.leg.x);
      assert.equal(last.get(id)?.issued, v.order.tick);
      assert.equal(log.reached(id), v.order.tick);
    }
    const { id, i, initial, need } = changed[0];
    return {
      i,
      unit: id,
      side: repeat.formations[i].armyId,
      initial,
      need,
      t: repeat.tick,
      ...last.get(id)!,
      changed: changed.map((g) => g.id),
      last: repeat.tick - 1,
      repeat: track(initial),
      once: track(initial),
    };
  }
  let first: ReturnType<typeof difference> = null;
  let common: { tick: number; repeat: ReturnType<typeof counts>; once: ReturnType<typeof counts> } | null =
    null;
  for (let t = 1; t <= config.mission!.seconds * 20; t++) {
    const before = first ? undefined : prior();
    if (repeat.winnerArmyId < 0) {
      repeat.step();
      observe(a);
    }
    if (once.winnerArmyId < 0) {
      log.step();
      observe(b);
    }
    if (before && !first) first = difference(before);
    if (!first) {
      for (const f of formations) {
        const issued = log.reached(f.id);
        if (issued !== undefined && last.get(f.id)?.issued !== issued) last.set(f.id, { issued, at: t });
      }
    }
    if (
      first &&
      t - first.t < 400 &&
      first.last === t - 1 &&
      repeat.tick === t &&
      once.tick === t &&
      sameOrder(repeat, first.issued, first.i) &&
      sameOrder(once, first.issued, first.i)
    ) {
      first.last = t;
      record(first.repeat, repeat, first.i, first.need);
      record(first.once, once, first.i, first.need);
    }
    if (!common && (repeat.winnerArmyId >= 0 || once.winnerArmyId >= 0))
      common = { tick: t, repeat: counts(a), once: counts(b) };
    if (repeat.winnerArmyId >= 0 && once.winnerArmyId >= 0) break;
  }
  assert(common && repeat.winnerArmyId >= 0 && once.winnerArmyId >= 0);
  const final = { repeat: finish(a), once: finish(b) };
  assert.equal(common.tick, Math.min(final.repeat.tick, final.once.tick));
  if (!first) assert.deepEqual(final.once, final.repeat);
  return { ...start, first, common, final };
}
if (process.argv[1]?.endsWith('/profiles/archer-renewal.ts')) {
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
    console.log(JSON.stringify({ i, ...renewal(starts[i]) }));
  }
}
