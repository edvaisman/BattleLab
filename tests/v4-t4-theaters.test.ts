import { describe, expect, it } from 'vitest';
import {
  ALL_V4_THEATER_IDS,
  compactTown,
  compactTownAssault,
  contestedRidge,
  generateTheaterVariant,
  mixedCrossing,
  riverValley,
  riverValleyAssault,
  validateScenario,
  woodedRidgeHidden,
  woodedRidgeHiddenAmbush,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattlefieldTerrain, exportTheaterOverlay } from '@battlelab/terrain';
import { BattleSimulation } from '@battlelab/simulation-core';

const TEST_SEEDS = [73_000_000, 73_000_001, 73_000_002, 73_000_003, 73_000_004, 73_000_005];

function buildTerrain(sc: ScenarioV1): BattlefieldTerrain {
  return new BattlefieldTerrain(sc.terrain, sc.mission?.district, sc.mission?.expanded, sc.mission?.streets);
}

function measureRot180Symmetry(sc: ScenarioV1) {
  const terrain = buildTerrain(sc);
  const side0 = sc.formations.filter((f) => f.armyId === 0);
  const side1 = sc.formations.filter((f) => f.armyId === 1);
  let maxRosterErr = 0;
  let maxElevDelta = 0;
  let maxCoverDelta = 0;

  for (let i = 0; i < side0.length; i++) {
    const a = side0[i];
    const b = side1[i];
    const err = Math.hypot(a.x + b.x, a.z + b.z);
    if (err > maxRosterErr) maxRosterErr = err;
    const hA = terrain.getHeight(a.x, a.z);
    const hB = terrain.getHeight(b.x, b.z);
    const cA = terrain.getForestCover(a.x, a.z);
    const cB = terrain.getForestCover(b.x, b.z);
    maxElevDelta = Math.max(maxElevDelta, Math.abs(hA - hB));
    maxCoverDelta = Math.max(maxCoverDelta, Math.abs(cA - cB));
  }

  const side0Trees = terrain.trees.filter((t) => t.z > 0 || (t.z === 0 && t.x > 0)).length;
  const side1Trees = terrain.trees.filter((t) => t.z < 0 || (t.z === 0 && t.x < 0)).length;
  const side0Rocks = terrain.rocks.filter((r) => r.z > 0 || (r.z === 0 && r.x > 0)).length;
  const side1Rocks = terrain.rocks.filter((r) => r.z < 0 || (r.z === 0 && r.x < 0)).length;

  return {
    terrain,
    maxRosterErr,
    maxElevDelta,
    maxCoverDelta,
    treeCount: terrain.trees.length,
    rockCount: terrain.rocks.length,
    side0Trees,
    side1Trees,
    side0Rocks,
    side1Rocks,
  };
}

it('keeps legacy layout absent and allows only a bounded terrain overlay', () => {
  const old = validateScenario(contestedRidge(73_000_000)).value!;
  expect('layout' in old.terrain).toBe(false);
  expect(riverValley().terrain.layout).toBe('rotation-v1');
  for (const n of [0, 1, 3.5, NaN, Infinity, 130])
    expect(() => exportTheaterOverlay(buildTerrain(old), old, n)).toThrow();
});

