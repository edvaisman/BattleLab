import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { createMission } from '@battlelab/scenario-schema';

// Disturb only the initial pose. Hold the other group far outside contact.
// These controls separate recovery in free space from recovery in traffic.
it.each(['rest', 'offset', 'scatter', 'inertia', 'split12', 'split15', 'split18'])(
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
      if (type.startsWith('split')) a[i * 4] += Math.sign(f.slotLocalX[i]) * Number(type.slice(5));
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

function separatedGroup() {
  const s = createMission('crossroads'),
    front = s.formations[10],
    other = s.formations[0];
  Object.assign(front, { duty: 'line', x: 0, z: -130 });
  Object.assign(other, { x: 150, z: 220, count: 8, duty: 'line' });
  s.formations = [front, other];
  s.mission!.orders = [{ tick: 1, group: other.id, order: 'hold' }];
  return s;
}

it('times out a large split without reporting a completed reform or immediately retrying', () => {
  const s = separatedGroup();
  const w = new BattleSimulation(s, false),
    f = w.formations[0],
    g = w.mission!.current.groups[0];
  for (let i = 0; i < f.initialCount; i++) w.kinematicsA[i * 4] += Math.sign(f.slotLocalX[i]) * 32;
  w.step();
  expect(g.intent).toBe('reform');
  while (w.tick < 180 && g.intent === 'reform') w.step();
  expect(f.movement.mismatch).toBeGreaterThan(4);
  expect(g.stats).toMatchObject({ reforms: 1, reformTimeouts: 1, reformInterrupted: 0, rejoined: 0 });
  expect(w.tick).toBeLessThanOrEqual(161);
  expect(g.intent).toBe('join');
  const next = w.tick + 150;
  while (w.tick < next) w.step();
  expect(g.stats.reforms).toBe(1);
});

it('lets a player interrupt without awarding recovery', () => {
  const s = separatedGroup();
  s.mission!.orders.push({ tick: 8, order: 'hold', group: s.formations[0].id });
  const w = new BattleSimulation(s, false),
    f = w.formations[0],
    g = w.mission!.current.groups[0];
  for (let i = 0; i < f.initialCount; i++) w.kinematicsA[i * 4] += Math.sign(f.slotLocalX[i]) * 18;
  w.step();
  expect(g.intent).toBe('reform');
  while (w.tick < 8) w.step();
  expect(g.intent).toBe('hold');
  expect(g.stats).toMatchObject({ reforms: 1, reformTimeouts: 0, reformInterrupted: 1, rejoined: 0 });
});

it('halts an advancing guide ahead of its group while actual members can catch up', () => {
  const s = separatedGroup();
  s.mission!.orders.push({ tick: 1, order: 'join', group: s.formations[0].id });
  const w = new BattleSimulation(s, false),
    f = w.formations[0],
    g = w.mission!.current.groups[0];
  const original = f.anchorZ;
  for (let i = 0; i < f.initialCount; i++) w.kinematicsA[i * 4 + 1] -= 20;
  w.step();
  expect(g.intent).toBe('join');
  expect(f.centroidZ).toBeLessThan(original - 18);
  expect(f.movement.speed).toBe(0);
  const center = f.centroidZ;
  while (w.tick < 30) w.step();
  expect(f.anchorZ).toBe(original);
  expect(f.centroidZ).toBeGreaterThan(center + 1);
  while (w.tick < 320) w.step();
  expect(f.anchorZ).toBeGreaterThan(original + 5);
  expect(f.centroidZ).toBeGreaterThan(original);
  expect(f.movement.mismatch).toBeLessThan(6);
});

it.each([45, 60, 90, -90])(
  'fits a %i degree stalled turn without swapping places or snapping to an angle',
  (degrees) => {
    const s = separatedGroup();
    s.formations[0].count = 600;
    const w = new BattleSimulation(s, false),
      f = w.formations[0],
      g = w.mission!.current.groups[0],
      pos = w.kinematicsA;
    const owners = w.slotIndex.slice();
    const angle = (degrees * Math.PI) / 180;
    for (let i = 0; i < f.initialCount; i++) {
      const x = pos[i * 4] - f.anchorX,
        z = pos[i * 4 + 1] - f.anchorZ;
      pos[i * 4] = f.anchorX + x * Math.cos(angle) + z * Math.sin(angle);
      pos[i * 4 + 1] = f.anchorZ - x * Math.sin(angle) + z * Math.cos(angle);
    }
    const positions = pos.slice();
    w.step();
    expect(g.intent).toBe('reform');
    expect(f.targetFacing).toBeCloseTo(angle * 0.5, 2);
    const mid = w.captureSnapshot();
    let travel = 0,
      maxTurn = 0,
      maxStep = 0;
    while (g.intent === 'reform' && w.tick < 180) {
      const facing = f.facing;
      w.step();
      maxTurn = Math.max(maxTurn, Math.abs(f.facing - facing));
      for (let i = 0; i < f.initialCount; i++) {
        const j = i * 4,
          dx = pos[j] - positions[j],
          dz = pos[j + 1] - positions[j + 1];
        const d = Math.hypot(dx, dz);
        maxStep = Math.max(maxStep, d);
        travel += d;
        positions[j] = pos[j];
        positions[j + 1] = pos[j + 1];
      }
    }
    expect(g.stats.rejoined).toBe(1);
    expect(f.movement.mismatch).toBeLessThan(4);
    expect(g.stats.reformTimeouts).toBe(0);
    expect(maxTurn).toBeLessThan(0.02);
    expect(maxStep).toBeLessThan(0.55);
    expect(travel / f.initialCount).toBeLessThan(degrees === 60 ? 9 : Math.abs(degrees) === 90 ? 12 : 7);
    expect(w.slotIndex).toEqual(owners);
    const last = w.tick,
      hash = w.getStateDigest();
    w.resumeMission(mid);
    while (w.tick < last) w.step();
    expect(w.getStateDigest()).toBe(hash);
  },
);
