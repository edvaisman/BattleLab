import { describe, expect, it } from 'vitest';
import {
  D121_DOCTRINE_METADATA,
  D121_ENEMY_DOCTRINES,
  D121_INITIAL_BLUE_ROSTER,
  D121_PAIRED_SEEDS,
  D121_V1_EXPECTED_DIGEST,
  D121_V2_EXPECTED_DIGEST,
  D121_V3_NEMESIS_EXPECTED_DIGEST,
  assertD121Seed,
  computeEnemyPressureIndex,
  runD121Ashford8DayCampaign,
} from '../packages/simulation-core/src/v4/d121_nemesis_doctrine_showdown/index.js';

describe('BattleLab Delivery 121 — Cross-Doctrine 8-Day Ashford Valley Nemesis Showdown', () => {
  it('enforces seed partition [189M, 189.999999M] and rejects Astra range [67M, 69.99M]', () => {
    expect(assertD121Seed(189_000_001)).toBe('dev');
    expect(assertD121Seed(189_850_000)).toBe('sealed');
    expect(() => assertD121Seed(67_000_001)).toThrow(RangeError);
    expect(() => assertD121Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD121Seed(188_999_999)).toThrow(RangeError);
    expect(() => assertD121Seed(190_000_000)).toThrow(RangeError);
  });

  it('verifies frozen metadata and param counts for all 4 enemy doctrines', () => {
    expect(D121_ENEMY_DOCTRINES).toEqual([
      'rules_baseline',
      'attention_memory_trained',
      'attention_memory_v2',
      'attention_memory_v3',
    ]);
    expect(D121_DOCTRINE_METADATA.rules_baseline.paramCount).toBe(0);
    expect(D121_DOCTRINE_METADATA.attention_memory_trained.paramCount).toBe(495);
    expect(D121_DOCTRINE_METADATA.attention_memory_trained.bundleWeightDigest).toBe(D121_V1_EXPECTED_DIGEST);
    expect(D121_DOCTRINE_METADATA.attention_memory_v2.paramCount).toBe(495);
    expect(D121_DOCTRINE_METADATA.attention_memory_v2.bundleWeightDigest).toBe(D121_V2_EXPECTED_DIGEST);
    expect(D121_DOCTRINE_METADATA.attention_memory_v3.paramCount).toBe(495);
    expect(D121_DOCTRINE_METADATA.attention_memory_v3.bundleWeightDigest).toBe(D121_V3_NEMESIS_EXPECTED_DIGEST);
  });

  it('computes Enemy Pressure Index deterministically', () => {
    const p = computeEnemyPressureIndex(15, 180, 32, 320, 1_500);
    // 0.5*(1) + 0.3*(12) + 0.2*(10) = 0.5 + 3.6 + 2.0 = 6.1
    expect(p).toBe(6.1);
  });

  it('runs all 4 doctrines at 1,500 vs 1,500 with zero deadlocks and zero violations', () => {
    const seed = D121_PAIRED_SEEDS[0];
    for (const doctrine of D121_ENEMY_DOCTRINES) {
      const res = runD121Ashford8DayCampaign({
        seed,
        opponentMode: doctrine,
        friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      });
      expect(res.days.length).toBe(8);
      expect(res.initialBlueRoster).toBe(D121_INITIAL_BLUE_ROSTER);
      expect(res.totalBridgeDeadlockTicks).toBe(0);
      expect(res.totalSimConservationViolations).toBe(0);
      expect(res.totalTrueDeadViolations).toBe(0);
      expect(res.totalNonFiniteViolations).toBe(0);
      expect(res.totalOutOfBoundsViolations).toBe(0);
      expect(res.totalFogLeakViolations).toBe(0);
      expect(res.maxRosterDrift).toBe(0);
      expect(res.maxSupplyDrift).toBe(0);
      const finalVeterans = res.finalRoster.alive + res.finalRoster.evacuated;
      expect(finalVeterans).toBeGreaterThan(0);
      expect(finalVeterans).toBeLessThanOrEqual(D121_INITIAL_BLUE_ROSTER);
      expect(res.supplyDeliveryRatio).toBeGreaterThan(0);
    }
  });

  it('matches exact replay digest and structuredClone parity for attention_memory_v3', () => {
    const seed = 189_000_002;
    const run1 = runD121Ashford8DayCampaign({
      seed,
      opponentMode: 'attention_memory_v3',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });
    const run2 = runD121Ashford8DayCampaign({
      seed,
      opponentMode: 'attention_memory_v3',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });
    expect(run1.campaignDigest).toBe(run2.campaignDigest);
    expect(structuredClone(run1).campaignDigest).toBe(run1.campaignDigest);
  });
});
