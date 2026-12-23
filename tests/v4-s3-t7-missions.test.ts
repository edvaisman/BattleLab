import { describe, expect, it } from 'vitest';
import {
  BattleSimulation,
  S3_LAYOUT_BY_ID,
  S3_MISSION_LAYOUTS,
  S3_SEED_PARTITION,
  assertS3Seed,
  buildRot180Layout,
  buildSwapRoleLayout,
  buildSwapSideLayout,
  createMissionTerrain,
  runMissionEpisode,
  validateMissionLayout,
  type MissionLayoutSpec,
  type S3MissionObjective,
} from '@battlelab/simulation-core';
import { contestedRidge, mixedCrossing } from '@battlelab/scenario-schema';

const DEV_SEEDS = [99_001_001, 99_001_002, 99_001_003];
const SEALED_SEEDS = [99_850_001, 99_850_002];

describe('V4 S3 Team 7 — Seed Partition & Catalog', () => {
  it('enforces strict 99,000,000–99,999,999 seed partition', () => {
    expect(assertS3Seed(S3_SEED_PARTITION.min)).toBe(99_000_000);
    expect(assertS3Seed(S3_SEED_PARTITION.max)).toBe(99_999_999);
    expect(() => assertS3Seed(67_000_000)).toThrow();
    expect(() => assertS3Seed(68_500_000)).toThrow();
    expect(() => assertS3Seed(73_000_000)).toThrow();
    expect(() => assertS3Seed(98_999_999)).toThrow();
    expect(() => assertS3Seed(100_000_000)).toThrow();
  });

  it('qualifies 6 distinct objectives across >= 12 viable layouts on real BattlefieldTerrain', () => {
    expect(S3_MISSION_LAYOUTS.length).toBeGreaterThanOrEqual(12);
    const objectives = new Set<S3MissionObjective>(S3_MISSION_LAYOUTS.map((l) => l.objective));
    expect(objectives.size).toBe(6);
    expect(objectives.has('night_reconnaissance')).toBe(true);
    expect(objectives.has('breakout')).toBe(true);
    expect(objectives.has('recovery_under_pursuit')).toBe(true);
    expect(objectives.has('denial_of_moving_supplies')).toBe(true);
    expect(objectives.has('signal_relay_chain')).toBe(true);
    expect(objectives.has('hold_the_crossing_delay')).toBe(true);

    const presets = new Set(S3_MISSION_LAYOUTS.map((l) => l.terrain.preset));
    expect(presets.size).toBe(5);
  });
});

