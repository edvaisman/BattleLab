import { expect, it } from 'vitest';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';

function traffic() {
  const s = createMission('crossroads'),
    wide = createMission('grand').formations[0],
    line = s.formations[0],
    other = s.formations.at(-1)!;
  Object.assign(wide, { count: 1, x: 0, z: 21, duty: 'line' });
  Object.assign(line, { id: 'line', count: 24, x: 0, z: 36, shape: 'line', duty: 'line', stance: 'hold' });
  Object.assign(other, { id: 'other', count: 2, x: 270, z: -230, duty: 'line' });
  s.formations = [wide, line, other];
  Object.assign(s.mission!, {
    x: 0,
    z: -90,
    radius: 40,
    sustain: 240,
    orders: [
      { tick: 1, group: wide.id, order: 'leave' },
      { tick: 1, group: 'line', order: 'hold' },
      { tick: 1, group: 'other', order: 'hold' },
    ],
  });
  expect(validateScenario(s).errors).toEqual([]);
  return new BattleSimulation(s);
}

it('a stationary group makes space for a departing wide teammate and closes up with the original owners', () => {
  const w = traffic(),
    a = w.kinematicsA,
    slots = w.slotIndex.slice(),
    initial = a.slice();
  let peak = 0,
    min = Infinity,
    recovered = 0,
    events = 0;
  for (let i = 0; i < 800; i++) {
    w.step();
    for (let j = 1; j <= 24; j++) {
      const x = a[4 * j],
        z = a[4 * j + 1];
      const shift = Math.hypot(x - initial[4 * j], z - initial[4 * j + 1]);
      peak = Math.max(peak, shift);
      if (i === 799) recovered = Math.max(recovered, shift);
      min = Math.min(min, Math.hypot(x - a[0], z - a[1]));
      if (w.mission!.passing.gap[j]) events++;
    }
  }
  expect(a[1]).toBeGreaterThan(65);
  expect(events).toBeGreaterThan(0);
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThan(4);
  expect(min).toBeGreaterThan(2.68);
  expect(recovered).toBeLessThan(0.6);
  expect(w.formations[1].cohesion).toBeGreaterThan(0.95);
  expect(w.slotIndex).toEqual(slots);
  const hash = w.getStateDigest();
  w.seek(198);
  w.seek(800);
  expect(w.getStateDigest()).toBe(hash);
});
it('reproduces the blocked control when no one temporarily yields', () => {
  const w = traffic();
  w.mission!.passing.prepare = () => {};
  for (let i = 0; i < 800; i++) w.step();
  expect(w.kinematicsA[1]).toBeGreaterThan(25);
  expect(w.kinematicsA[1]).toBeLessThan(34);
  expect(w.formations[0].movement.withdrawn).toBe(0);
});
