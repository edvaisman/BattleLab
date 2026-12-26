import { describe, expect, it } from 'vitest';
import {
  D81_MLP_PARAM_COUNT,
  D81_SEALED_MIN,
  D81_SEED_MAX,
  D81_SEED_MIN,
  MlpRefusalGateV3,
  assertD81Seed,
  classifyD81Seed,
  generateD81DevSeeds,
  generateD81SealedSeeds,
  runD81Evaluation,
  verifyD81Parity,
  type D81GroupSummary,
} from '../packages/simulation-core/src/v4/s6_v3/index.js';

function findSummary(
  summaries: readonly D81GroupSummary[],
  split: 'dev' | 'sealed',
  theater: 'ALL' | 'v3_contested_ridge' | 'v3_mixed_crossing' | 'v4_supply_lines',
  mode: 'rules' | 'mlp_refusal_v3' | 'adaptive_foresight_v2' | 'combined_v3',
): D81GroupSummary {
  const found = summaries.find(
    (s) => s.split === split && s.theater === theater && s.mode === mode,
  );
  if (!found) {
    throw new Error(`Missing summary for ${split}/${theater}/${mode}`);
  }
  return found;
}

describe('BattleLab D81 — Crossing-Balanced MLP Refusal Calibration & Combined_v3 Synergy', () => {
  it('enforces strict D81 seed partition and rejects Astra / out-of-range seeds', () => {
    expect(classifyD81Seed(D81_SEED_MIN)).toBe('dev');
    expect(classifyD81Seed(D81_SEALED_MIN - 1)).toBe('dev');
    expect(classifyD81Seed(D81_SEALED_MIN)).toBe('sealed');
    expect(classifyD81Seed(D81_SEED_MAX)).toBe('sealed');

    expect(() => assertD81Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD81Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD81Seed(147_000_100)).toThrow(RangeError);
    expect(() => assertD81Seed(D81_SEALED_MIN, 'dev')).toThrow(RangeError);
    expect(() => assertD81Seed(D81_SEED_MIN, 'sealed')).toThrow(RangeError);
  });

  it('trains deterministic 462-param MlpRefusalGateV3 with dev-only calibration', () => {
    const a = new MlpRefusalGateV3(149_001_000, 110, 149_002_000);
    const b = new MlpRefusalGateV3(149_001_000, 110, 149_002_000);

    expect(a.paramCount).toBe(462);
    expect(D81_MLP_PARAM_COUNT).toBe(462);
    expect(a.checkpointSha256).toBe(b.checkpointSha256);
    expect(a.refuseThreshold).toBeGreaterThanOrEqual(0.3);
    expect(a.refuseThreshold).toBeLessThanOrEqual(0.75);
    expect(a.calibration.valCrossingF1).toBeGreaterThan(0.85);
    expect(a.calibration.calibratedValF1).toBeGreaterThanOrEqual(a.calibration.rawArgmaxValF1 - 0.01);
  });

  it('preserves bit-exact V3 contestedRidge(133000010) parity and disabled-flag determinism', () => {
    const parity = verifyD81Parity();
    expect(parity.exactMatch).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
    expect(parity.stateHash).toBe('65104672');
    expect(parity.disabledFlagParity).toBe(true);
  });

  it('beats rules on ALL-theater and v3_mixed_crossing F1 on dev & sealed with 0 conservation violations', () => {
    const devSeeds = generateD81DevSeeds(1);
    const sealedSeeds = generateD81SealedSeeds(1);
    const report = runD81Evaluation({
      devSeeds,
      sealedSeeds,
      ticksPerEpisode: 1200,
    });

    expect(report.episodes.length).toBe(24);
    expect(report.parity.exactMatch).toBe(true);

    for (const ep of report.episodes) {
      expect(ep.conservationViolations).toBe(0);
      expect(ep.trueDeadMismatches).toBe(0);
    }

    for (const split of ['dev', 'sealed'] as const) {
      const rulesAll = findSummary(report.summaries, split, 'ALL', 'rules');
      const mlpAll = findSummary(report.summaries, split, 'ALL', 'mlp_refusal_v3');
      const combAll = findSummary(report.summaries, split, 'ALL', 'combined_v3');

      expect(mlpAll.refusalF1).toBeGreaterThan(rulesAll.refusalF1);
      expect(combAll.refusalF1).toBeGreaterThan(rulesAll.refusalF1);

      const rulesCross = findSummary(report.summaries, split, 'v3_mixed_crossing', 'rules');
      const mlpCross = findSummary(report.summaries, split, 'v3_mixed_crossing', 'mlp_refusal_v3');
      const combCross = findSummary(report.summaries, split, 'v3_mixed_crossing', 'combined_v3');

      expect(mlpCross.refusalF1).toBeGreaterThan(rulesCross.refusalF1);
      expect(combCross.refusalF1).toBeGreaterThan(rulesCross.refusalF1);

      const rulesRidge = findSummary(report.summaries, split, 'v3_contested_ridge', 'rules');
      const af2Ridge = findSummary(report.summaries, split, 'v3_contested_ridge', 'adaptive_foresight_v2');
      const combRidge = findSummary(report.summaries, split, 'v3_contested_ridge', 'combined_v3');
      expect(af2Ridge.meanControlTickDelta).toBeGreaterThanOrEqual(rulesRidge.meanControlTickDelta);
      expect(af2Ridge.meanScoreMargin).toBeGreaterThanOrEqual(rulesRidge.meanScoreMargin - 0.5);
      expect(combRidge.meanControlTickDelta).toBeGreaterThanOrEqual(rulesRidge.meanControlTickDelta);
    }
  }, 360000);
});