describe('V4-T4 three playable theaters', () => {
  const theaterPairs = [
    { id: 'v4_river_valley', fair: riverValley, asym: riverValleyAssault },
    { id: 'v4_wooded_ridge_hidden', fair: woodedRidgeHidden, asym: woodedRidgeHiddenAmbush },
    { id: 'v4_compact_town', fair: compactTown, asym: compactTownAssault },
  ] as const;

  for (const pair of theaterPairs) {
    it(`${pair.id}: fair rot180 achieves exact 0.0000 deltas across 73000000..73000005`, () => {
      for (const seed of TEST_SEEDS) {
        const sc = pair.fair(seed);
        const val = validateScenario(sc);
        expect(val.ok, val.errors.join(', ')).toBe(true);
        const m = measureRot180Symmetry(val.value!);
        expect(m.maxRosterErr).toBe(0);
        expect(m.maxElevDelta).toBe(0);
        expect(m.maxCoverDelta).toBe(0);
        expect(m.side0Trees).toBe(m.side1Trees);
        expect(m.side0Rocks).toBe(m.side1Rocks);
      }
    });

    it(`${pair.id}: asymmetric variant validates and exhibits intentional asymmetry`, () => {
      const sc = pair.asym(73_000_000);
      const val = validateScenario(sc);
      expect(val.ok, val.errors.join(', ')).toBe(true);
      expect(val.value!.terrain.layout).toBeUndefined();
      const m = measureRot180Symmetry(val.value!);
      expect(m.maxRosterErr).toBeGreaterThan(0);
    });
  }

  it('river valley has central bridge + 2 fords; compact town has regular blocks + open flanks', () => {
    const rv = riverValley(73_000_000);
    const rvTerrain = buildTerrain(rv);
    expect(rvTerrain.crossings.map((c) => c.id)).toEqual(['west_ford', 'central_bridge', 'east_ford']);
    expect(rvTerrain.crossings.filter((c) => c.isBridge)).toHaveLength(1);
    expect(rvTerrain.crossings.filter((c) => !c.isBridge)).toHaveLength(2);

    const ct = compactTown(73_000_000);
    const ctOverlay = exportTheaterOverlay(buildTerrain(ct), ct);
    expect(ctOverlay.blocks.count).toBeGreaterThan(0);
    expect(ctOverlay.blocks.pinchedBlocks).toBe(0);
    expect(ctOverlay.routes[0].blockedByStructure).toBe(false); // west open cavalry flank
    expect(ctOverlay.routes[2].blockedByStructure).toBe(false); // east open cavalry flank

    const ctAsym = compactTownAssault(73_000_000);
    const ctAsymOverlay = exportTheaterOverlay(buildTerrain(ctAsym), ctAsym);
    expect(ctAsymOverlay.blocks.pinchedBlocks).toBeGreaterThan(0);
  });

  it('procedural variant generator is deterministic and preserves rot180 fairness', () => {
    for (const id of ALL_V4_THEATER_IDS) {
      const a = generateTheaterVariant(id, 73_000_003, 'fair_rot180');
      const b = generateTheaterVariant(id, 73_000_003, 'fair_rot180');
      expect(a).toEqual(b);
      const m = measureRot180Symmetry(a);
      expect(m.maxRosterErr).toBe(0);
      expect(m.maxElevDelta).toBe(0);
      expect(m.maxCoverDelta).toBe(0);
      expect(m.side0Trees).toBe(m.side1Trees);
      expect(m.side0Rocks).toBe(m.side1Rocks);
    }
  });
});

describe('V4-T4 save/resume & V3 preservation', () => {
  it('all three fair theaters are bit-exact across save/resume', () => {
    for (const fn of [riverValley, woodedRidgeHidden, compactTown]) {
      const makeSim = () => {
        const sc = fn(73_000_000);
        sc.mission!.generals = ['balanced-v1', 'balanced-v1'];
        return new BattleSimulation(sc);
      };
      const simFull = makeSim();
      for (let t = 0; t < 200; t++) simFull.step();

      const simPart = makeSim();
      for (let t = 0; t < 100; t++) simPart.step();
      const snap = simPart.captureSnapshot();
      const simRest = makeSim();
      simRest.restoreSnapshot(snap);
      for (let t = 100; t < 200; t++) simRest.step();

      expect(simRest.getStateDigest()).toBe(simFull.getStateDigest());
      expect(simRest.getStateHash()).toBe(simFull.getStateHash());
    }
  });

  it('preserves v3_contested_ridge and v3_mixed_crossing digests bit-for-bit', () => {
    const ridge = contestedRidge(73_000_000);
    ridge.mission!.generals = ['balanced-v1', 'balanced-v1'];
    const simRidge = new BattleSimulation(ridge);
    for (let t = 0; t < 400; t++) simRidge.step();
    expect(simRidge.getStateDigest()).toBe('e2e45edf2b538cc1');
    expect(simRidge.getStateHash()).toBe('3e8aac4a');

    const crossing = mixedCrossing(73_000_000);
    crossing.mission!.generals = ['balanced-v1', 'balanced-v1'];
    const simCross = new BattleSimulation(crossing);
    for (let t = 0; t < 400; t++) simCross.step();
    expect(simCross.getStateDigest()).toBe('885424d1fb5cd899');
    expect(simCross.getStateHash()).toBe('c3034d5b');
  });
});

it('launches all six named maps with 1,500 a side, two reserves each and a working replay link', async () => {
  const { theaters, profileGame, serializeScenario, parseScenarioJson } = await import(
    '@battlelab/scenario-schema'
  );
  const { readLaunch, presetLink } = await import('../apps/web/src/missionLinks.js');
  const { loadGame } = await import('../apps/web/src/battleSetup.js');
  expect(new Set(theaters.map((t) => t.id)).size).toBe(6);
  for (const t of theaters) {
    const g = profileGame(t.id, 73_000_021)!;
    expect(loadGame(t.id)?.name).toBe(t.name);
    for (const side of [0, 1]) {
      const army = g.formations.filter((f) => f.armyId === side);
      expect(army.reduce((s, f) => s + f.count, 0)).toBe(1500);
      expect(army.filter((f) => f.duty === 'reserve')).toHaveLength(2);
    }
    expect(parseScenarioJson(serializeScenario(g)).value).toEqual(g);
    const url = new URL(presetLink('https://example.test/', g)!);
    expect(await readLaunch(url)).toEqual(g);
  }
}, 30000);
