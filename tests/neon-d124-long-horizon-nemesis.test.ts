import { describe, expect, it } from 'vitest';
import {
  D124_DAYS_PER_CAMPAIGN,
  D124_DOCTRINE_METADATA,
  D124_ENEMY_DOCTRINES,
  D124_INITIAL_BLUE_ROSTER,
  D124_PAIRED_SEEDS,
  D124_SEED_MAX,
  D124_SEED_MIN,
  D124_TICKS_PER_DAY,
  D124_V1_EXPECTED_DIGEST,
  D124_V1_EXPECTED_PARAMS,
  D124_V2_EXPECTED_DIGEST,
  D124_V2_EXPECTED_PARAMS,
  D124_V3_NEMESIS_EXPECTED_DIGEST,
  D124_V3_NEMESIS_EXPECTED_PARAMS,
  assertD124Seed,
  buildD124ShowdownReport,
  computeEnemyPressureIndex,
  runD124LongHorizonCampaign,
  toD124SeedRecord,
} from '../packages/simulation-core/src/v4/d124_long_horizon_nemesis/index.js';

describe('BattleLab D124 Long-Horizon (800-Tick/Day) Ashford Valley Nemesis Showdown', () => {
  it('enforces seed partition 192M-192.99M and rejects forbidden Astra range 67M-69.99M', () => {
    expect(assertD124Seed(D124_SEED_MIN)).toBe('dev');
    expect(assertD124Seed(D124_PAIRED_SEEDS[0])).toBe('dev');
    expect(assertD124Seed(D124_SEED_MAX)).toBe('sealed');
    expect(() => assertD124Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD124Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertD124Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD124Seed(189_000_001)).toThrow(RangeError);
  });

  it('verifies all 4 doctrine metadata bundles (0p rules + 495p v1/v2/v3)', () => {
    expect(D124_DOCTRINE_METADATA.rules_baseline.paramCount).toBe(0);
    expect(D124_DOCTRINE_METADATA.attention_memory_trained.paramCount).toBe(D124_V1_EXPECTED_PARAMS);
    expect(D124_DOCTRINE_METADATA.attention_memory_trained.bundleWeightDigest).toBe(D124_V1_EXPECTED_DIGEST);
    expect(D124_DOCTRINE_METADATA.attention_memory_v2.paramCount).toBe(D124_V2_EXPECTED_PARAMS);
    expect(D124_DOCTRINE_METADATA.attention_memory_v2.bundleWeightDigest).toBe(D124_V2_EXPECTED_DIGEST);
    expect(D124_DOCTRINE_METADATA.attention_memory_v3.paramCount).toBe(D124_V3_NEMESIS_EXPECTED_PARAMS);
    expect(D124_DOCTRINE_METADATA.attention_memory_v3.bundleWeightDigest).toBe(D124_V3_NEMESIS_EXPECTED_DIGEST);
  });

  it('runs a full 4-day x 800-tick campaign with zero violations and clean non-overlapping death accounting', () => {
    const res = runD124LongHorizonCampaign({
      seed: 192_000_001,
      opponentMode: 'attention_memory_v3',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });

    expect(res.days.length).toBe(D124_DAYS_PER_CAMPAIGN);
    expect(res.totalTicks).toBe(D124_DAYS_PER_CAMPAIGN * D124_TICKS_PER_DAY);
    expect(res.peakEngagedCount).toBeGreaterThan(0);

    // Exact non-overlapping roster conservation
    const r = res.finalRoster;
    expect(r.initialRoster).toBe(D124_INITIAL_BLUE_ROSTER);
    expect(r.totalPermanentLosses).toBe(r.permanentKia + r.bleedoutDeaths + r.nonEvacuatedWounded);
    expect(r.trueBlueVeteranSurvivors).toBe(r.alive + r.evacuated);
    expect(r.trueBlueVeteranSurvivors + r.totalPermanentLosses).toBe(r.initialRoster);
    expect(res.maxRosterDrift).toBe(0);
    expect(res.maxSupplyDrift).toBe(0);

    // Zero safety/conservation/fog violations and zero bridge deadlocks
    expect(res.totalSimConservationViolations).toBe(0);
    expect(res.totalTrueDeadViolations).toBe(0);
    expect(res.totalNonFiniteViolations).toBe(0);
    expect(res.totalOutOfBoundsViolations).toBe(0);
    expect(res.totalFogLeakViolations).toBe(0);
    expect(res.totalBridgeDeadlockTicks).toBe(0);
    expect(res.bridgeRepairCompleted).toBe(true);
  }, 120_000);

  it('produces deterministic identical digests on repeat runs of the same seed and doctrine', () => {
    const a = runD124LongHorizonCampaign({
      seed: 192_000_002,
      opponentMode: 'rules_baseline',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });
    const b = runD124LongHorizonCampaign({
      seed: 192_000_002,
      opponentMode: 'rules_baseline',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });
    expect(a.campaignDigest).toBe(b.campaignDigest);
    expect(a.finalRoster).toEqual(b.finalRoster);
  }, 120_000);

  it('computes enemy pressure index and showdown ranking deterministically', () => {
    const recA = toD124SeedRecord(
      runD124LongHorizonCampaign({
        seed: 192_000_001,
        opponentMode: 'rules_baseline',
        friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      }),
    );
    const recB = toD124SeedRecord(
      runD124LongHorizonCampaign({
        seed: 192_000_001,
        opponentMode: 'attention_memory_v3',
        friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      }),
    );

    const expectedA = computeEnemyPressureIndex(
      recA.totalPermanentLosses,
      recA.rescuesRequired,
      recA.refusalsTriggered,
      recA.totalBlueDecisions,
      D124_INITIAL_BLUE_ROSTER,
    );
    expect(recA.enemyPressureIndex).toBe(expectedA);
    expect(recA.campaignDigest).not.toBe(recB.campaignDigest);

    const report = buildD124ShowdownReport(
      [recA, recB],
      [192_000_001],
      ['rules_baseline', 'attention_memory_v3'],
      100,
    );
    expect(report.rankings.length).toBe(2);
    expect(report.rankings[0].rank).toBe(1);
    expect(report.rankings[1].rank).toBe(2);
    expect(D124_ENEMY_DOCTRINES.length).toBe(4);
  }, 120_000);
});
