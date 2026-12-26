import { describe, expect, it } from 'vitest';
import {
  CHALLENGE_IRONTHROAT_ASYMMETRIC,
  D49_ALL_SCENARIOS,
  D49_CORE_MAPS,
  D49_LESSON_CONFIGS,
  D49_SEED_PARTITION,
  MAP_BROKEN_CROSSING,
  MAP_OPEN_PLAIN,
  MAP_TOWN,
  SHOWCASE_SALT_ROAD_3000,
  assertD49Seed,
  createD49Terrain,
  isD49SealedSeed,
  runD49Scenario,
  validateD49Map,
  validateReflectedSeatFairness,
  type D49MapArchetype,
  type D49ObjectiveType,
} from '../packages/simulation-core/src/v4/ch2/d49_victory/index.js';

const DEV_SEEDS = [117_000_101, 117_123_456, 117_500_007] as const;
const SEALED_SEEDS = [117_850_001, 117_950_042] as const;

describe('Neon #164 Delivery 49 — Seed Partition & Catalog', () => {
  it('enforces strict 117,000,000–117,999,999 seed partition', () => {
    expect(assertD49Seed(D49_SEED_PARTITION.min)).toBe(117_000_000);
    expect(assertD49Seed(D49_SEED_PARTITION.max)).toBe(117_999_999);
    expect(isD49SealedSeed(117_849_999)).toBe(false);
    expect(isD49SealedSeed(117_850_000)).toBe(true);
    expect(() => assertD49Seed(67_500_000)).toThrow();
    expect(() => assertD49Seed(69_999_999)).toThrow();
    expect(() => assertD49Seed(99_000_001)).toThrow();
    expect(() => assertD49Seed(116_999_999)).toThrow();
    expect(() => assertD49Seed(118_000_000)).toThrow();
  });

  it('provides 6 materially different maps covering all 7 objective types', () => {
    expect(D49_CORE_MAPS).toHaveLength(6);
    const archetypes = new Set<D49MapArchetype>(D49_CORE_MAPS.map((m) => m.archetype));
    expect(archetypes).toEqual(
      new Set<D49MapArchetype>([
        'open_plain',
        'broken_crossing',
        'wooded_heights',
        'narrow_pass',
        'town',
        'supply_corridor',
      ]),
    );

    const objectives = new Set<D49ObjectiveType>();
    for (const m of D49_CORE_MAPS) {
      expect(m.victoryPaths).toHaveLength(2);
      expect(m.victoryPaths[0].id).not.toBe(m.victoryPaths[1].id);
      expect(m.victoryPaths[0].objectiveType).not.toBe(m.victoryPaths[1].objectiveType);
      objectives.add(m.victoryPaths[0].objectiveType);
      objectives.add(m.victoryPaths[1].objectiveType);
    }
    expect(objectives).toEqual(
      new Set<D49ObjectiveType>([
        'rescue',
        'pursuit',
        'delay',
        'breakthrough',
        'escort',
        'raid',
        'defense',
      ]),
    );
  });

  it('includes 3 short lessons, a 3,000-person showcase, and an asymmetric challenge', () => {
    expect(D49_LESSON_CONFIGS).toHaveLength(3);
    for (const lesson of D49_LESSON_CONFIGS) {
      expect(lesson.category).toBe('lesson');
      expect(lesson.maxTicks).toBeLessThanOrEqual(500);
      expect(lesson.lessonGoal).toBeTruthy();
    }

    const showcaseTotal =
      SHOWCASE_SALT_ROAD_3000.side0Squads.reduce((a, b) => a + b.count, 0) +
      SHOWCASE_SALT_ROAD_3000.side1Squads.reduce((a, b) => a + b.count, 0);
    expect(showcaseTotal).toBe(3000);

    const asymS0 = CHALLENGE_IRONTHROAT_ASYMMETRIC.side0Squads.reduce((a, b) => a + b.count, 0);
    const asymS1 = CHALLENGE_IRONTHROAT_ASYMMETRIC.side1Squads.reduce((a, b) => a + b.count, 0);
    expect(asymS0).toBe(960);
    expect(asymS1).toBe(240);
    expect(asymS0 / asymS1).toBe(4);
  });
});

