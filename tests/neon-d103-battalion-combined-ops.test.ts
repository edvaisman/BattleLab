import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../packages/simulation-core/src/types.js';
import {
  D103_DEV_SEEDS,
  D103_INITIAL_BLUE_ROSTER,
  D103_SEALED_SEEDS,
  D103_TOTAL_BATTALION_SOLDIERS,
  assertD103Seed,
  runD103BattalionCampaign,
  runD103BenchmarkMatrix,
  verifyD103StructuredCloneParity,
} from '../packages/simulation-core/src/v4/d103_battalion_combined_ops/index.js';

describe('BattleLab Delivery 103 — Battalion-Scale (3,000-Soldier) 4-Day Combined-Ops Live Campaign', () => {
  it('enforces seed partition (171M–171.99M) and strictly rejects Astra seeds (67M–69.99M)', () => {
    expect(assertD103Seed(171_000_101)).toBe('dev');
    expect(assertD103Seed(171_849_999)).toBe('dev');
    expect(assertD103Seed(171_850_000)).toBe('sealed');
    expect(assertD103Seed(171_999_999)).toBe('sealed');

    expect(() => assertD103Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD103Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertD103Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD103Seed(170_999_999)).toThrow(RangeError);
    expect(() => assertD103Seed(172_000_000)).toThrow(RangeError);
  });

  it('runs 3,000-soldier dev & sealed matrix against neural_nemesis with zero violations', () => {
    const report = runD103BenchmarkMatrix(D103_DEV_SEEDS.slice(0, 2), D103_SEALED_SEEDS.slice(0, 2));
    expect(report.scale.totalBattalionSoldiers).toBe(3_000);
    expect(report.matrixSummary).toHaveLength(4);
    expect(report.runs).toHaveLength(8);

    for (const run of report.runs) {
      expect(run.days).toHaveLength(4);
      expect(run.initialBlueRoster).toBe(D103_INITIAL_BLUE_ROSTER);
      expect(run.peakTotalSoldiersOnField).toBe(D103_TOTAL_BATTALION_SOLDIERS);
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
  }, 120_000);

  it('maintains bit-exact Web Worker structuredClone campaign parity', () => {
    const parity = verifyD103StructuredCloneParity(
      D103_DEV_SEEDS[0],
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

    const replay = runD103BattalionCampaign({
      seed: D103_DEV_SEEDS[0],
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      useStructuredCloneHandoff: true,
    });
    expect(replay.campaignDigest).toBe(parity.directCampaignDigest);
  }, 60_000);

  it('preserves V3 contestedRidge(133000010) tick 200 bit-exact digest', () => {
    const sim = new BattleSimulation(contestedRidge(133_000_010));
    for (let t = 0; t < 200; t++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  }, 30_000);
});
