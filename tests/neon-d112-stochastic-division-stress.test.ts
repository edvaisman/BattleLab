import { describe, expect, it } from 'vitest';
import {
  D112_BOOTSTRAP_RESAMPLES,
  D112_INITIAL_BLUE_ROSTER,
  D112_PAIRED_SEEDS,
  D112_TOTAL_DIVISION_SOLDIERS,
  assertD112Seed,
  generateD112SeedSchedule,
  runD112StochasticMatrix,
  verifyD112StructuredCloneParity,
} from '../packages/simulation-core/src/v4/d112_stochastic_division_stress/index.js';

describe('D112 Stochastic-Schedule 10k Multi-Seed Combined-Ops Matrix', () => {
  it('enforces seed partition [180M, 180.999999M] and rejects Astra range [67M, 69.99M]', () => {
    for (const s of D112_PAIRED_SEEDS) {
      expect(assertD112Seed(s)).toBe('dev');
    }
    expect(assertD112Seed(180_850_000)).toBe('sealed');
    expect(() => assertD112Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD112Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD112Seed(178_000_001)).toThrow(RangeError);
    expect(() => assertD112Seed(179_999_999)).toThrow(RangeError);
    expect(() => assertD112Seed(181_000_000)).toThrow(RangeError);
  });

  it('generates distinct deterministic PRNG schedules across all 5 seeds', () => {
    const schedules = D112_PAIRED_SEEDS.map((s) => generateD112SeedSchedule(s));
    const digests = new Set(schedules.map((sc) => sc.scheduleDigest));
    expect(digests.size).toBe(5);

    // 100% deterministic per seed
    for (const sc of schedules) {
      expect(generateD112SeedSchedule(sc.seed)).toEqual(sc);
    }

    // Genuine variability across ambush downs, demolition ticks, repair targets, and convoy intervals
    expect(new Set(schedules.map((sc) => sc.demolitionDay1Tick)).size).toBeGreaterThan(1);
    expect(new Set(schedules.map((sc) => sc.bridgeRepairTarget)).size).toBeGreaterThan(1);
    expect(
      new Set(schedules.map((sc) => sc.days.reduce((a, d) => a + d.ambushDownTarget, 0))).size,
    ).toBeGreaterThan(1);
  });

  it('runs all 5 paired seeds (10 campaigns, 40 days, 10k soldiers) with variability, bootstrap CIs, and 0 violations', () => {
    const report = runD112StochasticMatrix(D112_PAIRED_SEEDS, 'neural_nemesis');

    expect(report.scale.pairedSeeds).toBe(5);
    expect(report.scale.totalCampaigns).toBe(10);
    expect(report.scale.totalSimulatedCampaignDays).toBe(40);
    expect(report.scale.initialBlueRoster).toBe(D112_INITIAL_BLUE_ROSTER);
    expect(report.scale.totalDivisionSoldiers).toBe(D112_TOTAL_DIVISION_SOLDIERS);
    expect(report.bootstrapResamples).toBe(D112_BOOTSTRAP_RESAMPLES);
    expect(report.pairedComparisons).toHaveLength(5);

    // Zero violations across all 10 campaigns
    expect(report.totalViolations.simConservation).toBe(0);
    expect(report.totalViolations.trueDead).toBe(0);
    expect(report.totalViolations.nonFinite).toBe(0);
    expect(report.totalViolations.outOfBounds).toBe(0);
    expect(report.totalViolations.fogLeak).toBe(0);
    expect(report.totalViolations.maxRosterDrift).toBe(0);
    expect(report.totalViolations.maxSupplyDrift).toBe(0);

    // Every seed pair shows positive combined-ops lift
    for (const pair of report.pairedComparisons) {
      expect(pair.combinedOpsVeteranSurvivalPct).toBeGreaterThan(pair.baselineVeteranSurvivalPct);
      expect(pair.veteranSurvivalDeltaPp).toBeGreaterThan(0);
      expect(pair.combinedOpsDownedRescued).toBeGreaterThan(0);
      expect(pair.combinedOpsRefusalsTriggered).toBeGreaterThan(0);
      expect(pair.bridgeDeadlocksEliminated).toBeGreaterThan(0);
      expect(pair.combinedOpsBridgeDeadlocks).toBe(0);
      expect(pair.baselineViolationsTotal).toBe(0);
      expect(pair.combinedOpsViolationsTotal).toBe(0);
      expect(pair.combinedOpsP95TickMs).toBeGreaterThanOrEqual(pair.combinedOpsMeanTickMs);
    }

    // Genuine seed-driven variance in gameplay counters (std dev > 0)
    expect(report.combinedOpsAggregate.downedSoldiersRescued.stdDev).toBeGreaterThan(0);
    expect(report.deltaAggregate.bridgeDeadlocksEliminated.stdDev).toBeGreaterThan(0);
    expect(report.combinedOpsAggregate.supplyDeliveryRatio.stdDev).toBeGreaterThan(0);
    expect(report.deltaAggregate.veteranSurvivalPp.stdDev).toBeGreaterThan(0);

    // Valid 1,000-resample bootstrap 95% CIs
    const survDelta = report.deltaAggregate.veteranSurvivalPp;
    expect(survDelta.bootstrapResamples).toBe(1000);
    expect(survDelta.ci95Low).toBeLessThanOrEqual(survDelta.mean);
    expect(survDelta.ci95High).toBeGreaterThanOrEqual(survDelta.mean);

    expect(report.baselineAggregate.peakTotalSoldiersOnField).toBe(10_000);
    expect(report.combinedOpsAggregate.peakTotalSoldiersOnField).toBe(10_000);
    expect(report.combinedOpsAggregate.totalBridgeDeadlockTicks).toBe(0);
    expect(report.combinedOpsAggregate.bridgeRepairCompletionRate).toBe(1);
    expect(report.structuredCloneParity.bitExactMatch).toBe(true);
    expect(report.peakRssMb).toBeGreaterThan(0);
  }, 240_000);

  it('maintains bit-exact structuredClone worker parity on seed 180000001', () => {
    const parity = verifyD112StructuredCloneParity(
      180_000_001,
      'neural_nemesis',
      'mlp_v4_plus_rescue_logistics',
    );
    expect(parity.bitExactMatch).toBe(true);
    expect(parity.rosterMatch).toBe(true);
    expect(parity.bridgeMatch).toBe(true);
    expect(parity.supplyMatch).toBe(true);
    expect(parity.refusalsMatch).toBe(true);
    expect(parity.rescuesMatch).toBe(true);
    expect(parity.directCampaignDigest).toBe(parity.clonedCampaignDigest);
  }, 60_000);
});
