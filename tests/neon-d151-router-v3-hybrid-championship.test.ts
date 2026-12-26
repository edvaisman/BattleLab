import { describe, expect, it } from 'vitest';
import {
  aggregateD151Championship,
  assertD151Seed,
  buildD151MatchPairs,
  buildD151Schedule,
  computeD151DualAnchoredBradleyTerryElo,
  D151_ASTRA_SEED_MAX,
  D151_ASTRA_SEED_MIN,
  D151_CHAMPIONSHIP_SEEDS,
  D151_COMMANDER_IDS,
  D151_ROUTER_V3_HYBRID_DIGEST,
  D151_ROUTER_V3_HYBRID_POLICY,
  D151_SEED_MAX,
  D151_SEED_MIN,
  D151_V3_PARITY_EXPECTED_DIGEST,
  routeTheaterV3Hybrid,
  runD151Match,
} from '../packages/simulation-core/src/v4/d151_router_v3_hybrid_championship/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';

describe('Delivery 151 — 12-Seed theater_meta_router_v3_hybrid Promotion Championship', () => {
  it('enforces seed partition 220M-220.99M and stays disjoint from Astra 67M-69.99M', () => {
    expect(D151_CHAMPIONSHIP_SEEDS).toHaveLength(12);
    expect(D151_CHAMPIONSHIP_SEEDS[0]).toBe(220_500_001);
    expect(D151_CHAMPIONSHIP_SEEDS[11]).toBe(220_500_012);
    for (const s of D151_CHAMPIONSHIP_SEEDS) {
      expect(() => assertD151Seed(s)).not.toThrow();
      expect(s).toBeGreaterThanOrEqual(D151_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D151_SEED_MAX);
      expect(s < D151_ASTRA_SEED_MIN || s > D151_ASTRA_SEED_MAX).toBe(true);
    }
    expect(() => assertD151Seed(68_000_001)).toThrow(RangeError);
    expect(() => assertD151Seed(215_500_001)).toThrow(RangeError);
  });

  it('routes Crossing->rules_baseline, Ridge->attention_memory_v2, Supply->attention_memory_v2 with zero v1', () => {
    expect(routeTheaterV3Hybrid('v4_true_symmetric_crossing').selectedCommander).toBe(
      'rules_baseline',
    );
    expect(routeTheaterV3Hybrid('v3_mixed_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV3Hybrid('river_crossing').selectedCommander).toBe('rules_baseline');

    expect(routeTheaterV3Hybrid('v4_true_symmetric_ridge').selectedCommander).toBe(
      'attention_memory_v2',
    );
    expect(routeTheaterV3Hybrid('v3_contested_ridge').selectedCommander).toBe(
      'attention_memory_v2',
    );
    expect(routeTheaterV3Hybrid('contested_ridge').selectedCommander).toBe('attention_memory_v2');

    expect(routeTheaterV3Hybrid('v4_true_symmetric_supply').selectedCommander).toBe(
      'attention_memory_v2',
    );
    expect(routeTheaterV3Hybrid('v4_supply_lines').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV3Hybrid('supply_lines').selectedCommander).toBe('attention_memory_v2');

    const fb = routeTheaterV3Hybrid('unknown_theater');
    expect(fb.usedFallback).toBe(true);
    expect(fb.selectedCommander).toBe('rules_baseline');
    expect(D151_ROUTER_V3_HYBRID_POLICY.routerDigest).toBe(D151_ROUTER_V3_HYBRID_DIGEST);
  });

  it('builds 432 ordered seat-swapped matches across 4 commanders x 3 arenas x 12 seeds', () => {
    const pairs = buildD151MatchPairs(D151_COMMANDER_IDS);
    expect(pairs).toHaveLength(12);
    const schedule = buildD151Schedule();
    expect(schedule).toHaveLength(432);
    expect(new Set(schedule.map((r) => r.arena)).size).toBe(3);
    expect(new Set(schedule.map((r) => r.seed)).size).toBe(12);
  });

  it('computes dual-anchored BT Elo (rules=1500 and mean=1500) accurately', () => {
    const synthetic = D151_CHAMPIONSHIP_SEEDS.slice(0, 2).flatMap((seed) =>
      buildD151MatchPairs(D151_COMMANDER_IDS).map(([seat0, seat1]) => ({
        arena: 'v4_true_symmetric_crossing' as const,
        logicalTheater: 'v3_mixed_crossing' as const,
        seed,
        seat0,
        seat1,
        ticks: 1600,
        winnerArmyId: (seat0 === 'theater_meta_router_v3_hybrid'
          ? 0
          : seat1 === 'theater_meta_router_v3_hybrid'
            ? 1
            : -1) as -1 | 0 | 1,
        winnerCommander:
          seat0 === 'theater_meta_router_v3_hybrid' || seat1 === 'theater_meta_router_v3_hybrid'
            ? ('theater_meta_router_v3_hybrid' as const)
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
    const { rulesAnchored, meanAnchored } = computeD151DualAnchoredBradleyTerryElo(
      D151_COMMANDER_IDS,
      synthetic,
    );
    expect(rulesAnchored.rules_baseline).toBe(1500);
    expect(rulesAnchored.theater_meta_router_v3_hybrid).toBeGreaterThan(
      rulesAnchored.rules_baseline,
    );
    const meanVal =
      (meanAnchored.theater_meta_router_v3_hybrid +
        meanAnchored.attention_memory_v2 +
        meanAnchored.attention_memory_v3 +
        meanAnchored.rules_baseline) /
      4;
    expect(Math.abs(meanVal - 1500)).toBeLessThan(0.05);

    const report = aggregateD151Championship({
      matches: synthetic,
      seeds: D151_CHAMPIONSHIP_SEEDS.slice(0, 2),
      arenas: ['v4_true_symmetric_crossing'],
      bootstrapReplicates: 50,
    });
    expect(report.routerId).toBe('theater_meta_router_v3_hybrid');
    expect(report.symmetryFixActive).toBe(true);
    expect(report.symmetricExecution).toBe(true);
    expect(report.bootstrapMethod).toBe('seed_cluster_bootstrap');
  });

  it('executes live matches with zero violations and exact routing across all 3 arenas', () => {
    const expectedRoute = {
      v4_true_symmetric_crossing: 'rules_baseline',
      v4_true_symmetric_ridge: 'attention_memory_v2',
      v4_true_symmetric_supply: 'attention_memory_v2',
    } as const;
    for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
      const res = runD151Match({
        arena,
        seed: 220_500_001,
        seat0: 'theater_meta_router_v3_hybrid',
        seat1: 'rules_baseline',
        maxTicks: 200,
        decisionIntervalTicks: 100,
      });
      expect(res.conservationViolations).toBe(0);
      expect(res.trueDeadViolations).toBe(0);
      expect(res.fogLeakViolations).toBe(0);
      expect(res.nanViolations).toBe(0);
      expect((res.seat0RoutedCounts[expectedRoute[arena]] ?? 0) > 0).toBe(true);
    }
  });

  it('preserves exact V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D151_V3_PARITY_EXPECTED_DIGEST);
  });
});