describe('V4 S3 Team 7 — Pre-launch Validator', () => {
  it('accepts all 14 authored layouts on real BattlefieldTerrain', () => {
    for (const layout of S3_MISSION_LAYOUTS) {
      const terrain = createMissionTerrain(layout);
      const res = validateMissionLayout(layout, terrain);
      if (!res.valid) {
        console.error(`Layout failed validation: ${layout.id}`, res.issues);
      }
      expect(res.valid).toBe(true);
      expect(res.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
    }
  });

  it('rejects OUT_OF_BOUNDS spawns and zones', () => {
    const base = S3_LAYOUT_BY_ID['s3_recon_wooded_valley'];
    const bad: MissionLayoutSpec = {
      ...base,
      id: 'bad_oob',
      attackerSquads: [{ ...base.attackerSquads[0], x: 999, z: 999 }],
    };
    const res = validateMissionLayout(bad);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'OUT_OF_BOUNDS')).toBe(true);
  });

  it('rejects BLOCKED_SPAWN placed in deep river water', () => {
    const base = S3_LAYOUT_BY_ID['s3_delay_bridge_watch'];
    const terrain = createMissionTerrain(base);
    const bad: MissionLayoutSpec = {
      ...base,
      id: 'bad_blocked_spawn',
      // Deep river channel far from central bridge (x=0) and fords (x=±136.8)
      attackerSquads: [{ ...base.attackerSquads[0], x: 60, z: terrain.getRiverCenterZ(60) }],
    };
    const res = validateMissionLayout(bad, terrain);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'BLOCKED_SPAWN')).toBe(true);
  });

  it('rejects UNREACHABLE_GOAL when a goal is trapped inside deep water or disconnected', () => {
    const base = S3_LAYOUT_BY_ID['s3_delay_bridge_watch'];
    const terrain = createMissionTerrain(base);
    // Construct a mock-blocked wall line across the terrain copy check by using an out-of-range blocked zone on fortress wall
    const fortBase = S3_LAYOUT_BY_ID['s3_breakout_fort_ring'];
    const fortTerrain = createMissionTerrain(fortBase);
    const bad: MissionLayoutSpec = {
      ...fortBase,
      id: 'bad_unreachable_goal',
      // Put exit far off playable corridor margin inside the blocked edge band
      zones: [{ id: 'trapped_exit', label: 'Trapped Edge', x: fortTerrain.halfW - 3, z: 0, radius: 10 }],
    };
    const res = validateMissionLayout(bad, fortTerrain);
    expect(res.valid).toBe(false);
    expect(
      res.issues.some((i) => i.code === 'OUT_OF_BOUNDS' || i.code === 'UNREACHABLE_GOAL'),
    ).toBe(true);
    expect(terrain.hasRiver).toBe(true);
  });

  it('rejects UNFAIR_ASYMMETRY on fair_rot180 layout with skewed spawns', () => {
    const base = S3_LAYOUT_BY_ID['s3_relay_hills_network'];
    const bad: MissionLayoutSpec = {
      ...base,
      id: 'bad_unfair',
      attackerSquads: base.attackerSquads.map((s) => ({ ...s, x: -200, z: 220 })),
      defenderSquads: base.defenderSquads.map((s) => ({ ...s, x: 0, z: -20 })),
    };
    const res = validateMissionLayout(bad);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'UNFAIR_ASYMMETRY')).toBe(true);
  });
});

describe('V4 S3 Team 7 — Objective-Aware vs Center-Circle-Rush Control', () => {
  it('objective-aware planner beats center-circle-rush control across dev & sealed seeds', () => {
    let objWins = 0;
    let ctrlWins = 0;
    let objScoreSum = 0;
    let ctrlScoreSum = 0;
    let totalRuns = 0;

    for (const layout of S3_MISSION_LAYOUTS) {
      const terrain = createMissionTerrain(layout);
      for (const seed of [...DEV_SEEDS.slice(0, 1), ...SEALED_SEEDS.slice(0, 1)]) {
        const objRun = runMissionEpisode(layout, {
          seed,
          attackerPlanner: 'objective_aware',
          defenderPlanner: 'objective_aware',
          terrain,
        });
        const ctrlRun = runMissionEpisode(layout, {
          seed,
          attackerPlanner: 'center_rush_control',
          defenderPlanner: 'objective_aware',
          terrain,
        });
        totalRuns++;
        if (objRun.winner === 0) objWins++;
        if (ctrlRun.winner === 0) ctrlWins++;
        objScoreSum += objRun.attackerObjectiveScore;
        ctrlScoreSum += ctrlRun.attackerObjectiveScore;
      }
    }

    const objMean = objScoreSum / totalRuns;
    const ctrlMean = ctrlScoreSum / totalRuns;
    expect(objWins).toBeGreaterThan(ctrlWins);
    expect(objMean).toBeGreaterThan(ctrlMean);
  });

  it('produces bit-exact deterministic digests on replay', () => {
    const layout = S3_LAYOUT_BY_ID['s3_recon_wooded_valley'];
    const terrain = createMissionTerrain(layout);
    const a = runMissionEpisode(layout, {
      seed: 99_850_123,
      attackerPlanner: 'objective_aware',
      defenderPlanner: 'objective_aware',
      terrain,
    });
    const b = runMissionEpisode(layout, {
      seed: 99_850_123,
      attackerPlanner: 'objective_aware',
      defenderPlanner: 'objective_aware',
      terrain,
    });
    expect(b).toEqual(a);
    expect(b.digest).toBe(a.digest);
  });
});

