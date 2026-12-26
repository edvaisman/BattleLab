import { describe, expect, it } from 'vitest';
import {
  aggregateD154Championship,
  assertD154Seed,
  buildD154MatchPairs,
  buildD154Schedule,
  computeD154DualAnchoredBradleyTerryElo,
  D151_SUPPLY_SEAT0_BIAS_BEFORE_D149,
  D154_ASTRA_SEED_MAX,
  D154_ASTRA_SEED_MIN,
  D154_CHAMPIONSHIP_SEEDS,
  D154_COMMANDER_IDS,
  D154_ROUTER_V3_PLUS_DIGEST,
  D154_ROUTER_V3_PLUS_POLICY,
  D154_SEED_MAX,
  D154_SEED_MIN,
  D154_V3_PARITY_EXPECTED_DIGEST,
  routeTheaterV3Plus,
  runD154Match,
} from '../packages/simulation-core/src/v4/d154_replication_and_router_v3_plus/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';

describe('Delivery 154 — 12-Seed Replication & router_v3_plus Upgrade Championship', () => {
  it('enforces seed partition 223M-223.99M and stays disjoint from Astra 67M-69.99M', () => {
    expect(D154_CHAMPIONSHIP_SEEDS).toHaveLength(12);
    expect(D154_CHAMPIONSHIP_SEEDS[0]).toBe(223_500_001);
    expect(D154_CHAMPIONSHIP_SEEDS[11]).toBe(223_500_012);
    for (const s of D154_CHAMPIONSHIP_SEEDS) {
      expect(() => assertD154Seed(s)).not.toThrow();
      expect(s).toBeGreaterThanOrEqual(D154_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D154_SEED_MAX);
      expect(s < D154_ASTRA_SEED_MIN || s > D154_ASTRA_SEED_MAX).toBe(true);
    }
    expect(() => assertD154Seed(68_000_001)).toThrow(RangeError);
    expect(() => assertD154Seed(220_500_001)).toThrow(RangeError);
  });

  it('routes Crossing->rules_baseline, Ridge->attention_memory_v2, Supply->attention_memory_v3 with zero v1', () => {
    expect(routeTheaterV3Plus('v4_true_symmetric_crossing').selectedCommander).toBe(
      'rules_baseline',
    );
    expect(routeTheaterV3Plus('v3_mixed_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV3Plus('river_crossing').selectedCommander).toBe('rules_baseline');

    expect(routeTheaterV3Plus('v4_true_symmetric_ridge').selectedCommander).toBe(
      'attention_memory_v2',
    );
    expect(routeTheaterV3Plus('v3_contested_ridge').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV3Plus('contested_ridge').selectedCommander).toBe('attention_memory_v2');

    expect(routeTheaterV3Plus('v4_true_symmetric_supply').selectedCommander).toBe(
      'attention_memory_v3',
    );
    expect(routeTheaterV3Plus('v4_supply_lines').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV3Plus('supply_lines').selectedCommander).toBe('attention_memory_v3');

    const fb = routeTheaterV3Plus('unknown_theater');
    expect(fb.usedFallback).toBe(true);
    expect(fb.selectedCommander).toBe('rules_baseline');
    expect(D154_ROUTER_V3_PLUS_POLICY.routerDigest).toBe(D154_ROUTER_V3_PLUS_DIGEST);
  });

  it('builds 432 ordered seat-swapped matches across 4 commanders x 3 arenas x 12 seeds', () => {
    const pairs = buildD154MatchPairs(D154_COMMANDER_IDS);
    expect(pairs).toHaveLength(12);
    const schedule = buildD154Schedule();
    expect(schedule).toHaveLength(432);
    expect(new Set(schedule.map((r) => r.arena)).size).toBe(3);
    expect(new Set(schedule.map((r) => r.seed)).size).toBe(12);
  });

  it('computes dual-anchored BT Elo (rules=1500 and mean=1500) and Supply bias delta accurately', () => {
    const synthetic = D154_CHAMPIONSHIP_SEEDS.slice(0, 2).flatMap((seed) =>
      buildD154MatchPairs(D154_COMMANDER_IDS).map(([seat0, seat1]) => ({
        arena: 'v4_true_symmetric_supply' as const,
        logicalTheater: 'v4_supply_lines' as const,
        seed,
        seat0,
        seat1,
        ticks: 1600,
        winnerArmyId: (seat0 === 'theater_meta_router_v3_plus'
          ? 0
          : seat1 === 'theater_meta_router_v3_plus'
            ? 1
            : -1) as -1 | 0 | 1,
        winnerCommander:
          seat0 === 'theater_meta_router_v3_plus' || seat1 === 'theater_meta_router_v3_plus'
            ? ('theater_meta_router_v3_plus' as const)
            : ('draw' as const),
        controlTicks: [100, 100] as [number, number],
        casualties: [10, 10] as [number, number],
        scoreMarginSeat0MinusSeat1: 0,
        conservationViolations: 0,
        trueDeadViolations: 0,
        fogLeakViolations: 0,
        nanViolations: 0,
        seat0LatencyMeanMs: 0.1,
        seat1LatencyMeanMs: 0.1,
        seat0LatencyP95Ms: 0.2,
        seat1LatencyP95Ms: 0.2,
        seat0RoutedCounts: {},
        seat1RoutedCounts: {},
      })),
    );
    const { rulesAnchored, meanAnchored } = computeD154DualAnchoredBradleyTerryElo(
      D154_COMMANDER_IDS,
      synthetic,
    );
    expect(rulesAnchored.rules_baseline).toBe(1500);
    expect(rulesAnchored.theater_meta_router_v3_plus).toBeGreaterThan(
      rulesAnchored.rules_baseline,
    );
    const meanVal =
      (meanAnchored.theater_meta_router_v3_plus +
        meanAnchored.theater_meta_router_v3_hybrid +
        meanAnchored.attention_memory_v2 +
        meanAnchored.rules_baseline) /
      4;
    expect(Math.abs(meanVal - 1500)).toBeLessThan(0.05);

    const report = aggregateD154Championship({
      matches: synthetic,
      seeds: D154_CHAMPIONSHIP_SEEDS.slice(0, 2),
      arenas: ['v4_true_symmetric_supply'],
      bootstrapReplicates: 50,
    });
    expect(report.routerId).toBe('theater_meta_router_v3_plus');
    expect(report.symmetryFixesActive.d143ChainFix).toBe(true);
    expect(report.symmetryFixesActive.d149SupplyNeuralFix).toBe(true);
    expect(report.symmetricExecution).toBe(true);
    expect(report.bootstrapMethod).toBe('seed_cluster_bootstrap');
    expect(report.supplySeat0BiasBeforeD149).toBe(D151_SUPPLY_SEAT0_BIAS_BEFORE_D149);
  });

  it('executes live matches with zero violations and exact routing across all 3 arenas', () => {
    const expectedPlus = {
      v4_true_symmetric_crossing: 'rules_baseline',
      v4_true_symmetric_ridge: 'attention_memory_v2',
      v4_true_symmetric_supply: 'attention_memory_v3',
    } as const;
    const expectedHybrid = {
      v4_true_symmetric_crossing: 'rules_baseline',
      v4_true_symmetric_ridge: 'attention_memory_v2',
      v4_true_symmetric_supply: 'attention_memory_v2',
    } as const;
    for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
      const res = runD154Match({
        arena,
        seed: 223_500_001,
        seat0: 'theater_meta_router_v3_plus',
        seat1: 'theater_meta_router_v3_hybrid',
        maxTicks: 200,
        decisionIntervalTicks: 100,
      });
      expect(res.conservationViolations).toBe(0);
      expect(res.trueDeadViolations).toBe(0);
      expect(res.fogLeakViolations).toBe(0);
      expect(res.nanViolations).toBe(0);
      expect((res.seat0RoutedCounts[expectedPlus[arena]] ?? 0) > 0).toBe(true);
      expect((res.seat1RoutedCounts[expectedHybrid[arena]] ?? 0) > 0).toBe(true);
    }
  });

  it('preserves exact V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D154_V3_PARITY_EXPECTED_DIGEST);
  });
});
