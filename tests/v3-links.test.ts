import { expect, it } from 'vitest';
import { BattleSimulation, LifecycleState as Life } from '@battlelab/simulation-core';
import { createMission, createComparison } from '@battlelab/scenario-schema';
import { withLifecycle } from '../packages/simulation-core/src/types.js';
import { MarkerGame } from '../packages/simulation-core/src/v3/markers.js';

function game(adaptive = false) {
  const s = createMission(adaptive ? 'junction' : 'crossroads');
  const first = adaptive ? s.formations[1] : s.formations[10],
    second = s.formations.find((f) => f.armyId !== first.armyId)!;
  Object.assign(first, { x: 0, z: -10, facing: 0, count: adaptive ? 24 : 12 });
  Object.assign(second, { x: 0, z: 35, count: 1 });
  s.formations = [first, second];
  const w = new BattleSimulation(s, false),
    m = w.mission!,
    g = m.current.groups[0],
    f = w.formations[0],
    other = w.formations[1].startAgentIdx;
  w.tick = 4;
  g.intent = 'join';
  m.current.groups[1].intent = 'wait';
  w.attackCooldown.fill(10);
  w.attackCooldown[0] = 0;
  const a = w.kinematicsA,
    game = new MarkerGame(w.agentCount);
  const attempt = (gap: number) => {
    a[other * 4] = a[0];
    a[other * 4 + 1] = a[1] + gap;
    w.grid.rebuild(a, w.identityPacked, w.agentCount);
    const start = w.hp[other];
    game.step(w, m.current, m.flags);
    return start - w.hp[other];
  };
  return { w, g, f, a, attempt };
}

it('requires an actual aligned neighbor for a long block tag while ordinary contact works alone', () => {
  const { w, g, a, attempt } = game();
  const x = a[4],
    z = a[5];
  expect(g.profile.role).toBe('block');
  expect(g.active).toBe(12);
  a[5] += 2;
  expect(attempt(4)).toBe(0);
  expect(g.stats.brokenLinks).toBe(1);
  a[5] = z;
  w.identityPacked[1] = withLifecycle(w.identityPacked[1], Life.DYING);
  expect(attempt(4)).toBe(0);
  expect(g.stats.brokenLinks).toBe(2);
  expect(g.stats.linked).toBe(0);
  expect(attempt(2)).toBeGreaterThan(0);
  expect(g.stats.close).toBe(1);
  // After a rank change the next slot belongs to a different person.
  w.attackCooldown[0] = 0;
  w.slotIndex[1] = 6;
  w.slotIndex[6] = 1;
  expect(attempt(4)).toBe(0);
  a[24] = x;
  a[25] = z;
  expect(attempt(4)).toBeGreaterThan(0);
  expect(g.stats.close).toBe(2);
  expect(g.stats.linked).toBe(1);
  expect(g.stats.brokenLinks).toBe(3);
});

it('checks the actual facing of the same member in both geometries', () => {
  for (const square of [false, true]) {
    const { w, g, f, attempt } = game(true);
    expect(f.alternate).toBeDefined();
    expect(f.shape).toBe('line');
    f.movement.blend = square ? 1 : 0;
    w.kinematicsB[1] = 0;
    expect(attempt(-2)).toBe(0);
    expect(g.stats.turnedAway).toBe(1);
    w.kinematicsB[1] = Math.PI;
    expect(attempt(-2)).toBeGreaterThan(0);
    expect(g.stats.squareTouches).toBe(square ? 1 : 0);
  }
});

it('swaps drills without moving or re-equipping either side at setup', () => {
  const a = createMission('crossroads'),
    b = createComparison('crossroads', 'drills');
  const wa = new BattleSimulation(a, false),
    wb = new BattleSimulation(b, false);
  expect(wa.kinematicsA).toEqual(wb.kinematicsA);
  expect(wa.kinematicsB).toEqual(wb.kinematicsB);
  expect(wa.identityPacked).toEqual(wb.identityPacked);
  expect(a.mission).toEqual(b.mission);
  for (const f of b.formations) {
    expect(f.drill).toBe(f.armyId === 1 ? 'flexible' : 'close');
    f.drill = f.armyId === 1 ? 'close' : 'flexible';
  }
  expect(a.formations).toEqual(b.formations);
});
