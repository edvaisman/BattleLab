import { describe, expect, it } from 'vitest';
import {
  assertD158Seed,
  buildD158Schedule,
  D155_BASELINE_MATCH_COUNT,
  D155_BASELINE_REPORT_DIGEST,
  D155_SHARED_H2H,
  D158_COMMANDER_IDS,
  D158_CONFIRMATION_SEEDS,
  D158_ROUTER_V4_V3_DIGEST,
  D158_ROUTER_V4_V3_POLICY,
  D158_SEED_MAX,
  D158_SEED_MIN,
  D158_V3_PARITY_EXPECTED_DIGEST,
  routeTheaterV4V3,
  runD158Confirmation,
  runD158Match,
} from '../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/index.js';
import { D155_ROUTER_V4_DIGEST } from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';

describe('BattleLab D158 24-seed pooled theater_meta_router_v4 confirmation', () => {
  it('routes theater_meta_router_v4_v3 cleanly with zero v1 and deterministic digest', () => {
    expect(D158_ROUTER_V4_V3_POLICY.routerId).toBe('theater_meta_router_v4_v3');
    expect(D158_ROUTER_V4_V3_POLICY.version).toBe('4.3.0');
    expect(D158_ROUTER_V4_V3_POLICY.fallbackCommander).toBe('rules_baseline');
    expect(D158_ROUTER_V4_V3_DIGEST).toMatch(/^[0-9a-f]{16}$/);
    expect(D155_ROUTER_V4_DIGEST).toBe('d62f8badd72b860a');

    // D97 theater keys
    expect(routeTheaterV4V3('v3_mixed_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4V3('v3_contested_ridge').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV4V3('v4_supply_lines').selectedCommander).toBe('rules_baseline');

    // D84 theater keys
    expect(routeTheaterV4V3('river_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4V3('contested_ridge').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV4V3('supply_lines').selectedCommander).toBe('rules_baseline');

    // True-symmetric arena keys
    expect(routeTheaterV4V3('v4_true_symmetric_crossing').selectedCommander).toBe(
      'rules_baseline',
    );
    expect(routeTheaterV4V3('v4_true_symmetric_ridge').selectedCommander).toBe(
      'attention_memory_v3',
    );
    expect(routeTheaterV4V3('v4_true_symmetric_supply').selectedCommander).toBe('rules_baseline');

    // Unknown theater fallback
    const fb = routeTheaterV4V3('unknown_theater');
    expect(fb.usedFallback).toBe(true);
    expect(fb.selectedCommander).toBe('rules_baseline');
    expect(fb.routerDigest).toBe(D158_ROUTER_V4_V3_DIGEST);

    // Zero v1 anywhere in policy
    const serialized = JSON.stringify(D158_ROUTER_V4_V3_POLICY);
    expect(serialized).not.toContain('v1');
    expect(serialized).not.toContain('attention_memory_v1');
  });

  it('enforces the D158 sealed seed partition (227M-227.999M) and disjointness from Astra (67M-69.99M) and D155 (224M)', () => {
    expect(D158_CONFIRMATION_SEEDS).toHaveLength(12);
    expect(D158_CONFIRMATION_SEEDS[0]).toBe(227_500_001);
    expect(D158_CONFIRMATION_SEEDS[11]).toBe(227_500_012);
    for (const s of D158_CONFIRMATION_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D158_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D158_SEED_MAX);
      expect(() => assertD158Seed(s)).not.toThrow();
    }
    expect(() => assertD158Seed(67_500_001)).toThrow(RangeError);
    expect(() => assertD158Seed(224_500_001)).toThrow(RangeError);
    expect(() => assertD158Seed(228_000_000)).toThrow(RangeError);
  });

  it('embeds exact verified D155 baseline counts and builds 432 ordered seat-swapped matches', () => {
    expect(D155_BASELINE_MATCH_COUNT).toBe(432);
    expect(D155_BASELINE_REPORT_DIGEST).toBe('1f318faac335bfce');
    expect(D155_SHARED_H2H.every((h) => h.games === 72)).toBe(true);
    const schedule = buildD158Schedule();
    expect(D158_COMMANDER_IDS).toEqual([
      'theater_meta_router_v4',
      'theater_meta_router_v4_v3',
      'attention_memory_v2',
      'rules_baseline',
    ]);
    expect(schedule).toHaveLength(432);
  });

  it('preserves V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D158_V3_PARITY_EXPECTED_DIGEST);
  });

  it('executes live matches with zero violations and exact router_v4_v3 delegation', () => {
    const ridgeRes = runD158Match({
      arena: 'v4_true_symmetric_ridge',
      seed: 227_500_001,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'rules_baseline',
      maxTicks: 200,
    });
    expect(ridgeRes.conservationViolations).toBe(0);
    expect(ridgeRes.trueDeadViolations).toBe(0);
    expect(ridgeRes.fogLeakViolations).toBe(0);
    expect(ridgeRes.nanViolations).toBe(0);
    expect(ridgeRes.seat0RoutedCounts.attention_memory_v3).toBeGreaterThan(0);
    expect(ridgeRes.seat0RoutedCounts.attention_memory_v2 ?? 0).toBe(0);
    expect(ridgeRes.seat0RoutedCounts.rules_baseline ?? 0).toBe(0);

    const supplyRes = runD158Match({
      arena: 'v4_true_symmetric_supply',
      seed: 227_500_001,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'attention_memory_v2',
      maxTicks: 200,
    });
    expect(supplyRes.conservationViolations).toBe(0);
    expect(supplyRes.trueDeadViolations).toBe(0);
    expect(supplyRes.fogLeakViolations).toBe(0);
    expect(supplyRes.nanViolations).toBe(0);
    expect(supplyRes.seat0RoutedCounts.rules_baseline).toBeGreaterThan(0);
    expect(supplyRes.seat0RoutedCounts.attention_memory_v3 ?? 0).toBe(0);
    expect(supplyRes.seat0RoutedCounts.attention_memory_v2 ?? 0).toBe(0);
  });

  it('aggregates deterministic fresh + pooled confirmation reports', () => {
    const report = runD158Confirmation({
      seeds: [227_500_001],
      arenas: ['v4_true_symmetric_crossing'],
      maxTicks: 200,
      bootstrapReplicates: 50,
    });
    expect(report.delivery).toBe('D158');
    expect(report.fresh12Seed.matchCount).toBe(12);
    expect(report.fresh12Seed.standings).toHaveLength(4);
    expect(report.fresh12Seed.headToHead).toHaveLength(6);
    expect(report.fresh12Seed.v3Parity.pass).toBe(true);
    expect(report.fresh12Seed.v3Parity.digest).toBe('261fe2f9743dce02');

    expect(report.pooled24Seed.standings).toHaveLength(3);
    expect(report.pooled24Seed.headToHead).toHaveLength(3);
    expect(report.pooled24Seed.d155PerSeedMatchesIncluded).toBe(false);
    expect(report.pooled24Seed.totalLiveMatchesAcrossBothDeliveries).toBe(444);
    expect(report.pooled24Seed.sharedPairMatchCount).toBe(222);
    const rulesRow = report.pooled24Seed.standings.find((s) => s.commander === 'rules_baseline');
    expect(rulesRow?.eloRulesAnchored).toBe(1500);
    expect(report.reportDigest).toMatch(/^[0-9a-f]{16}$/);
  });
});
