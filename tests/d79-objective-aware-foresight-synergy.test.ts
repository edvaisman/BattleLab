import { describe, expect, it } from 'vitest';
import {
  D79_MLP_PARAM_COUNT,
  MlpRefusalGate,
  assertD79Seed,
  classifyD79Seed,
  computeObjectiveAwareTailWeight,
  computeObjectiveControlPressure,
  runD79Evaluation,
  selectWithObjectiveAwareForesight,
  verifyD79Parity,
} from '../packages/simulation-core/src/v4/s6_v2/index.js';

describe('BattleLab Delivery 79: Objective-Aware Adaptive Foresight & Live Refusal Synergy', () => {
  it('enforces the 147M–147.99M seed partition and rejects Astra seeds', () => {
    expect(classifyD79Seed(147_000_000)).toBe('dev');
    expect(classifyD79Seed(147_849_999)).toBe('dev');
    expect(classifyD79Seed(147_850_000)).toBe('sealed');
    expect(classifyD79Seed(147_999_999)).toBe('sealed');

    expect(() => assertD79Seed(67_110_000)).toThrow(RangeError);
    expect(() => assertD79Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD79Seed(146_999_999)).toThrow(RangeError);
    expect(() => assertD79Seed(148_000_000)).toThrow(RangeError);
    expect(() => assertD79Seed(147_850_001, 'dev')).toThrow(RangeError);
  });

  it('builds deterministic 462-param mlp_relu_6 gate and suppresses tailWeight under objective pressure', () => {
    const a = new MlpRefusalGate(147_001_000, 56);
    const b = new MlpRefusalGate(147_001_000, 56);
    expect(a.paramCount).toBe(462);
    expect(D79_MLP_PARAM_COUNT).toBe(462);
    expect(a.checkpointSha256).toBe(b.checkpointSha256);

    const outnumberedAhead = computeObjectiveControlPressure(12, 0.72);
    const losingFavorable = computeObjectiveControlPressure(-25, 1.18);

    const wUnpressured = computeObjectiveAwareTailWeight(
      16,
      [0.25, 0.25, 0.25, 0.25],
      0.5,
      outnumberedAhead,
    );
    const wPressured = computeObjectiveAwareTailWeight(
      16,
      [0.25, 0.25, 0.25, 0.25],
      0.5,
      losingFavorable,
    );
    expect(wUnpressured.tailWeight).toBeGreaterThan(0.25);
    expect(wUnpressured.suppressed).toBe(false);
    expect(wPressured.tailWeight).toBeLessThan(0.06);
    expect(wPressured.suppressed).toBe(true);

    const ridgeCandidates = [
      { directive: 'join', axis: 'center' as const, nominalUtility: 1.14, downsideRisk: 0.66, isPassive: false },
      { directive: 'hold', axis: 'west' as const, nominalUtility: 0.95, downsideRisk: 0.3, isPassive: true },
      { directive: 'return', axis: 'rear' as const, nominalUtility: 0.8, downsideRisk: 0.12, isPassive: true },
    ];
    const decision = selectWithObjectiveAwareForesight(
      ridgeCandidates,
      [0.25, 0.25, 0.25, 0.25],
      0.5,
      losingFavorable,
      16,
    );
    expect(decision.chosen.directive).toBe('join');
  });

  it('preserves bit-exact V3 contestedRidge digest and disabled-flag parity', () => {
    const parity = verifyD79Parity();
    expect(parity.digest).toBe('261fe2f9743dce02');
    expect(parity.stateHash).toBe('65104672');
    expect(parity.exactMatch).toBe(true);
    expect(parity.disabledFlagParity).toBe(true);
  }, 30_000);

  it('runs 5-arm closed-loop evaluation with 0 conservation violations and non-degraded combined_v2 refusal F1', () => {
    const report = runD79Evaluation({
      devSeeds: [147_000_100],
      sealedSeeds: [147_850_100],
      ticksPerEpisode: 160,
    });
    expect(report.parity.exactMatch).toBe(true);
    expect(report.episodes.length).toBe(2 * 3 * 5);
    for (const ep of report.episodes) {
      expect(ep.conservationViolations).toBe(0);
      expect(ep.trueDeadMismatches).toBe(0);
    }
    for (const split of ['dev', 'sealed'] as const) {
      const mlp = report.summaries.find(
        (s) => s.split === split && s.theater === 'ALL' && s.mode === 'mlp_refusal',
      )!;
      const comb = report.summaries.find(
        (s) => s.split === split && s.theater === 'ALL' && s.mode === 'combined_v2',
      )!;
      expect(comb.refusalF1).toBeGreaterThanOrEqual(mlp.refusalF1);
    }
  }, 120_000);
});
