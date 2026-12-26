import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  assertD93SeedInSplit,
  computeBootstrapEloCi,
  computeBradleyTerryElo,
  countWeights,
  D93_DEFAULT_COMMANDERS,
  D93_DEFAULT_DEV_EVAL_SEEDS,
  D93_DEFAULT_SEALED_EVAL_SEEDS,
  D93_DEV_SEED_MAX,
  D93_DEV_SEED_MIN,
  D93_DISTILLED_V3_BUNDLE,
  D93_SEALED_SEED_MAX,
  D93_SEALED_SEED_MIN,
  digestWeights,
  isD93AstraSeed,
  runLiveMatch,
} from '../packages/simulation-core/src/v4/d93_multiseed_neural_v3/index.js';

describe('BattleLab Delivery 93 — Multi-Seed Long-Horizon Neural Tournament & distilled_45k_v3', () => {
  it('enforces 161M-161.99M seed partition and blocks Astra reserved seeds (67M-69.99M)', () => {
    expect(D93_DEFAULT_DEV_EVAL_SEEDS.length).toBeGreaterThanOrEqual(3);
    expect(D93_DEFAULT_SEALED_EVAL_SEEDS.length).toBeGreaterThanOrEqual(3);

    for (const s of D93_DEFAULT_DEV_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D93_DEV_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D93_DEV_SEED_MAX);
      expect(() => assertD93SeedInSplit(s, 'dev')).not.toThrow();
      expect(() => assertD93SeedInSplit(s, 'sealed')).toThrow();
    }
    for (const s of D93_DEFAULT_SEALED_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D93_SEALED_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D93_SEALED_SEED_MAX);
      expect(() => assertD93SeedInSplit(s, 'sealed')).not.toThrow();
      expect(() => assertD93SeedInSplit(s, 'dev')).toThrow();
    }
    expect(isD93AstraSeed(68_000_000)).toBe(true);
    expect(() => assertD93SeedInSplit(68_000_000, 'dev')).toThrow();
    expect(() => assertD93SeedInSplit(68_000_000, 'sealed')).toThrow();
  });

  it('validates distilled_45k_v3 was trained strictly on dev seeds with ridge upweighting', () => {
    expect(D93_DISTILLED_V3_BUNDLE.sealedSeedsAccessed).toBe(false);
    expect(D93_DISTILLED_V3_BUNDLE.paramCount).toBe(275);
    expect(countWeights(D93_DISTILLED_V3_BUNDLE.weights)).toBe(275);
    expect(digestWeights(D93_DISTILLED_V3_BUNDLE.weights)).toBe(
      D93_DISTILLED_V3_BUNDLE.weightDigest,
    );
    expect(D93_DISTILLED_V3_BUNDLE.ridgeSampleWeight).toBeGreaterThan(1);
    expect(D93_DISTILLED_V3_BUNDLE.postCalibrationAgreement).toBeGreaterThan(
      D93_DISTILLED_V3_BUNDLE.preCalibrationAgreement,
    );
    expect(D93_DISTILLED_V3_BUNDLE.postRidgeAgreement).toBeGreaterThan(
      D93_DISTILLED_V3_BUNDLE.preRidgeAgreement,
    );
    for (const s of D93_DISTILLED_V3_BUNDLE.devCalibrationSeeds) {
      expect(() => assertD93SeedInSplit(s, 'dev')).not.toThrow();
      expect(D93_DEFAULT_DEV_EVAL_SEEDS).not.toContain(s);
    }
  });

  it('preserves V3 contestedRidge(133000010) tick 200 bit-exact parity digest', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let i = 0; i < 200; i += 1) sim.step(undefined, false);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });

  it('guarantees bit-exact deterministic replay parity and zero violations on live ridge match', () => {
    const req = {
      pairId: 'd93-test-replay',
      isSwapped: false,
      seed: D93_DEFAULT_DEV_EVAL_SEEDS[0],
      split: 'dev' as const,
      theater: 'v3_contested_ridge' as const,
      seat0: 'distilled_45k_v3' as const,
      seat1: 'rules_baseline' as const,
      maxTicks: 400,
      decisionIntervalTicks: 100,
    };
    const a = runLiveMatch(req);
    const b = runLiveMatch(req);
    expect(a.finalStateDigest).toBe(b.finalStateDigest);
    expect(a.outcome).toBe(b.outcome);
    expect(a.seat0Score).toBe(b.seat0Score);
    expect(a.seat1Score).toBe(b.seat1Score);
    expect(a.conservationViolations).toBe(0);
    expect(a.trueDeadViolations).toBe(0);
    expect(a.fogLeakViolations).toBe(0);
    expect(a.seat0Latency.medianMs).toBeLessThan(0.5);
    expect(b.seat0Latency.p95Ms).toBeLessThan(0.5);
    expect(a.seat1Latency.medianMs).toBeLessThan(0.5);
    expect(b.seat1Latency.p95Ms).toBeLessThan(0.5);
  });

  it('runs a live sealed ridge pair with zero violations and within latency budget', () => {
    const m0 = runLiveMatch({
      pairId: 'd93-test-sealed-pair',
      isSwapped: false,
      seed: D93_DEFAULT_SEALED_EVAL_SEEDS[0],
      split: 'sealed',
      theater: 'v3_contested_ridge',
      seat0: 'distilled_45k_v3',
      seat1: 'attention_memory_trained',
      maxTicks: 400,
      decisionIntervalTicks: 100,
    });
    const m1 = runLiveMatch({
      pairId: 'd93-test-sealed-pair',
      isSwapped: true,
      seed: D93_DEFAULT_SEALED_EVAL_SEEDS[0],
      split: 'sealed',
      theater: 'v3_contested_ridge',
      seat0: 'attention_memory_trained',
      seat1: 'distilled_45k_v3',
      maxTicks: 400,
      decisionIntervalTicks: 100,
    });
    expect(m0.conservationViolations + m1.conservationViolations).toBe(0);
    expect(m0.trueDeadViolations + m1.trueDeadViolations).toBe(0);
    expect(m0.fogLeakViolations + m1.fogLeakViolations).toBe(0);
    expect(m0.seat0Latency.medianMs).toBeLessThan(0.5);
    expect(m1.seat0Latency.medianMs).toBeLessThan(0.5);

    const elo = computeBradleyTerryElo(D93_DEFAULT_COMMANDERS, [m0, m1], 1500);
    const ciA = computeBootstrapEloCi(D93_DEFAULT_COMMANDERS, [m0, m1], {
      resamples: 200,
      bootstrapSeed: 161_093_555,
    });
    const ciB = computeBootstrapEloCi(D93_DEFAULT_COMMANDERS, [m0, m1], {
      resamples: 200,
      bootstrapSeed: 161_093_555,
    });
    expect(ciA).toEqual(ciB);
    for (const c of D93_DEFAULT_COMMANDERS) {
      expect(ciA[c].low).toBeLessThanOrEqual(ciA[c].high);
      expect(ciA[c].stdErr).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(elo[c])).toBe(true);
    }
  });
});