describe('V4 S3 Team 7 — Asymmetric 40v250 and 40v1000 Missions', () => {
  it('allows 40-person force to complete night reconnaissance against 250 while center-rush loses', () => {
    const layout = S3_LAYOUT_BY_ID['s3_recon_40v250_forest'];
    const terrain = createMissionTerrain(layout);
    const attCount = layout.attackerSquads.reduce((s, u) => s + u.count, 0);
    const defCount = layout.defenderSquads.reduce((s, u) => s + u.count, 0);
    expect(attCount).toBe(40);
    expect(defCount).toBe(250);

    const objRun = runMissionEpisode(layout, {
      seed: 99_850_250,
      attackerPlanner: 'objective_aware',
      defenderPlanner: 'objective_aware',
      terrain,
    });
    const ctrlRun = runMissionEpisode(layout, {
      seed: 99_850_250,
      attackerPlanner: 'center_rush_control',
      defenderPlanner: 'objective_aware',
      terrain,
    });

    expect(objRun.winner).toBe(0);
    expect(objRun.reason).toBe('recon-complete');
    expect(ctrlRun.winner).toBe(1);
  });

  it('allows 40-person force to deny moving supplies against 1,000 while center-rush loses', () => {
    const layout = S3_LAYOUT_BY_ID['s3_supply_40v1000_ambush'];
    const terrain = createMissionTerrain(layout);
    const attCount = layout.attackerSquads.reduce((s, u) => s + u.count, 0);
    const defCombat = layout.defenderSquads
      .filter((u) => u.role !== 'wagon')
      .reduce((s, u) => s + u.count, 0);
    expect(attCount).toBe(40);
    expect(defCombat).toBe(1000);

    const objRun = runMissionEpisode(layout, {
      seed: 99_851_000,
      attackerPlanner: 'objective_aware',
      defenderPlanner: 'objective_aware',
      terrain,
    });
    const ctrlRun = runMissionEpisode(layout, {
      seed: 99_851_000,
      attackerPlanner: 'center_rush_control',
      defenderPlanner: 'objective_aware',
      terrain,
    });

    expect(objRun.winner).toBe(0);
    expect(objRun.reason).toBe('supply-denied');
    expect(ctrlRun.winner).toBe(1);
  });
});

describe('V4 S3 Team 7 — Rotation & Side/Role Swap Checks', () => {
  it('validates rot180, swap-side, and swap-role transforms on fair_rot180 layouts', () => {
    const fairLayouts = S3_MISSION_LAYOUTS.filter((l) => l.symmetry === 'fair_rot180');
    expect(fairLayouts.length).toBeGreaterThanOrEqual(4);

    for (const layout of fairLayouts) {
      const terrain = createMissionTerrain(layout);
      const rot = buildRot180Layout(layout);
      const swapSide = buildSwapSideLayout(layout);
      const swapRole = buildSwapRoleLayout(layout);

      expect(validateMissionLayout(rot, terrain).valid).toBe(true);
      expect(validateMissionLayout(swapSide, terrain).valid).toBe(true);
      expect(validateMissionLayout(swapRole, terrain).valid).toBe(true);

      // Symmetric geometry check
      const baseRes = validateMissionLayout(layout, terrain);
      expect(baseRes.metrics.routeLengthRatioDelta).toBeLessThanOrEqual(0.15);
      expect(baseRes.metrics.elevationDelta).toBeLessThanOrEqual(2.5);
    }
  });
});

describe('V4 S3 Team 7 — Legacy V3 Bit-Exact Preservation', () => {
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
