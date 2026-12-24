import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../packages/simulation-core/src/types.js';
import {
  D105_DEV_SEEDS,
  D105_INITIAL_BLUE_ROSTER,
  D105_SEALED_SEEDS,
  D105_TOTAL_DIVISION_SOLDIERS,
  assertD105Seed,
  runD105BenchmarkMatrix,
  runD105Division10kCampaign,
  verifyD105StructuredCloneParity,
} from '../packages/simulation-core/src/v4/d105_division_10k_combined_ops/index.js';

describe('BattleLab Delivery 105 — Division-Scale (10,000-Soldier) 4-Day Combined-Ops Live Campaign', () => {
  it('enforces seed partition (173M–173.99M) and strictly rejects Astra seeds (67M–69.99M)', () => {
    expect(assertD105Seed(173_000_101)).toBe('dev');
    expect(assertD105Seed(173_849_999)).toBe('dev');
    expect(assertD105Seed(173_850_000)).toBe('sealed');
    expect(assertD105Seed(173_999_999)).toBe('sealed');

    expect(() => assertD105Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD105Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertD105Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD105Seed(172_999_999)).toThrow(RangeError);
    expect(() => assertD105Seed(174_000_000)).toThrow(RangeError);
  });

  it('runs 10,000-soldier dev & sealed matrix against neural_nemesis with zero violations', () => {
    const report = runD105BenchmarkMatrix(D105_DEV_SEEDS.slice(0, 1), D105_SEALED_SEEDS.slice(0, 1));
    expect(report.scale.totalDivisionSoldiers).toBe(10_000);
    expect(report.matrixSummary).toHaveLength(4);
    expect(report.runs).toHaveLength(4);

    for (const run of report.runs) {
      expect(run.days).toHaveLength(4);
      expect(run.initialBlueRoster).toBe(D105_INITIAL_BLUE_ROSTER);
      expect(run.peakTotalSoldiersOnField).toBe(D105_TOTAL_DIVISION_SOLDIERS);
      expect(run.maxRosterDrift).toBe(0);
      expect(run.maxSupplyDrift).toBe(0);
      expect(run.totalSimConservationViolations).toBe(0);
      expect(run.totalTrueDeadViolations).toBe(0);
      expect(run.totalNonFiniteViolations).toBe(0);
      expect(run.totalOutOfBoundsViolations).toBe(0);
      expect(run.totalFogLeakViolations).toBe(0);

      const sumRoster =
        run.finalRoster.alive +
        run.finalRoster.killed +
        run.finalRoster.wounded +
        run.finalRoster.evacuated;
      expect(sumRoster).toBe(run.finalRoster.initialRoster);

      if (run.friendlyOpsMode === 'mlp_v4_plus_rescue_logistics') {
        expect(run.totalBridgeDeadlockTicks).toBe(0);
        expect(run.bridgeRepairCompleted).toBe(true);
        expect(run.totalRescues).toBeGreaterThan(0);
        expect(run.totalRefusals).toBeGreaterThan(0);
      }
    }

    expect(report.survivalLift.devVsNeuralNemesisPp).toBeGreaterThan(0);
    expect(report.survivalLift.sealedVsNeuralNemesisPp).toBeGreaterThan(0);
    expect(report.structuredCloneParity.bitExactMatch).toBe(true);
    expect(report.peakRssBytes).toBeLessThan(2 * 1024 * 1024 * 1024);
  }, 180_000);

  it('maintains bit-exact Web Worker structuredClone campaign parity', () => {
    const parity = verifyD105StructuredCloneParity(
      D105_DEV_SEEDS[0],
      'neural_nemesis',
      'mlp_v4_plus_rescue_logistics',
    );
    expect(parity.bitExactMatch).toBe(true);
    expect(parity.directCampaignDigest).toBe(parity.clonedCampaignDigest);
    expect(parity.rosterMatch).toBe(true);
    expect(parity.bridgeMatch).toBe(true);
    expect(parity.supplyMatch).toBe(true);
    expect(parity.refusalsMatch).toBe(true);
    expect(parity.rescuesMatch).toBe(true);

    const replay = runD105Division10kCampaign({
      seed: D105_DEV_SEEDS[0],
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      useStructuredCloneHandoff: true,
    });
    expect(replay.campaignDigest).toBe(parity.directCampaignDigest);
  }, 120_000);

  it('preserves V3 contestedRidge(133000010) tick 200 bit-exact digest', () => {
    const sim = new BattleSimulation(contestedRidge(133_000_010));
    for (let t = 0; t < 200; t++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  }, 30_000);
});
