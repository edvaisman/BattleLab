import { describe, it, expect } from 'vitest';
import type { TacticPlan } from '../packages/simulation-core/src/v3/chain/types.js';
import type { PlannedAssignment } from '../packages/simulation-core/src/v3/armyGeneral.js';
import { agenda, matchPost } from '../tools/field-lessons/desk/spacing/pair.js';
const set = new Set([3, 4]);
function menu(): TacticPlan[] {
  const order: PlannedAssignment = {
    groupIndex: 3,
    groupId: 'side0_4',
    task: 'support',
    method: 'cover',
    partner: 0,
    reason: 'Cover',
    post: 0,
    x: -32.53333333333334,
    z: 48.64,
    releaseReserve: false,
  };
  const plan: TacticPlan = { id: 'near', score: 0, goal: 'near', orders: [order] };
  return [
    plan,
    { ...plan, id: 'spread', goal: 'spread', orders: [{ ...order, x: -33.49333333333334 }] },
    { ...plan, id: 'continue', goal: 'continue', orders: [] },
  ];
}
describe('Checking one horizontal archery order before matching games', () => {
  it('uses each randomized start with both seats and both opponents', () => {
    const all = agenda();
    expect(all).toHaveLength(128);
    expect(new Set(all.map((r) => r.setup.seed)).size).toBe(32);
    expect(all.filter((r) => r.control)).toHaveLength(4);
    expect(new Set(all.map((r) => r.setup.field)).size).toBe(4);
    for (const seed of new Set(all.map((r) => r.setup.seed))) {
      const q = all.filter((r) => r.setup.seed === seed);
      expect(q).toHaveLength(4);
      expect(new Set(q.map((r) => [r.setup.side, r.setup.rival].join('/'))).size).toBe(4);
    }
  });
  it('recognizes either direction and unlinked support without changing the menu', () => {
    const m = menu(),
      copy = structuredClone(m);
    expect(matchPost(m, 0, set)).toMatchObject({ current: 'near', unit: 3, partner: 0 });
    expect(matchPost(m, 1, set)).toMatchObject({ current: 'spread', unit: 3, partner: 0 });
    expect(m).toEqual(copy);
    expect(matchPost(m, 2, set)).toBeUndefined();
    for (const p of m.slice(0, 2)) p.orders[0].partner = -1;
    expect(matchPost(m, 0, set)?.partner).toBe(-1);
    expect(matchPost(m, 0, new Set([4]))).toBeUndefined();
  });
  it('rejects missing or bundled changes in roster, geometry, availability, role and partner', () => {
    for (const edit of [
      { x: -33.5 },
      { z: 48.65 },
      { post: 1 },
      { task: 'secure' },
      { method: 'push' },
      { partner: 2 },
      { groupId: 'side0_5' },
      { groupIndex: 4 },
      { releaseReserve: true },
      { handoff: true },
      { reason: 'other' },
    ]) {
      const m = menu();
      Object.assign(m[1].orders[0], edit);
      expect(matchPost(m, 0, set)).toBeUndefined();
    }
    const m = menu();
    expect(matchPost(m.slice(0, 1), 0, set)).toBeUndefined();
    m[0].orders.push({ ...m[0].orders[0], groupIndex: 4 });
    expect(matchPost(m, 1, set)).toBeUndefined();
    m[0].orders.length = 0;
    expect(matchPost(m, 0, set)).toBeUndefined();
  });
});
