import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { createMission } from '@battlelab/scenario-schema';

// Disturb only the initial pose. Hold the other group far outside contact.
// These controls separate recovery in free space from recovery in traffic.
it.each(['rest', 'offset', 'scatter', 'inertia'])(
  'recovers from %s and completes the original assignment without a new command',
  (type) => {
    const s = createMission('crossroads'),
      front = s.formations[10],
      other = s.formations[0];
    Object.assign(front, { duty: 'line', x: 0, z: -130 });
    Object.assign(other, { x: 150, z: 220, count: 8, duty: 'line' });
    s.formations = [front, other];
    s.mission!.orders = [{ tick: 1, group: other.id, order: 'hold' }];
    const w = new BattleSimulation(s, false),
      f = w.formations[0],
      g = w.mission!.current.groups[0],
      a = w.kinematicsA;
    const slots = w.slotIndex.slice();
    for (let i = 0; i < f.initialCount; i++) {
      if (type === 'rest' || type === 'inertia') w.stamina[i] = 0.18;
      if (type === 'offset') a[i * 4] += 10;
      if (type === 'scatter') a[i * 4] += Math.sign(f.slotLocalX[i]) * 10;
      if (type === 'inertia') a[i * 4 + 3] = 2;
    }
    w.step();
    expect(g.intent).toBe('reform');
    const tired = type === 'rest' || type === 'inertia';
    if (tired) expect(f.avgStamina).toBeLessThan(0.2);
    else expect(f.movement.mismatch).toBeGreaterThan(9);
    let maxTurn = 0;
    const advance = () => {
      w.step();
      const f = w.formations[0];
      if (w.mission!.current.groups[0].intent === 'reform') {
        maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(f.targetFacing), Math.cos(f.targetFacing))));
      }
    };
    while (w.tick < 180 && g.intent === 'reform' && w.winnerArmyId < 0) advance();
    expect(g.stats.rejoined).toBe(1);
    expect(f.cohesion).toBeGreaterThan(0.65);
    expect(f.movement.mismatch).toBeLessThan(4);
    if (tired) expect(f.avgStamina).toBeGreaterThan(0.23);
    expect(g.intent).toBe('join');
    expect(g.contact).toBeNull();
    expect(w.slotIndex).toEqual(slots);
    const first = w.captureSnapshot();
    const run = () => {
      while (w.tick < 2300 && w.winnerArmyId < 0 && !w.mission!.current.score.arrived[1]) advance();
      expect(w.mission!.current.score.arrived[1]).toBeGreaterThan(0);
      expect(w.mission!.current.groups[0].stats.observed).toBe(0);
      expect(maxTurn).toBeLessThan(0.1);
      expect(w.mission!.current.groups[0].stats.reforms).toBeLessThanOrEqual(tired ? 3 : 1);
      expect(w.slotIndex).toEqual(slots);
      return w.getStateDigest();
    };
    const hash = run();
    w.resumeMission(first);
    expect(run()).toBe(hash);
  },
);
