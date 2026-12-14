import { it, expect } from 'vitest';
import {
  getDefaultScenario,
  getPresetById,
  validateScenario,
  serializeScenario,
  parseScenarioJson,
} from '@battlelab/scenario-schema';
import { BattleSimulation, SeededRng } from '@battlelab/simulation-core';

function small() {
  const s = getDefaultScenario();
  s.formations = s.armies.map((army) => ({
    ...s.formations[0],
    armyId: army.id,
    id: 'test' + army.id,
    count: 40,
    x: 0,
    facing: army.id ? 0 : Math.PI,
    z: army.id ? -3 : 3,
  }));
  return s;
}
it('rejects malformed catalogs, types, coordinates and allocations at both boundaries', () => {
  for (const patch of [
    { id: 'toString' },
    { unitType: 'constructor' },
    { unitType: ['archers'] },
    { shape: '__proto__' },
    { count: 0.5 },
    { count: 4001 },
    { count: NaN },
    { x: Infinity },
    { armyId: 1 },
  ]) {
    const s = small();
    Object.assign(s.formations[0], patch);
    expect(validateScenario(s).ok).toBe(false);
    expect(() => new BattleSimulation(s)).toThrow(RangeError);
  }
  for (const key of ['constructor', 'prototype', 'toString']) {
    const s = small();
    s.armies[0].factionId = key;
    expect(validateScenario(s).ok).toBe(false);
    Object.assign(s.terrain, { preset: key });
    expect(validateScenario(s).errors.join()).toContain('terrain preset');
  }
  const s = small();
  Object.assign(s.assumptions, { friendlyFire: 'false' });
  expect(validateScenario(s).ok).toBe(false);
  expect(parseScenarioJson('"' + '漢'.repeat(100000) + '"').errors[0]).toContain('byte');
  const large = small();
  large.formations = Array.from({ length: 8 }, (_, i) => ({
    ...large.formations[i % 2],
    id: 'f' + i,
    count: 3750,
  }));
  expect(parseScenarioJson(serializeScenario(large)).value).toEqual(large);
  large.formations[0].count++;
  expect(() => new BattleSimulation(large)).toThrow(/30000/);
});
it('preserves the unsnapped head during preview, forks only on request, and bounds repeated rewinds', () => {
  const sim = new BattleSimulation(small(), true, 60000);
  for (let t = 0; t < 1057; t++) sim.step();
  const head = sim.getStateDigest();
  const stats = sim.historyStats;
  expect(stats.first).toBeGreaterThan(0);
  expect(stats.bytes).toBeLessThanOrEqual(60000);
  expect(() => sim.seek(stats.first - 1)).toThrow();
  for (let i = 0; i < 4; i++) {
    sim.seek(stats.first + 3);
    expect(() => sim.step()).toThrow(/branchHere/);
    sim.seek(stats.last);
    expect(sim.getStateDigest()).toBe(head);
    expect(sim.historyStats).toEqual(stats);
  }
  sim.seek(stats.first + 4);
  sim.branchHere();
  expect(sim.historyStats.last).toBe(stats.first + 4);
  expect(() => sim.seek(stats.last)).toThrow();
  while (sim.tick < stats.last) sim.step();
  expect(sim.getStateDigest()).toBe(head);
});
it('replays active projectiles, wall precision, stance and assumptions through multiple restores', () => {
  const sim = new BattleSimulation(getPresetById('hilltop_siege')!);
  while (sim.tick < 600 && !sim.projCount) sim.step();
  expect(sim.projCount).toBeGreaterThan(0);
  sim.terrain.damageFortification(0, 0.0123456789);
  const snap = sim.captureSnapshot();
  const digest = sim.getStateDigest();
  sim.projVel[0] += 0.001;
  expect(sim.getStateDigest()).not.toBe(digest);
  sim.assumptions.friendlyFire = !sim.assumptions.friendlyFire;
  sim.formations[0].stance = 'hold';
  sim.terrain.damageFortification(0, 1e6);
  sim.restoreSnapshot(snap);
  expect(sim.getStateDigest()).toBe(digest);
  const run = () => {
    sim.restoreSnapshot(snap);
    sim.terrain.damageFortification(0, 1e6);
    for (let i = 0; i < 95; i++) sim.step(undefined, false);
    expect(sim.terrain.fortifications[0].breached).toBe(true);
    return sim.getStateDigest();
  };
  expect(run()).toEqual(run());
  const rng = new SeededRng(42);
  rng.setState(0);
  expect(rng.getState()).toBe(0);
});
it('keeps mirrored and swapped lifecycle totals exact during contact and routing', () => {
  let routed = false;
  const margins = [];
  for (const seed of [4, 187, 3001, 5002]) {
    for (const swapped of [false, true]) {
      const s = small();
      s.seed = seed;
      if (swapped) s.formations.reverse();
      const sim = new BattleSimulation(s);
      for (let t = 0; t < 500; t++) {
        sim.step();
        const pop = sim.getPopulationCounts();
        const [a, b] = sim.getArmySummaries();
        expect(a.alive + b.alive).toBe(pop.alive);
        expect(a.routing + b.routing).toBe(pop.routing);
        expect(a.casualties + b.casualties).toBe(pop.dead);
        routed ||= pop.routing > 0;
      }
      const [a, b] = sim.getArmySummaries();
      margins.push(a.alive - b.alive);
      const end = sim.getStateDigest();
      sim.seek(210);
      sim.seek(500);
      expect(sim.getStateDigest()).toBe(end);
    }
  }
  expect(routed).toBe(true);
  console.info('Signed survivor differences by seed and order', margins);
});

it('preserves V1 grid tie order across word boundaries and sparse clears', async () => {
  const { SpatialGrid } = await import('@battlelab/simulation-core');
  const grid = new SpatialGrid(760, 760, 50);
  const k = new Float32Array(200);
  const ids = new Uint32Array(50).fill(1);
  for (let i=0;i<50;i++) k[4*i]=i*3-325;
  grid.rebuild(k,ids,50);
  for (let i=0;i<49;i++) expect(grid.findNearestEnemy(k[4*i]+1.5,0,24,1,k,ids)).toBe(i);
  ids.fill(0);
  grid.rebuild(k,ids,50);
  expect(grid.findNearestEnemy(-280,0,30,1,k,ids)).toBe(-1);
});

it('reports bad JSON value types without invoking object coercion', () => {
  const s = small();
  for (const malformed of [{ toString: false }, [[{ toString: 'x' }]]]) {
    for (const bad of [
      { ...s, schemaVersion: malformed },
      { ...s, terrain: { ...s.terrain, preset: malformed } },
      { ...s, formations: [{ ...s.formations[0], unitType: malformed }, s.formations[1]] },
    ]) {
      const result = parseScenarioJson(JSON.stringify(bad));
      expect(result.ok).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    }
  }
});

it('preserves export and import roundtrips near the UTF-8 file size limit', () => {
  const s = small();
  const notes = Array<string>(12).fill('\u0000'.repeat(900));
  s.historicalNote = { facts: notes, disputed: notes, reconstruction: notes, abstractions: notes };
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  const extra = Math.floor((262144 - bytes(JSON.stringify(s))) / 4);
  expect(extra).toBeGreaterThan(0);
  for (let i = 0, left = extra; left > 0; i++, left -= 100) notes[i] += 'a'.repeat(Math.min(left, 100));
  expect(bytes(JSON.stringify(s, null, 2))).toBeGreaterThan(262144);
  expect(parseScenarioJson(serializeScenario(s)).value).toEqual(s);
  notes[0] += 'extra';
  expect(validateScenario(s).ok).toBe(false);
});
