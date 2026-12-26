import {
  contestedRidge,
  mixedCrossing,
  supplyLines,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattlefieldTerrain, TerrainRng } from '@battlelab/terrain';
import type { D97TheaterId } from '../d113_attention_memory_v3/index.js';
import type {
  D135ArenaId,
  D135ArenaSymmetryReport,
  D135CrossingMetric,
  D135FormationHeightPair,
} from './types.js';

/**
 * Opt-in V4 mirror-symmetric crossing arena.
 * Fixes both root causes discovered in D135 without touching V3 defaults:
 * 1. `terrain.layout = 'rotation-v1'` -> straight river at z = 0, exact 4-way
 *    symmetric terrain (`nx = |x|, nz = |z|`), identical heights on both banks.
 * 2. `mission.generals = ['disciplined-v1', 'disciplined-v1']` -> eliminates
 *    the V3 asymmetric built-in general pair (`['daring-v1', 'disciplined-v1']`).
 */
export function symmetricCrossing(seed: number): ScenarioV1 {
  const base = mixedCrossing(seed);
  return {
    ...base,
    id: 'v4_symmetric_crossing',
    name: 'The Symmetric Crossing (V4)',
    description:
      'Mirror-symmetric V4 evaluation variant of v3_mixed_crossing using layout=rotation-v1 (z=0 straight river) and symmetric built-in generals [disciplined-v1, disciplined-v1].',
    terrain: {
      ...base.terrain,
      layout: 'rotation-v1',
    },
    mission: base.mission
      ? {
          ...base.mission,
          generals: ['disciplined-v1', 'disciplined-v1'],
        }
      : undefined,
  };
}

/**
 * Opt-in V4 mirror-symmetric ridge arena.
 * Fixes both root causes discovered in D135 without touching V3 defaults:
 * 1. `terrain.layout = 'rotation-v1'` -> equal north/south ridges (15.5 * hillScale at z = ±84),
 *    equal west/east knolls (10.5 * hillScale at x = ±112.5, z = 0), symmetric fBM.
 * 2. `mission.generals = ['disciplined-v1', 'disciplined-v1']` -> eliminates
 *    the V3 asymmetric built-in general pair (`['daring-v1', 'disciplined-v1']`).
 */
export function symmetricRidge(seed: number): ScenarioV1 {
  const base = contestedRidge(seed);
  return {
    ...base,
    id: 'v4_symmetric_ridge',
    name: 'The Symmetric Ridge (V4)',
    description:
      'Mirror-symmetric V4 evaluation variant of v3_contested_ridge using layout=rotation-v1 and symmetric built-in generals [disciplined-v1, disciplined-v1].',
    terrain: {
      ...base.terrain,
      layout: 'rotation-v1',
    },
    mission: base.mission
      ? {
          ...base.mission,
          generals: ['disciplined-v1', 'disciplined-v1'],
        }
      : undefined,
  };
}

export function withSwappedGenerals(scenario: ScenarioV1): ScenarioV1 {
  const g = scenario.mission?.generals;
  if (!g || !scenario.mission) return scenario;
  return {
    ...scenario,
    mission: {
      ...scenario.mission,
      generals: [g[1], g[0]],
    },
  };
}

export function buildD135Scenario(arena: D135ArenaId, seed: number): ScenarioV1 {
  switch (arena) {
    case 'v3_mixed_crossing':
      return mixedCrossing(seed);
    case 'v3_contested_ridge':
      return contestedRidge(seed);
    case 'v4_symmetric_crossing':
      return symmetricCrossing(seed);
    case 'v4_symmetric_ridge':
      return symmetricRidge(seed);
    case 'v4_supply_lines':
      return supplyLines(seed);
  }
}

export function resolveLogicalTheater(arena: D135ArenaId): D97TheaterId {
  if (arena === 'v3_mixed_crossing' || arena === 'v4_symmetric_crossing') {
    return 'v3_mixed_crossing';
  }
  if (arena === 'v4_supply_lines') {
    return 'v4_supply_lines';
  }
  return 'v3_contested_ridge';
}

