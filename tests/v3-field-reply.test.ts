import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { planCommand } from '../packages/simulation-core/src/v3/chain/review.js';
import { policyFor } from '../packages/simulation-core/src/v3/chain/controller.js';
import { first } from '../apps/web/src/desk/rules.js';
import { field, Exercise } from '../apps/web/src/desk/engine.js';
import {
  reconsider,
  without,
  changed,
  differences,
  selected,
  type Consultation,
} from '../apps/web/src/desk/reconsider.js';
import type { Work } from '../apps/web/src/desk/comparison.js';
function opening(side: 0 | 1) {
  const w = new BattleSimulation(field({ ...first, side }), false);
  while (w.tick < 19) w.step();
  const view = fairGeneralView(w, side);
  view.tick = 20;
  const board = chainBoard(w, w.mission!.current, view);
  const { plan, chain } = planCommand(board, undefined, policyFor('neural-v2'));
  const work: Work[] = plan.assignments.map((a) => ({
    unit: a.groupIndex,
    slot: a.issuer!.slot,
    task: a.task,
    partner: a.partner,
    method: a.method,
    x: a.x,
    z: a.z,
  }));
  return { board, chain, work };
}
describe('Changing one decision after the battle', () => {
  it('recomputes both seats, refuses incorrect accepted orders and exposes only menu choices', () => {
    for (const side of [0, 1] as const) {
      const { board, work } = opening(side),
        input = { board };
      const original = structuredClone(input);
      const m = reconsider(input, { ...first, side }, work, false);
      expect(m.side).toBe(side);
      expect(m.alternatives.length).toBeGreaterThan(0);
      expect(m.tests).toEqual([]);
      expect(m.alternatives.some((a) => changed(a.changes))).toBe(true);
      const own = new Set(board.units.map((u) => u.index));
      for (const a of m.alternatives) {
        expect(a.proposed).not.toEqual(a.original);
        for (const w of a.orders)
          expect(own.has(w.unit) && (w.partner === -1 || own.has(w.partner))).toBe(true);
      }
      expect(selected([m], { moment: 0, alternative: 0 }).alternative).toBe(m.alternatives[0]);
      for (const n of [-1, 0.5, NaN, m.alternatives.length]) {
        expect(() => selected([m], { moment: 0, alternative: n })).toThrow();
        expect(() => selected([m], { moment: n, alternative: 0 })).toThrow();
      }
      expect(work.length).toBeGreaterThan(0);
      expect(() => reconsider(input, { ...first, side }, work.slice(1), false)).toThrow();
      expect(() => reconsider(input, { ...first, side }, [...work, work[0]], false)).toThrow();
      expect(input).toEqual(original);
      expect(JSON.stringify(m)).not.toMatch(/"board"|"prior"|"memory"|"logits"/);
    }
  }, 60000);
  it('removes one signal including derived counts without erasing other observations or rewriting history', () => {
    const { board: b, chain } = opening(0);
    b.contact = { source: 3, received: 20, observed: 0, engaged: false };
    b.v.groups.push({
      relation: 'other',
      role: 'unknown',
      id: 'report-3-0',
      x: 2,
      z: 3,
      people: 12,
      retreating: false,
    });
    b.v.other.present = 12;
    b.v.zones[0].other = 12;
    b.v.dispatches = [1, 2].map((source) => ({
      source,
      observed: 0,
      arrives: 20,
      x: 30,
      z: 10,
      post: 0,
      cause: 'pressure',
      strength: 1,
      losses: 0,
      eventTick: 0,
    }));
    const data: Consultation = { board: b, prior: chain };
    const frozen = structuredClone(data);
    const a = without(data, 'sighting');
    expect(a.board.v.groups.every((g) => g.relation === 'own')).toBe(true);
    expect(a.board.contact).toBeUndefined();
    expect(a.board.v.other.present).toBe(0);
    expect(a.board.v.zones[0].other).toBe(0);
    expect(a.board.v.dispatches).toHaveLength(2);
    expect(a.board.v.contest).toEqual(b.v.contest);
    expect(a.prior).toEqual(chain);
    expect(without(data, 'reports').board.v.dispatches).toHaveLength(0);
    expect(without(data, 'reports').board.contact).toBeUndefined();
    expect(without(data, 'dispatches').board.contact).toEqual(b.contact);
    expect(without(data, 0).board.v.dispatches).toEqual([b.v.dispatches[1]]);
    expect(() => without(data, 2)).toThrow();
    expect(() => without(data, -1)).toThrow();
    expect(chain.memory?.length).toBe(40);
    expect(chain.commanders.some((c) => c.memory?.length === 24)).toBe(true);
    const gen = without(data, 'general').prior!,
      local = without(data, 'commanders').prior!;
    expect(gen.memory).toBeUndefined();
    expect(gen.commanders).toEqual(chain.commanders);
    expect(local.memory).toEqual(chain.memory);
    expect(local.commanders.every((c) => !c.memory)).toBe(true);
    const slot = chain.commanders.findIndex((c) => !!c.memory);
    const marker = without(data, { slot }).prior!;
    expect(marker.memory).toEqual(chain.memory);
    for (const [i, c] of marker.commanders.entries()) {
      if (i === slot) expect(c.memory).toBeUndefined();
      else expect(c).toEqual(chain.commanders[i]);
    }
    expect(() => without(data, { slot: 3 })).toThrow();
    expect(data).toEqual(frozen);
  }, 30000);
  it('compares work per formation including a small target change, partner and issuer', () => {
    const a = { unit: 1, slot: 0, task: 'secure', method: 'brace', partner: -1, x: 7.04, z: 26.88 },
      b = { ...a, unit: 3 };
    expect(changed(differences([a, b], [b, a]))).toBe(false);
    for (const c of [
      { ...a, x: 10.026666666666666 },
      { ...a, partner: 3 },
      { ...a, slot: 2 },
      { ...a, method: 'push' },
    ]) {
      expect(differences([a, b], [b, c])).toEqual({ before: [a], after: [c] });
    }
  });
  it('does not offer a post-battle decision on a live turn', () => {
    const a = new Exercise({ ...first, start: 20, side: 1, rival: 'neural-v2' });
    const stable = structuredClone(a.state());
    expect(stable.moments).toBeUndefined();
    expect(stable.trial).toBeUndefined();
    expect(() => a.testReply(stable.version, { moment: 0, alternative: 0 })).toThrow();
    expect(() => a.original(stable.version)).toThrow();
    expect(a.state()).toEqual(stable);
  }, 30000);
});
