import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { planCommand, type Council } from '../packages/simulation-core/src/v3/chain/review.js';
import { policyFor } from '../packages/simulation-core/src/v3/chain/controller.js';
import { first } from '../apps/web/src/desk/rules.js';
import { field } from '../apps/web/src/desk/engine.js';
import { memoryOrders, memoryTrial, type MemoryOrder } from '../apps/web/src/desk/reconsider.js';
import type { Complete } from '../apps/web/src/desk/comparison.js';
import { candidates, DecisionLog, recall, type Chronicle } from '../apps/web/src/desk/memory.js';

const policy = policyFor('neural-v2');
type Vote = Parameters<Council['pick']>;
function menus() {
  const w = new BattleSimulation(field({ ...first, rival: 'neural-v2' }), false);
  while (w.tick < 19) w.step();
  const stream: Vote[] = [];
  for (const side of [0, 1] as const) {
    const v = fairGeneralView(w, side);
    v.tick = 20;
    const b = chainBoard(w, w.mission!.current, v);
    planCommand(b, undefined, {
      fingerprint: policy.fingerprint,
      pick(...a) {
        stream.push(structuredClone(a));
        return policy.pick(...a);
      },
    });
  }
  return stream;
}
// Replay an opening menu at several timestamps on detached observations.
// Nothing about the outcome of the actual battle is inferred from this fixture.
function history() {
  const starts = menus(),
    log = new DecisionLog();
  const empty = new Map<string, number>();
  for (const tick of [20, 120, 420, 620])
    for (const v of starts) {
      v[0].v.tick = tick;
      const full = policy.pick(...v);
      const id = [v[0].v.side, v[1], tick].join('/');
      empty.set(id, policy.pick(v[0], v[1], v[2], v[3], v[4], undefined).index);
      log.add(v, full);
      v[5] = full.memory;
    }
  const list = log.snapshot();
  function reconstruct(p: Chronicle[number], h: Chronicle = list) {
    return recall(
      h,
      p.side,
      p.tick,
      p.slot,
      p.menu,
      p.selected,
      empty.get([p.side, p.slot, p.tick].join('/'))!,
      p.previous,
      p.next,
    );
  }
  return { list, log, reconstruct, empty };
}

