import { expect, it } from 'vitest';
import { BattlefieldTerrain, NavigationGrid, SurfaceType } from '@battlelab/terrain';
import { getPresetById } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';

it('projects blocked start and goal, handles isolated cells and disallows diagonal corner cuts', () => {
  const grid = new NavigationGrid(3, 3, new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 1]));
  expect(grid.route(0, 7)?.next).not.toBe(0);
  expect(grid.route(1, 8)?.next).not.toBe(8);
  expect(new NavigationGrid(2, 2, new Uint8Array([0, 1, 1, 0])).route(0, 3)).toBeNull();
  expect(new NavigationGrid(2, 2, new Uint8Array([1, 1, 1, 1])).route(0, 3)).toBeNull();
});
it('computes Euclidean clearance and rejects a passage narrower than the radius', () => {
  const blocked = new Uint8Array(11 * 11);
  for (let r = 0; r < 11; r++) if (r !== 5) blocked[r * 11 + 5] = 1;
  const narrow = new NavigationGrid(11, 11, blocked);
  expect(narrow.distanceSquared[5 * 11 + 3]).toBe(5);
  expect(narrow.route(56, 64)?.clearance).toBe(1);
  expect(new NavigationGrid(11, 11, blocked, 2).route(56, 64)).toBeNull();
});
it('invalidates cached paths on a dynamic breach and on restore', () => {
  const t = new BattlefieldTerrain(getPresetById('hilltop_siege')!.terrain);
  const hp = t.cloneFortificationHp();
  const next = () => t.computeRouteWaypoint(0, t.fortLineZ + 16, 0, t.fortLineZ - 16);
  const before = next();
  expect(before).toEqual({ x: 0, z: t.fortLineZ + 16, viaChokepoint: true, width: 0 });
  t.damageFortification(4, 1e6);
  expect(next().x).toBe(0);
  expect(next().z).toBeLessThan(t.fortLineZ);
  t.restoreFortificationHp(hp);
  expect(next()).toEqual(before);
});
it('crosses a river at a walkable point, constricts the layout and replays the route', () => {
  const sim = new BattleSimulation(getPresetById('granicus_river')!);
  const terrain = sim.terrain;
  let x = 46,
    z = 80;
  for (let i = 0; i < 260 && z > -60; i++) {
    const next = terrain.computeRouteWaypoint(x, z, 46, -80);
    const d = Math.hypot(next.x - x, next.z - z);
    expect(d).toBeGreaterThan(0);
    x += (next.x - x) / d;
    z += (next.z - z) / d;
    expect(terrain.getSurfaceAt(x, z)).not.toBe(SurfaceType.DEEP_WATER);
  }
  expect(z).toBeLessThan(-59);
  let constricted = false;
  for (let i = 0; i < 450; i++) {
    sim.step();
    constricted ||= sim.formations.some((f) => f.colsEff < f.cols);
  }
  expect(constricted).toBe(true);
  const before = sim.getStateDigest();
  sim.seek(391);
  sim.seek(450);
  expect(sim.getStateDigest()).toEqual(before);
});
