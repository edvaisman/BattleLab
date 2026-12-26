import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { FIXED_DT } from '../packages/simulation-core/src/types.js';
import {
  D99_DEV_SEEDS,
  D99_SEALED_SEEDS,
  assertD99Seed,
  runD99BenchmarkMatrix,
  runD99CombinedOpsCampaign,
} from '../packages/simulation-core/src/v4/d99_combined_ops_live_campaign/index.js';

describe('BattleLab Delivery 99 — Combined-Ops Live Multi-Day Campaign', () => {
  it('enforces seed partition and strictly rejects Astra seeds (67M–69.99M)', () => {
    expect(assertD99Seed(167_000_101)).toBe('dev');
    expect(assertD99Seed(167_849_999)).toBe('dev');
    expect(assertD99Seed(167_850_000)).toBe('sealed');
    expect(assertD99Seed(167_999_999)).toBe('sealed');

    expect(() => assertD99Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD99Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertD99Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD99Seed(166_999_999)).toThrow(RangeError);
    expect(() => assertD99Seed(168_000_000)).toThrow(RangeError);
  });

  it('runs the full 2x2 matrix on dev and sealed seeds with zero violations', () => {
    const report = runD99BenchmarkMatrix(D99_DEV_SEEDS.slice(0, 3), D99_SEALED_SEEDS.slice(0, 3));
    expect(report.matrixSummary).toHaveLength(8);
    expect(report.runs).toHaveLength(24);

    for (const run of report.runs) {
      expect(run.days).toHaveLength(4);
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

    // Verify measurable veteran survival lift from full combined-ops across every slice
    expect(report.survivalLift.devVsRulesBaselinePp).toBeGreaterThan(0);
    expect(report.survivalLift.devVsNeuralNemesisPp).toBeGreaterThan(0);
    expect(report.survivalLift.sealedVsRulesBaselinePp).toBeGreaterThan(0);
    expect(report.survivalLift.sealedVsNeuralNemesisPp).toBeGreaterThan(0);
  }, 60_000);

  it('maintains bit-exact campaign replay determinism', () => {
    const a = runD99CombinedOpsCampaign({
      seed: 167_000_101,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });
    const b = runD99CombinedOpsCampaign({
      seed: 167_000_101,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
    });

    expect(a.campaignDigest).toBe(b.campaignDigest);
    expect(a.finalRoster).toEqual(b.finalRoster);
    expect(a.finalBridge).toEqual(b.finalBridge);
    expect(a.finalSupply).toEqual(b.finalSupply);
    expect(a.totalRefusals).toBe(b.totalRefusals);
    expect(a.totalRescues).toBe(b.totalRescues);
  }, 30_000);

  it('preserves V3 contestedRidge(133000010) tick 200 bit-exact digest', () => {
    const sim = new BattleSimulation(contestedRidge(133_000_010));
    for (let t = 0; t < 200; t++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  }, 30_000);
});