describe('Neon #164 Delivery 49 — Real Terrain Validation & Symmetry', () => {
  it('validates spawns, zones, reachability, and withdrawal paths across all 11 scenarios', () => {
    for (const map of D49_ALL_SCENARIOS) {
      const terrain = createD49Terrain(map);
      const res = validateD49Map(map, terrain);
      if (!res.valid) {
        console.error(`Validation failed for ${map.id}:`, res.issues);
      }
      expect(res.valid).toBe(true);
      expect(res.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
      expect(res.metrics.reachableObjectives).toBe(res.metrics.totalObjectivesChecked);
      expect(res.metrics.reachableWithdrawals).toBe(res.metrics.totalWithdrawalsChecked);
    }
  });

  it('passes reflected rot180 seat fairness for all symmetric core maps', () => {
    const symmetricMaps = D49_CORE_MAPS.filter((m) => m.symmetry === 'fair_rot180');
    expect(symmetricMaps).toHaveLength(5);
    for (const map of symmetricMaps) {
      const sym = validateReflectedSeatFairness(map);
      if (!sym.fair) {
        console.error(`Symmetry failed for ${map.id}:`, {
          routeDelta: sym.routeDelta,
          elevationDelta: sym.elevationDelta,
          baseIssues: sym.base.issues,
          reflectedIssues: sym.reflected.issues,
        });
      }
      expect(sym.fair).toBe(true);
    }
  });
});

describe('Neon #164 Delivery 49 — Real Play, Dual Victory Paths, Withdrawal & Determinism', () => {
  it('is strictly deterministic on identical dev and sealed seeds', () => {
    for (const seed of [DEV_SEEDS[0], SEALED_SEEDS[0]]) {
      const r1 = runD49Scenario(MAP_OPEN_PLAIN, seed, 'path_a_objective', 'path_a_objective');
      const r2 = runD49Scenario(MAP_OPEN_PLAIN, seed, 'path_a_objective', 'path_a_objective');
      expect(r1.digest).toBe(r2.digest);
      expect(r1.winner).toBe(r2.winner);
      expect(r1.reason).toBe(r2.reason);
      expect(r1.side0Score).toEqual(r2.side0Score);
    }
  });

  it('exercises both Path A and Path B under real play on Town', () => {
    const resA = runD49Scenario(MAP_TOWN, DEV_SEEDS[1], 'path_a_objective', 'orderly_withdraw');
    const resB = runD49Scenario(MAP_TOWN, DEV_SEEDS[1], 'path_b_disrupt', 'orderly_withdraw');

    expect(resA.totalRepresented).toBe(180);
    expect(resB.totalRepresented).toBe(180);
    expect(resA.side0Score.totalScore).toBeGreaterThan(0);
    expect(resB.side0Score.totalScore).toBeGreaterThan(0);
    expect(resA.digest).not.toBe(resB.digest);
  });

  it('rewards orderly withdrawal with preserved troops, resources, and score over fighting to annihilation', () => {
    const withdraw = runD49Scenario(
      MAP_BROKEN_CROSSING,
      DEV_SEEDS[2],
      'orderly_withdraw',
      'fight_to_end',
    );
    expect(withdraw.withdrawnSide).toBe(0);
    expect(withdraw.reason).toBe('orderly-withdrawal-side0');
    expect(withdraw.side0Alive).toBeGreaterThan(0);
    expect(withdraw.side0ResourcesPreserved).toBeGreaterThan(0);
    expect(withdraw.side0Score.preservationScore).toBeGreaterThan(0);
    expect(withdraw.side0Score.annihilationPenalty).toBe(0);
  });

  it('runs the 3,000-person showcase and 4:1 asymmetric challenge cleanly', () => {
    const showcase = runD49Scenario(
      SHOWCASE_SALT_ROAD_3000,
      DEV_SEEDS[0],
      'path_a_objective',
      'path_b_disrupt',
    );
    expect(showcase.totalRepresented).toBe(3000);
    expect(showcase.endTick).toBeGreaterThan(0);

    const asym = runD49Scenario(
      CHALLENGE_IRONTHROAT_ASYMMETRIC,
      SEALED_SEEDS[1],
      'path_a_objective',
      'orderly_withdraw',
    );
    expect(asym.totalRepresented).toBe(1200);
    expect(asym.side0Initial).toBe(960);
    expect(asym.side1Initial).toBe(240);
    expect(asym.endTick).toBeGreaterThan(0);
  });
});
