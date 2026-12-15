import { expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { panelCovers } from '../packages/simulation-core/src/v3/markers.js';

function scene(drill: 'patient' | 'bold', stock = 100) {
  const s = createMission('junction'),
    front = s.formations[1],
    other = s.formations.find((f) => f.armyId === 1 && f.unitType === 'archers')!;
  Object.assign(front, { count: 16, shape: 'line', drill, x: 0, z: 15 });
  Object.assign(other, { count: 16, x: 0, z: -16 });
  s.formations = [front, other];
  s.mission!.stock = stock;
  s.mission!.orders = [{ tick: 1, group: other.id, order: 'hold' }];
  return new BattleSimulation(s);
}
function until(w: BattleSimulation, tick: number) {
  while (w.tick < tick) w.step();
  return w.mission!.current.groups[0];
}

it('honors the reaction delay, directional coverage and rest period in the live controller', () => {
  const w = scene('patient');
  const g = until(w, 30);
  expect(g.pressureSince).toBeGreaterThan(0);
  expect(g.intent).not.toBe('guard');
  const start = g.pressureSince;
  until(w, 50);
  expect(g.intent).toBe('guard');
  expect(g.since - start).toBeGreaterThanOrEqual(8);
  const active = g.active;
  expect(active).toBeLessThan(16);
  until(w, 100);
  expect(g.stats.blocks).toBeGreaterThan(0);
  expect(g.active).toBe(active);
  expect(panelCovers(0, 1, 2)).toBe(true);
  expect(panelCovers(0, 1, -2)).toBe(false);
  expect(panelCovers(Math.PI, 1, 2)).toBe(false);
  until(w, 120);
  expect(g.intent).not.toBe('guard');
  expect(g.panelReady).toBeGreaterThan(w.tick);
  until(w, g.panelReady - 1);
  expect(g.intent).not.toBe('guard');
  until(w, 165);
  expect(g.stats.guarded).toBeGreaterThan(1);
  const digest = w.getStateDigest();
  w.seek(58);
  w.seek(165);
  expect(w.getStateDigest()).toBe(digest);
  const bold = until(scene('bold'), 100);
  expect(bold.pressureSince).toBeGreaterThan(0);
  expect(bold.stats.blocks).toBe(0);
  expect(bold.active).toBeLessThan(active);
});
it('acts on a sustained visible signal without reading the other inventory', () => {
  const w = scene('patient', 0);
  const g = until(w, 100);
  expect(g.pressureSince).toBe(-1);
  expect(g.stats.warned).toBeGreaterThan(0);
  expect(g.stats.blocks).toBe(0);
  expect(g.stats.guarded).toBe(1);
  expect(g.active).toBe(16);
  expect(until(scene('bold', 0), 100).stats.guarded).toBe(0);
});
