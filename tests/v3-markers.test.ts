import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation, unpackLifecycle } from '@battlelab/simulation-core';
import { MarkerGame, PARTICIPATED, PLAYED } from '../packages/simulation-core/src/v3/markers.js';

// A reduced board with the production marker clock. The positions on each
// side of one step are the inputs being controlled, not a movement override
// in the product.
function board() {
  const scene = createMission('ridge');
  scene.formations = ([0, 1] as const).map((armyId) => ({
    ...scene.formations.find((f) => f.armyId === armyId)!,
    armyId,
    unitType: 'archers',
    count: 4,
  }));
  const w = new BattleSimulation(scene, false),
    m = w.mission!,
    g = m.current.groups[0];
  const other = w.formations[1].startAgentIdx;
  const game = new MarkerGame(w.agentCount);
  w.tick = 4;
  w.attackCooldown.fill(10);
  for (let i = 0; i < w.agentCount; i++) {
    w.kinematicsA[4 * i] = w.prevPose[4 * i] = -100 + i * 3;
    w.kinematicsA[4 * i + 1] = w.prevPose[4 * i + 1] = 0;
    w.kinematicsB[4 * i + 2] = 0.4;
  }
  w.kinematicsA[0] = w.prevPose[0] = 0;
  g.intent = 'relay';
  g.contact = { group: 1, tick: 4, seen: true, x: 14, z: 0, signal: true };
  const play = (from: number, to: number) => {
    w.prevPose[4 * other] = from;
    w.kinematicsA[4 * other] = to;
    w.grid.rebuild(w.prevPose, w.identityPacked, w.agentCount);
    game.step(w, m.current, m.flags);
    w.tick++;
  };
  return { w, g, m, play, other };
}

describe('color marker clock', () => {
  it('creates markers at the end pose with zero age and no movement in the past', () => {
    const { w, m, g, play, other } = board();
    const stock = w.ammo[0],
      hp = w.hp[other];
    w.projPrev.fill(991);
    w.attackCooldown[0] = 0;
    w.prevPose[0] = -0.35;
    play(1.15, 1.65);
    expect(w.projCount).toBe(1);
    expect(w.projMeta[0]).toBe(0);
    expect(w.projPos[0]).toBe(0);
    expect(w.projPrev.slice(0, 3)).toEqual(w.projPos.slice(0, 3));
    expect(w.hp[other]).toBe(hp);
    expect(w.ammo[0]).toBe(stock - 1);
    expect(g.stats.spent).toBe(1);
    expect(m.flags[0] & PLAYED).toBeTruthy();
    expect(m.flags[other] & PARTICIPATED).toBe(0);
    w.prevPose[0] = 0;
    play(1.65, 1.65);
    expect(w.projCount).toBe(0);
    expect(w.hp[other]).toBeLessThan(hp);
    expect(m.flags[other] & PARTICIPATED).toBeTruthy();
    expect(g.stats.spent).toBe(1);
  });
  it.each([
    [0.05, true],
    [0.025, false],
  ] as const)('stops both motions at the same expiry with %s second left', (left, touch) => {
    const { w, other, play } = board();
    w.projCount = 1;
    w.projPos.set([0, 1.3, 0]);
    w.projVel.set([25, 0, 0]);
    w.projMeta.set([0, left, 0, 0]);
    const hp = w.hp[other];
    play(2.45, 1.7);
    expect(w.projCount).toBe(0);
    expect(w.hp[other] < hp).toBe(touch);
  });
  it('allows both teams the same last turn and preserves a marker whose owner is already gone', () => {
    const { w, g, other, play } = board();
    w.hp[0] = 1;
    w.hp[other] = 1;
    w.attackCooldown[0] = 0;
    w.projCount = 1;
    w.projPos.set([1.7, 1.3, 0]);
    w.projVel.set([-25, 0, 0]);
    w.projMeta.set([0, 1, 0, other]);
    w.projFlags[0] = 1 | (1 << 16);
    play(1.7, 1.7);
    expect(w.hp[0]).toBe(0);
    expect(w.hp[other]).toBe(1);
    expect(unpackLifecycle(w.identityPacked[0])).toBeGreaterThan(1);
    expect(w.projCount).toBe(1);
    expect(w.projMeta[3]).toBe(0);
    play(1.7, 1.7);
    expect(w.hp[other]).toBe(0);
    expect(g.stats.spent).toBe(1);
    expect(w.projCount).toBe(0);
    expect(w.formations.map((f) => f.aliveCount)).toEqual([3, 3]);
  });
  it('copies previous and current heights with a surviving marker through compaction', () => {
    const { w, play } = board();
    w.projCount = 2;
    w.projPos.set([1, 2, 0, 10, 11, 0]);
    w.projVel.set([25, 0, 0, 25, 0, 0]);
    w.projMeta.set([0, 0.01, 0, 0, 0, 1, 0, 1]);
    play(100, 100);
    expect(w.projCount).toBe(1);
    expect([...w.projPrev.slice(0, 3)]).toEqual([10, 11, 0]);
    expect(w.projPos[0]).toBe(11.25);
    expect(w.projPos[1]).toBeCloseTo(w.terrain.getHeight(11.25, 0) + 1.3, 5);
    expect(w.projMeta[3]).toBe(1);
    expect(w.projMeta[0]).toBeCloseTo(0.05);
    const y = w.projPos[1];
    play(100, 100);
    expect(w.projPrev[1]).toBe(y);
    expect(w.projPos[1]).toBeCloseTo(w.terrain.getHeight(12.5, 0) + 1.3, 5);
  });
});
