import { describe, expect, it } from 'vitest';
import {
  D117_BOOTSTRAP_RESAMPLES,
  D117_DAYS_PER_CAMPAIGN,
  D117_NEMESIS_METADATA,
  D117_PAIRED_SEEDS,
  D117_V3_NEMESIS_EXPECTED_DIGEST,
  D117_V3_NEMESIS_EXPECTED_PARAMS,
  assertD117Seed,
  generateD117SeedSchedule,
  runD117Ashford8DayCampaign,
  summarizeWithBootstrap,
  verifyD117StructuredCloneParity,
} from '../packages/simulation-core/src/v4/d117_ashford_v3_nemesis/index.js';

describe('BattleLab Delivery 117 — 8-Day Ashford Valley Combined-Ops vs attention_memory_v3 Nemesis', () => {
  it('enforces D117 seed partition [185M, 185.99M] and rejects Astra range [67M, 69.99M]', () => {
    expect(assertD117Seed(185_000_001)).toBe('dev');
    expect(assertD117Seed(185_850_000)).toBe('sealed');
    expect(assertD117Seed(185_999_999)).toBe('sealed');
    expect(() => assertD117Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD117Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertD117Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD117Seed(180_000_001)).toThrow(RangeError);
    expect(() => assertD117Seed(186_000_000)).toThrow(RangeError);
  });

  it('loads frozen attention_memory_v3 nemesis with exact 495 params and digest 92ebc3f5edb62f6b', () => {
    expect(D117_NEMESIS_METADATA.modelId).toBe('attention_memory_v3');
    expect(D117_NEMESIS_METADATA.paramCount).toBe(D117_V3_NEMESIS_EXPECTED_PARAMS);
    expect(D117_NEMESIS_METADATA.bundleParamCount).toBe(D117_V3_NEMESIS_EXPECTED_PARAMS);
    expect(D117_NEMESIS_METADATA.bundleWeightDigest).toBe(D117_V3_NEMESIS_EXPECTED_DIGEST);
  });

  it('generates deterministic, seed-distinct 8-day Ashford Valley schedules', () => {
    const s1a = generateD117SeedSchedule(D117_PAIRED_SEEDS[0]);
    const s1b = generateD117SeedSchedule(D117_PAIRED_SEEDS[0]);
    const s2 = generateD117SeedSchedule(D117_PAIRED_SEEDS[1]);
    expect(s1a.days).toHaveLength(D117_DAYS_PER_CAMPAIGN);
    expect(s1a.scheduleDigest).toBe(s1b.scheduleDigest);
    expect(s1a.scheduleDigest).not.toBe(s2.scheduleDigest);
  });

  it('computes deterministic 1,000-resample bootstrap 95% confidence intervals', () => {
    const a = summarizeWithBootstrap([4.2, 5.1, 4.8, 5.5], 2, 185_000_999, D117_BOOTSTRAP_RESAMPLES);
    const b = summarizeWithBootstrap([4.2, 5.1, 4.8, 5.5], 2, 185_000_999, D117_BOOTSTRAP_RESAMPLES);
    expect(a).toEqual(b);
    expect(a.bootstrapResamples).toBe(1000);
    expect(a.ci95Low).toBeLessThanOrEqual(a.mean);
    expect(a.ci95High).toBeGreaterThanOrEqual(a.mean);
  });

  it('verifies Combined-Ops improves survival, rescues, refusals, bridge deadlocks, and supply over Baseline with zero violations', () => {
    const seed = D117_PAIRED_SEEDS[0];
    const baseline = runD117Ashford8DayCampaign({
      seed,
      opponentMode: 'attention_memory_v3',
      friendlyOpsMode: 'rules_gate_no_rescue',
      initialBlueRoster: 600,
    });
    const combined = runD117Ashford8DayCampaign({
      seed,
      opponentMode: 'attention_memory_v3',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      initialBlueRoster: 600,
    });

    expect(baseline.days).toHaveLength(D117_DAYS_PER_CAMPAIGN);
    expect(combined.days).toHaveLength(D117_DAYS_PER_CAMPAIGN);
    expect(combined.nemesisParamCount).toBe(D117_V3_NEMESIS_EXPECTED_PARAMS);
    expect(combined.nemesisWeightDigest).toBe(D117_V3_NEMESIS_EXPECTED_DIGEST);

    expect(combined.veteranSurvivalPct).toBeGreaterThan(baseline.veteranSurvivalPct);
    expect(combined.totalRescues).toBeGreaterThan(0);
    expect(baseline.totalRescues).toBe(0);
    expect(combined.totalRefusals).toBeGreaterThan(0);
    expect(combined.totalBridgeDeadlockTicks).toBe(0);
    expect(baseline.totalBridgeDeadlockTicks).toBeGreaterThan(0);
    expect(combined.bridgeRepairCompleted).toBe(true);
    expect(combined.supplyDeliveryRatio).toBeGreaterThan(baseline.supplyDeliveryRatio);

    for (const run of [baseline, combined]) {
      expect(run.totalSimConservationViolations).toBe(0);
      expect(run.totalTrueDeadViolations).toBe(0);
      expect(run.totalNonFiniteViolations).toBe(0);
      expect(run.totalOutOfBoundsViolations).toBe(0);
      expect(run.totalFogLeakViolations).toBe(0);
      expect(run.maxRosterDrift).toBe(0);
      expect(run.maxSupplyDrift).toBe(0);
    }
  });

  it('maintains bit-exact structuredClone worker handoff parity', () => {
    const parity = verifyD117StructuredCloneParity(
      D117_PAIRED_SEEDS[0],
      'attention_memory_v3',
      'mlp_v4_plus_rescue_logistics',
    );
    expect(parity.bitExactMatch).toBe(true);
    expect(parity.rosterMatch).toBe(true);
    expect(parity.bridgeMatch).toBe(true);
    expect(parity.supplyMatch).toBe(true);
    expect(parity.refusalsMatch).toBe(true);
    expect(parity.rescuesMatch).toBe(true);
  });
});