describe('Rebuilding a decision from earlier observations', () => {
  it('reconstructs legal votes for each slot and seat, skipping forced reviews and later inputs', () => {
    const { list, reconstruct } = history();
    const checks = list.filter((p) => p.tick === 420);
    expect(new Set(checks.map((p) => p.side))).toEqual(new Set([0, 1]));
    expect(checks.some((p) => p.slot < 0)).toBe(true);
    expect(checks.some((p) => p.slot >= 0)).toBe(true);
    for (const p of checks) {
      const past = reconstruct(p);
      expect(past.previous).toEqual([20, 120]);
      expect(past.choices.at(-1)?.choice).toEqual(p.menu[p.selected]);
      expect(Object.keys(past).sort()).toEqual(['actions', 'choices', 'previous', 'stable']);
      expect(past.actions).toEqual(
        list
          .filter((x) => x.side === p.side && x.slot === p.slot && x.tick < 420)
          .map((x) => x.menu[x.selected]),
      );
      expect(past.choices[0].from).toBe(0);
      expect(past.choices.at(-1)!.to).toBe(2);
      const unrelated = structuredClone(list);
      for (const q of unrelated)
        if (q.side !== p.side || q.slot !== p.slot || q.tick > p.tick) q.next.fill(123);
      expect(reconstruct(p, unrelated)).toEqual(past);
    }
  });
  it('searches our automatic decisions only, with a separate fresh state for every probe', () => {
    const { list, empty } = history();
    // Mark a deliberately different choice for every menu in both armies.
    const changed = structuredClone(list);
    const expected = changed.map((p) => {
      const index = empty.get([p.side, p.slot, p.tick].join('/'))!;
      p.selected = (index + 1) % p.menu.length;
      return { tick: p.tick, slot: p.slot, index };
    });
    const before = structuredClone(changed);
    for (const side of [0, 1] as const) {
      const matches = expected.filter((p, i) => changed[i].side === side && p.tick > 120);
      expect(matches.length).toBeGreaterThan(0);
      expect([...candidates(changed, side, 120)]).toEqual(matches);
      expect([...candidates(changed, side, 620)]).toEqual([]);
    }
    expect(changed).toEqual(before);
  });
  it('will not offer a fabricated decision when the consultation or accepted orders are missing', () => {
    const { list, empty } = history();
    const p = structuredClone(list.find((r) => r.tick === 420 && r.side === first.side)!);
    p.selected = (empty.get([p.side, p.slot, p.tick].join('/'))! + 1) % p.menu.length;
    const source = {
      movie: { frames: [{ tick: 120 }], orders: [[], []] },
      history: [p],
      consultations: new Map(),
    } as unknown as Complete;
    expect(() => memoryOrders(source, first)).toThrow();
    p.tick = 120;
    expect(memoryOrders(source, first)).toEqual([]);
    p.tick = 420;
    const one = { unit: 0, slot: 0, task: 'secure', partner: -1, x: 15, z: 5 };
    const choice = {
      tick: p.tick,
      alternative: {
        original: p.menu[p.selected],
        proposed: p.menu[0],
        slot: p.slot,
        index: 0,
        orders: [],
        changes: { before: [one], after: [] },
      },
      recall: { previous: [20], actions: [p.menu[0]], choices: [], stable: 1 },
    } satisfies MemoryOrder;
    const trial = (i: number) => memoryTrial(source, [choice], first.side, i);
    expect(() => trial(0)).toThrow();
    source.movie.orders[first.side].push({ tick: 420, units: [one] });
    for (const i of [-1, 0.5, NaN, 1, Infinity]) expect(() => trial(i)).toThrow();
    expect(trial(0).moment.original).toEqual([one]);
    expect(trial(0).moment.previous).toBe(false);
    expect(trial(0).recall).toEqual(choice.recall);
    choice.alternative.changes.before.length = 0;
    expect(() => trial(0)).toThrow();
  });
  it('rolls back speculative votes while preserving the earlier replay', () => {
    const { list, reconstruct, log } = history();
    const last = list.at(-1)!;
    const before = reconstruct(last);
    log.rewind(420);
    expect(new Set(log.snapshot().map((p) => p.tick))).toEqual(new Set([20, 120]));
    expect(reconstruct(last)).toEqual(before);
    expect(() => reconstruct(last, log.snapshot())).toThrow();
    log.rewind(20);
    expect(log.snapshot()).toEqual([]);
  });
  it('rejects a missing vote, duplicate timestamps, another menu and altered states', () => {
    const { list, reconstruct } = history();
    const p = list.at(-1)!;
    const fragment = list.filter((q) => q.side === p.side && q.slot === p.slot);
    expect(fragment).toHaveLength(4);
    for (const change of [
      (a: typeof fragment) => a.splice(1, 1),
      (a: typeof fragment) => {
        a[2].tick = a[1].tick;
      },
      (a: typeof fragment) => a[3].menu.reverse(),
      (a: typeof fragment) => a[2].next.fill(77),
      (a: typeof fragment) => a[0].previous.fill(37),
      (a: typeof fragment) => a[3].next.fill(38),
      (a: typeof fragment) => a[1].input.context.fill(0),
      (a: typeof fragment) => {
        a[3].selected = -1;
      },
    ]) {
      const altered = structuredClone(fragment);
      change(altered);
      expect(() => reconstruct(p, altered)).toThrow();
    }
  });
  it('never accepts privileged vision, no-choice inputs or a missing recurrent state', () => {
    const v = menus()[0];
    const log = new DecisionLog(),
      vote = policy.pick(...v);
    expect(() => log.add(v, { ...vote, memory: undefined })).toThrow();
    const one = structuredClone(v);
    one[4] = one[4].slice(0, 1);
    expect(() => log.add(one, { ...vote, index: 0 })).toThrow();
    Object.assign(v[0].v, { vision: 'full' });
    expect(() => log.add(v, vote)).toThrow();
    expect(log.snapshot()).toHaveLength(0);
  });
});
