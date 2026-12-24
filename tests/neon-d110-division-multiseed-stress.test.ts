import { describe, expect, it } from 'vitest';
import {
  D110_INITIAL_BLUE_ROSTER,
  D110_PAIRED_SEEDS,
  D110_TOTAL_DIVISION_SOLDIERS,
  assertD110Seed,
  runD110StressMatrix,
  verifyD110StructuredCloneParity,
} from '../packages/simulation-core/src/v4/d110_division_multiseed_stress/index.js';

describe('D110 Multi-Seed Division-Scale (10k) 4-Day Combined-Ops Stress Matrix', () => {
  it('enforces seed partition [178M, 178.999999M] and rejects Astra range [67M, 69.99M]', () => {
    expect(assertD110Seed(178_000_001)).toBe('dev');
    expect(assertD110Seed(178_000_002)).toBe('dev');
    expect(assertD110Seed(178_000_003)).toBe('dev');
    expect(assertD110Seed(178_850_000)).toBe('sealed');
    expect(() => assertD110Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD110Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD110Seed(173_000_101)).toThrow(RangeError);
    expect(() => assertD110Seed(177_999_999)).toThrow(RangeError);
    expect(() => assertD110Seed(179_000_000)).toThrow(RangeError);
  });

  it('runs all 3 paired seeds (6 campaigns, 24 campaign days, 10k soldiers) with zero violations and positive lift', () => {
    const report = runD110StressMatrix(D110_PAIRED_SEEDS, 'neural_nemesis');

    expect(report.scale.pairedSeeds).toBe(3);
    expect(report.scale.totalCampaigns).toBe(6);
    expect(report.scale.totalSimulatedCampaignDays).toBe(24);
    expect(report.scale.initialBlueRoster).toBe(D110_INITIAL_BLUE_ROSTER);
    expect(report.scale.totalDivisionSoldiers).toBe(D110_TOTAL_DIVISION_SOLDIERS);
    expect(report.pairedComparisons).toHaveLength(3);

    // Zero violations across the entire 6-campaign matrix
    expect(report.totalViolations.simConservation).toBe(0);
    expect(report.totalViolations.trueDead).toBe(0);
    expect(report.totalViolations.nonFinite).toBe(0);
    expect(report.totalViolations.outOfBounds).toBe(0);
    expect(report.totalViolations.fogLeak).toBe(0);
    expect(report.totalViolations.maxRosterDrift).toBe(0);
    expect(report.totalViolations.maxSupplyDrift).toBe(0);

    // Every seed pair shows active combined-ops benefit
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

    // Aggregate checks
    expect(report.baselineAggregate.peakTotalSoldiersOnField).toBe(10_000);
    expect(report.combinedOpsAggregate.peakTotalSoldiersOnField).toBe(10_000);
    expect(report.combinedOpsAggregate.totalBridgeDeadlockTicks).toBe(0);
    expect(report.combinedOpsAggregate.bridgeRepairCompletionRate).toBe(1);
    expect(report.deltaAggregate.totalBridgeDeadlocksEliminated).toBeGreaterThan(0);
    expect(report.structuredCloneParity.bitExactMatch).toBe(true);
    expect(report.peakRssMb).toBeGreaterThan(0);
  }, 180_000);

  it('maintains bit-exact structuredClone worker parity on seed 178000001', () => {
    const parity = verifyD110StructuredCloneParity(
      178_000_001,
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
