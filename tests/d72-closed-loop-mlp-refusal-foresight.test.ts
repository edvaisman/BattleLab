import { describe, expect, it } from 'vitest';
import {
  D72_MLP_PARAM_COUNT,
  MlpRefusalGate,
  assertD72Seed,
  classifyD72Seed,
  computeAdaptiveTailWeight,
  runD72Evaluation,
  verifyD72Parity,
} from '../packages/simulation-core/src/v4/s6/index.js';

describe('BattleLab Delivery 72: Closed-Loop Live MLP Refusals + Adaptive Foresight', () => {
  it('enforces the 140M–140.99M seed partition and rejects Astra seeds', () => {
    expect(classifyD72Seed(140_000_000)).toBe('dev');
    expect(classifyD72Seed(140_849_999)).toBe('dev');
    expect(classifyD72Seed(140_850_000)).toBe('sealed');
    expect(classifyD72Seed(140_999_999)).toBe('sealed');

    expect(() => assertD72Seed(67_110_000)).toThrow(RangeError);
    expect(() => assertD72Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD72Seed(139_999_999)).toThrow(RangeError);
    expect(() => assertD72Seed(141_000_000)).toThrow(RangeError);
    expect(() => assertD72Seed(140_850_001, 'dev')).toThrow(RangeError);
  });

  it('builds deterministic 462-param mlp_relu_6 refusal gate and entropy-gated tailWeight', () => {
    const a = new MlpRefusalGate(140_001_000, 56);
    const b = new MlpRefusalGate(140_001_000, 56);
    expect(a.paramCount).toBe(462);
    expect(D72_MLP_PARAM_COUNT).toBe(462);
    expect(a.checkpointSha256).toBe(b.checkpointSha256);

    const lowEntropyWeight = computeAdaptiveTailWeight(
      'adaptive_entropy_gated',
      16,
      [0.94, 0.02, 0.02, 0.02],
      0.0,
    );
    const highEntropyWeight = computeAdaptiveTailWeight(
      'adaptive_entropy_gated',
      16,
      [0.25, 0.25, 0.25, 0.25],
      0.6,
    );
    expect(lowEntropyWeight).toBeLessThan(0.05);
    expect(highEntropyWeight).toBeGreaterThan(0.3);
  });

  it('preserves bit-exact V3 contestedRidge digest and disabled-flag parity', () => {
    const parity = verifyD72Parity();
    expect(parity.digest).toBe('261fe2f9743dce02');
    expect(parity.stateHash).toBe('65104672');
    expect(parity.exactMatch).toBe(true);
    expect(parity.disabledFlagParity).toBe(true);
  }, 30_000);

  it('runs closed-loop live BattleSimulation evaluation with 0 conservation violations', () => {
    const report = runD72Evaluation({
      devSeeds: [140_000_100],
      sealedSeeds: [140_850_100],
      ticksPerEpisode: 160,
    });
    expect(report.parity.exactMatch).toBe(true);
    expect(report.episodes.length).toBe(2 * 3 * 4);
    for (const ep of report.episodes) {
      expect(ep.conservationViolations).toBe(0);
      expect(ep.trueDeadMismatches).toBe(0);
    }
    const sealedMlp = report.summaries.find(
      (s) => s.split === 'sealed' && s.theater === 'ALL' && s.mode === 'mlp_refusal',
    );
    const sealedRules = report.summaries.find(
      (s) => s.split === 'sealed' && s.theater === 'ALL' && s.mode === 'rules',
    );
    const sealedCombined = report.summaries.find(
      (s) => s.split === 'sealed' && s.theater === 'ALL' && s.mode === 'combined',
    );
    expect(sealedMlp).toBeDefined();
    expect(sealedRules).toBeDefined();
    expect(sealedCombined).toBeDefined();
    expect(sealedCombined!.meanTailWeight).toBeGreaterThan(0);
  }, 120_000);
});