export function measureArenaSymmetry(
  arena: D135ArenaId,
  scenario: ScenarioV1,
): D135ArenaSymmetryReport {
  const terrain = new BattlefieldTerrain(scenario.terrain);
  const g0 = scenario.mission?.generals?.[0] ?? 'legacy';
  const g1 = scenario.mission?.generals?.[1] ?? 'legacy';
  const objX = scenario.mission?.x ?? 0;
  const objZ = scenario.mission?.z ?? 0;
  const objR = scenario.mission?.radius ?? 64;

  const crossings: D135CrossingMetric[] = terrain.crossings.map((c) => ({
    id: c.id,
    x: Number(c.x.toFixed(4)),
    z: Number(c.z.toFixed(4)),
    width: c.width,
    isBridge: c.isBridge,
    offsetFromCenterZ: Number((c.z - objZ).toFixed(4)),
  }));
  const maxCrossingOffsetAbsZ =
    crossings.length > 0
      ? Math.max(...crossings.map((c) => Math.abs(c.offsetFromCenterZ)))
      : 0;
  const crossingZSwing =
    crossings.length > 0
      ? Math.max(...crossings.map((c) => c.z)) - Math.min(...crossings.map((c) => c.z))
      : 0;

  const f0 = scenario.formations.filter((f) => f.armyId === 0);
  const f1 = scenario.formations.filter((f) => f.armyId === 1);
  const formationHeights: D135FormationHeightPair[] = [];
  let sum0 = 0;
  let sum1 = 0;
  let lowerCount = 0;
  let maxDiffAbs = 0;
  let zReflectionSpawnsSymmetric = true;
  let rot180SpawnsSymmetric = true;

  for (let i = 0; i < Math.min(f0.length, f1.length); i += 1) {
    const a = f0[i];
    const b = f1[i];
    const h0 = terrain.getHeight(a.x, a.z);
    const h1 = terrain.getHeight(b.x, b.z);
    const diff = h0 - h1;
    sum0 += h0;
    sum1 += h1;
    if (diff < -1e-4) lowerCount += 1;
    if (Math.abs(diff) > maxDiffAbs) maxDiffAbs = Math.abs(diff);
    if (Math.abs(a.x - b.x) > 1e-4 || Math.abs(a.z + b.z) > 1e-4) {
      zReflectionSpawnsSymmetric = false;
    }
    if (Math.abs(a.x + b.x) > 1e-4 || Math.abs(a.z + b.z) > 1e-4) {
      rot180SpawnsSymmetric = false;
    }
    formationHeights.push({
      name: a.name,
      x: a.x,
      absZ: Math.abs(a.z),
      seat0Height: Number(h0.toFixed(4)),
      seat1Height: Number(h1.toFixed(4)),
      diffSeat0MinusSeat1: Number(diff.toFixed(4)),
    });
  }

  const pairCount = Math.max(1, formationHeights.length);
  const seat0MeanSpawnHeight = sum0 / pairCount;
  const seat1MeanSpawnHeight = sum1 / pairCount;

  // Objective zone mean height (seat 0 half: z > objZ, seat 1 half: z < objZ)
  let objSum0 = 0;
  let objSum1 = 0;
  let objSamples = 0;
  for (let dx = -objR; dx <= objR; dx += 4) {
    for (let dz = 4; dz <= objR; dz += 4) {
      if (dx * dx + dz * dz <= objR * objR) {
        objSum0 += terrain.getHeight(objX + dx, objZ + dz);
        objSum1 += terrain.getHeight(objX + dx, objZ - dz);
        objSamples += 1;
      }
    }
  }
  const objectiveSeat0MeanHeight = objSamples > 0 ? objSum0 / objSamples : 0;
  const objectiveSeat1MeanHeight = objSamples > 0 ? objSum1 / objSamples : 0;

  // Full grid Z-reflection height asymmetry
  let gridSumAbs = 0;
  let gridMaxAbs = 0;
  let gridSamples = 0;
  for (let x = -terrain.halfW; x <= terrain.halfW; x += 8) {
    for (let z = 0; z <= terrain.halfD; z += 8) {
      const d = Math.abs(terrain.getHeight(x, z) - terrain.getHeight(x, -z));
      gridSumAbs += d;
      if (d > gridMaxAbs) gridMaxAbs = d;
      gridSamples += 1;
    }
  }

  const rotated = scenario.terrain.layout === 'rotation-v1';
  const riverPhase = rotated
    ? 0
    : new TerrainRng(scenario.terrain.seed * 7919 + 17).range(0, Math.PI * 2);
  const riverAmp = Math.min(26, terrain.depth * 0.055);

  const flankAsymmetryNotes: string[] = [];
  if (g0 !== g1) {
    flankAsymmetryNotes.push(`Built-in AI generals asymmetric: seat0=${g0}, seat1=${g1}`);
  }
  if (terrain.hasRiver && Math.abs(riverPhase) > 1e-6) {
    flankAsymmetryNotes.push(
      `River meander phase=${riverPhase.toFixed(6)} rad shifts crossings by up to ${maxCrossingOffsetAbsZ.toFixed(2)}m (swing ${crossingZSwing.toFixed(2)}m)`,
    );
  }
  if (gridMaxAbs > 1e-4) {
    flankAsymmetryNotes.push(
      `Terrain Z-reflection asymmetry: mean=${(gridSumAbs / Math.max(1, gridSamples)).toFixed(4)}m, max=${gridMaxAbs.toFixed(4)}m`,
    );
  }
  if (!rot180SpawnsSymmetric && zReflectionSpawnsSymmetric) {
    flankAsymmetryNotes.push(
      'Roster uses Z-reflection (same X, negated Z) rather than 180-deg rotation; active heavy cavalry spawns on west wing (-132) while reserve heavy cavalry spawns on east wing (+128).',
    );
  }

  return {
    arena,
    seed: scenario.seed,
    layout: scenario.terrain.layout ?? 'legacy',
    generals: [g0, g1],
    generalsSymmetric: g0 === g1,
    hasRiver: terrain.hasRiver,
    riverPhase: Number(riverPhase.toFixed(6)),
    riverAmp: Number(riverAmp.toFixed(4)),
    crossings,
    maxCrossingOffsetAbsZ: Number(maxCrossingOffsetAbsZ.toFixed(4)),
    crossingZSwing: Number(crossingZSwing.toFixed(4)),
    seat0MeanSpawnHeight: Number(seat0MeanSpawnHeight.toFixed(4)),
    seat1MeanSpawnHeight: Number(seat1MeanSpawnHeight.toFixed(4)),
    spawnHeightDiffMean: Number((seat0MeanSpawnHeight - seat1MeanSpawnHeight).toFixed(4)),
    seat0LowerFormationCount: lowerCount,
    totalFormationPairs: formationHeights.length,
    maxSpawnHeightDiffAbs: Number(maxDiffAbs.toFixed(4)),
    formationHeights,
    objectiveSeat0MeanHeight: Number(objectiveSeat0MeanHeight.toFixed(4)),
    objectiveSeat1MeanHeight: Number(objectiveSeat1MeanHeight.toFixed(4)),
    objectiveHeightDiff: Number((objectiveSeat0MeanHeight - objectiveSeat1MeanHeight).toFixed(4)),
    zReflectionMeanAbsDiff: Number((gridSumAbs / Math.max(1, gridSamples)).toFixed(4)),
    zReflectionMaxAbsDiff: Number(gridMaxAbs.toFixed(4)),
    zReflectionSpawnsSymmetric,
    rot180SpawnsSymmetric,
    flankAsymmetryNotes,
  };
}
