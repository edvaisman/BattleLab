import { describe, expect, it } from 'vitest';
import {
  assertD155Seed,
  buildD155Schedule,
  D155_CHAMPIONSHIP_SEEDS,
  D155_COMMANDER_IDS,
  D155_ROUTER_V4_DIGEST,
  D155_ROUTER_V4_POLICY,
  D155_SEED_MAX,
  D155_SEED_MIN,
  D155_V3_PARITY_EXPECTED_DIGEST,
  routeTheaterV4,
  runD155Championship,
  runD155Match,
} from '../packages/simulation-core/src/v4/d155_router_v4_championship/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';

describe('BattleLab D155 theater_meta_router_v4 championship', () => {
  it('routes Crossing->rules_baseline, Ridge->v2, Supply->rules_baseline with zero v1 and deterministic digest', () => {
    expect(D155_ROUTER_V4_POLICY.routerId).toBe('theater_meta_router_v4');
    expect(D155_ROUTER_V4_POLICY.version).toBe('4.0.0');
    expect(D155_ROUTER_V4_POLICY.fallbackCommander).toBe('rules_baseline');
    expect(D155_ROUTER_V4_DIGEST).toMatch(/^[0-9a-f]{16}$/);

    // D97 theater keys
    expect(routeTheaterV4('v3_mixed_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4('v3_contested_ridge').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV4('v4_supply_lines').selectedCommander).toBe('rules_baseline');

    // D84 theater keys
    expect(routeTheaterV4('river_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4('contested_ridge').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV4('supply_lines').selectedCommander).toBe('rules_baseline');

    // True-symmetric arena keys
    expect(routeTheaterV4('v4_true_symmetric_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4('v4_true_symmetric_ridge').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV4('v4_true_symmetric_supply').selectedCommander).toBe('rules_baseline');

    // Unknown theater fallback
    const fb = routeTheaterV4('unknown_theater');
    expect(fb.usedFallback).toBe(true);
    expect(fb.selectedCommander).toBe('rules_baseline');
    expect(fb.routerDigest).toBe(D155_ROUTER_V4_DIGEST);

    // Zero v1 anywhere in policy
    const serialized = JSON.stringify(D155_ROUTER_V4_POLICY);
    expect(serialized).not.toContain('v1');
    expect(serialized).not.toContain('attention_memory_v1');
  });

  it('enforces the D155 sealed seed partition (224M-224.999M) and disjointness from Astra (67M-69.99M)', () => {
    expect(D155_CHAMPIONSHIP_SEEDS).toHaveLength(12);
    expect(D155_CHAMPIONSHIP_SEEDS[0]).toBe(224_500_001);
    expect(D155_CHAMPIONSHIP_SEEDS[11]).toBe(224_500_012);
    for (const s of D155_CHAMPIONSHIP_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D155_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D155_SEED_MAX);
      expect(() => assertD155Seed(s)).not.toThrow();
    }
    expect(() => assertD155Seed(67_500_001)).toThrow(RangeError);
    expect(() => assertD155Seed(223_500_001)).toThrow(RangeError);
    expect(() => assertD155Seed(225_000_000)).toThrow(RangeError);
  });

  it('builds 432 ordered seat-swapped matches across 12 seeds x 3 arenas x 4 commanders', () => {
    const schedule = buildD155Schedule();
    expect(D155_COMMANDER_IDS).toEqual([
      'theater_meta_router_v4',
      'rules_baseline',
      'theater_meta_router_v3_plus',
      'attention_memory_v2',
    ]);
    expect(schedule).toHaveLength(432);
  });

  it('preserves V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D155_V3_PARITY_EXPECTED_DIGEST);
  });

  it('executes a live match cleanly with zero violations and exact router delegation', () => {
    const ridgeRes = runD155Match({
      arena: 'v4_true_symmetric_ridge',
      seed: 224_500_001,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
      maxTicks: 200,
    });
    expect(ridgeRes.conservationViolations).toBe(0);
    expect(ridgeRes.trueDeadViolations).toBe(0);
    expect(ridgeRes.fogLeakViolations).toBe(0);
    expect(ridgeRes.nanViolations).toBe(0);
    expect(ridgeRes.seat0RoutedCounts.attention_memory_v2).toBeGreaterThan(0);
    expect(ridgeRes.seat0RoutedCounts.rules_baseline ?? 0).toBe(0);
    expect(ridgeRes.seat0RoutedCounts.attention_memory_v3 ?? 0).toBe(0);

    const supplyRes = runD155Match({
      arena: 'v4_true_symmetric_supply',
      seed: 224_500_001,
      seat0: 'theater_meta_router_v4',
      seat1: 'attention_memory_v2',
      maxTicks: 200,
    });
    expect(supplyRes.conservationViolations).toBe(0);
    expect(supplyRes.trueDeadViolations).toBe(0);
    expect(supplyRes.fogLeakViolations).toBe(0);
    expect(supplyRes.nanViolations).toBe(0);
    expect(supplyRes.seat0RoutedCounts.rules_baseline).toBeGreaterThan(0);
    expect(supplyRes.seat0RoutedCounts.attention_memory_v2 ?? 0).toBe(0);
    expect(supplyRes.seat0RoutedCounts.attention_memory_v3 ?? 0).toBe(0);
  });

  it('aggregates a deterministic mini-championship report with dual-anchored BT Elo and promotion gate', () => {
    const report = runD155Championship({
      seeds: [224_500_001],
      arenas: ['v4_true_symmetric_crossing'],
      maxTicks: 200,
      bootstrapReplicates: 50,
    });
    expect(report.delivery).toBe('D155');
    expect(report.routerId).toBe('theater_meta_router_v4');
    expect(report.symmetricExecution).toBe(true);
    expect(report.symmetryFixesActive).toEqual({
      d143ChainFix: true,
      d149SupplyNeuralFix: true,
    });
    expect(report.matchCount).toBe(12);
    expect(report.standings).toHaveLength(4);
    expect(report.headToHead).toHaveLength(6);
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe('261fe2f9743dce02');
    const rulesRow = report.standings.find((s) => s.commander === 'rules_baseline');
    expect(rulesRow?.eloRulesAnchored).toBe(1500);
    expect(report.reportDigest).toMatch(/^[0-9a-f]{16}$/);
  });
});
