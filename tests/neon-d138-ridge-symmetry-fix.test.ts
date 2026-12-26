import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  D138_ROOT_CAUSES,
  D138_SEALED_SEEDS,
  D138_SEED_MAX,
  D138_SEED_MIN,
  D138_V3_PARITY_EXPECTED_DIGEST,
  assertD138Seed,
  runD138MirrorBatch,
  traceD138Divergence,
  trueSymmetricRidge,
  verifyD138V3Parity,
} from '../packages/simulation-core/src/v4/d138_ridge_symmetry_fix/index.js';

describe('BattleLab D138 — Residual Ridge Seat-Bias Fix', () => {
  it('enforces the D138 seed partition (207,000,000-207,999,999)', () => {
    expect(D138_SEED_MIN).toBe(207_000_000);
    expect(D138_SEED_MAX).toBe(207_999_999);
    expect(D138_SEALED_SEEDS).toHaveLength(12);
    for (const s of D138_SEALED_SEEDS) {
      expect(() => assertD138Seed(s)).not.toThrow();
    }
    expect(() => assertD138Seed(67_000_001)).toThrow(RangeError);
    expect(() => assertD138Seed(204_500_001)).toThrow(RangeError);
  });

  it('preserves V3 contestedRidge(133000010) tick 200 digest bit-for-bit', () => {
    const parity = verifyD138V3Parity();
    expect(parity.digest).toBe(D138_V3_PARITY_EXPECTED_DIGEST);
    expect(parity.pass).toBe(true);
  });

  it('constructs exact 180-degree point-symmetric spawns in trueSymmetricRidge', () => {
    const sc = trueSymmetricRidge(207_500_001);
    expect(sc.id).toBe('v4_true_symmetric_ridge');
    expect(sc.terrain.layout).toBe('rotation-v1');
    expect(sc.mission?.generals).toEqual(['disciplined-v1', 'disciplined-v1']);

    const f0 = sc.formations.filter((f) => f.armyId === 0);
    const f1 = sc.formations.filter((f) => f.armyId === 1);
    expect(f0.length).toBe(f1.length);
    for (let i = 0; i < f0.length; i += 1) {
      expect(f0[i].x + f1[i].x).toBeCloseTo(0, 6);
      expect(f0[i].z + f1[i].z).toBeCloseTo(0, 6);
    }

    const sim = new BattleSimulation(sc, false, undefined, undefined, undefined, undefined, true);
    const sf0 = sim.formations.filter((f) => f.armyId === 0);
    const sf1 = sim.formations.filter((f) => f.armyId === 1);
    let maxDx = 0;
    let maxDz = 0;
    for (let k = 0; k < sf0.length; k += 1) {
      for (let s = 0; s < sf0[k].initialCount; s += 1) {
        const ia = (sf0[k].startAgentIdx + s) * 4;
        const ib = (sf1[k].startAgentIdx + s) * 4;
        maxDx = Math.max(maxDx, Math.abs(sim.kinematicsA[ia] + sim.kinematicsA[ib]));
        maxDz = Math.max(maxDz, Math.abs(sim.kinematicsA[ia + 1] + sim.kinematicsA[ib + 1]));
      }
    }
    expect(maxDx).toBeLessThan(1e-5);
    expect(maxDz).toBeLessThan(1e-5);
  });

  it('eliminates tick-0/tick-1 divergence vs v4_symmetric_ridge', () => {
    const before = traceD138Divergence('v4_symmetric_ridge', 207_500_001, 200);
    const after = traceD138Divergence('v4_true_symmetric_ridge', 207_500_001, 200);

    expect(D138_ROOT_CAUSES.length).toBeGreaterThanOrEqual(4);
    expect(before.spawnMaxDx).toBeGreaterThan(0.1);
    expect(before.firstPosDivTick).toBe(1);

    expect(after.spawnMaxDx).toBeLessThan(1e-5);
    expect(after.spawnMaxDz).toBeLessThan(1e-5);
    expect(after.firstPosDivTick).toBe(-1);
    expect(after.firstMoraleDivTick).toBe(-1);
  });

  it('achieves zero invariant violations and low seat bias under symmetricExecution', () => {
    const batch = runD138MirrorBatch('v4_true_symmetric_ridge', [207_500_001, 207_500_002], 400, 100);
    expect(batch.conservationViolations).toBe(0);
    expect(batch.trueDeadViolations).toBe(0);
    expect(batch.fogLeakViolations).toBe(0);
    expect(batch.nanViolations).toBe(0);
    expect(Math.abs(batch.seat0Bias)).toBeLessThanOrEqual(0.5);
  });
});
