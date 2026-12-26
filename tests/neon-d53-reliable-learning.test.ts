import { describe, it, expect } from 'vitest';
import { first } from '../apps/web/src/desk/rules.js';
import { field } from '../apps/web/src/desk/engine.js';
import {
  assertSeedInRange,
  auditCreditAssignment,
  buildReplayableFailureCases,
  buildTrainingDatasetSample,
  classifyDecision,
  compareStrictVsLegacyControl,
  DEV_SEED_MAX,
  generateSeededLifecycleEpisode,
  SEALED_START,
  SEED_MAX,
  SEED_MIN,
  verifyObservationParity,
  verifyRecurrentMemoryRecovery,
} from '../packages/simulation-core/src/v4/ch3/d53_reliable_learning/index.js';

const DEV_SEEDS = [
  121_000_001,
  121_000_002,
  121_000_003,
  121_000_004,
  121_000_005,
  121_000_006,
  121_000_007,
  121_000_008,
];

function realScenario(seed: number) {
  return { ...field({ ...first, rival: 'neural-v2' }), seed };
}

describe('Neon #164 Delivery 53 — Reliable learning', () => {
  it('enforces the assigned 121M seed range and protects the sealed 15% split', () => {
    expect(assertSeedInRange(SEED_MIN, 'dev')).toBe(SEED_MIN);
    expect(assertSeedInRange(DEV_SEED_MAX, 'dev')).toBe(DEV_SEED_MAX);
    expect(assertSeedInRange(SEALED_START, 'sealed')).toBe(SEALED_START);
    expect(assertSeedInRange(SEED_MAX, 'sealed')).toBe(SEED_MAX);

    // Reject sealed seeds in dev mode
    expect(() => assertSeedInRange(SEALED_START, 'dev')).toThrow(RangeError);
    // Reject Astra's 67M-69.99M band
    expect(() => assertSeedInRange(67_500_000, 'any')).toThrow(RangeError);
    expect(() => assertSeedInRange(69_999_999, 'any')).toThrow(RangeError);
  });

  it('separates voluntary decisions, forced options, rejected orders, and missed chances', () => {
    const records = generateSeededLifecycleEpisode(121_000_001);
    const categories = records.map(classifyDecision);
    expect(categories.filter((c) => c === 'voluntary')).toHaveLength(4);
    expect(categories.filter((c) => c === 'forced')).toHaveLength(1);
    expect(categories.filter((c) => c === 'rejected')).toHaveLength(1);
    expect(categories.filter((c) => c === 'missed')).toHaveLength(1);

    const strict = auditCreditAssignment(records, 'strict');
    expect(strict.categories).toEqual({
      voluntary: 4,
      forced: 1,
      rejected: 1,
      missed: 1,
    });
    expect(strict.trainingEligibleCount).toBe(2);
    expect(strict.blockedCounts.forcedOption).toBe(1);
    expect(strict.blockedCounts.orderRejected).toBe(1);
    expect(strict.blockedCounts.missedOpportunity).toBe(1);
    expect(strict.blockedCounts.earlyEvent).toBe(1);
    expect(strict.blockedCounts.alreadyInPlace).toBe(1);
    expect(strict.blockedCounts.duplicateTeamRewardDeduped).toBe(1);

    // Team reward pool assigned must equal the pool magnitude (1.0), never duplicated
    expect(strict.totalTeamRewardAssigned).toBeCloseTo(1.0, 6);
    expect(strict.totalTeamRewardPoolSum).toBeCloseTo(1.0, 6);
    // Credited total = 0.4 + 0.3 + (0.5 + 0.5 shared pool) = 1.7
    expect(strict.totalCreditedReward).toBeCloseTo(1.7, 6);
  });

  it('proves the legacy timing-bug control leaks measurable credit across all three traps', () => {
    const records = DEV_SEEDS.flatMap((s) => generateSeededLifecycleEpisode(s));
    const cmp = compareStrictVsLegacyControl(records);

    expect(cmp.seedCount).toBe(DEV_SEEDS.length);
    expect(cmp.controlRestoredBugConfirmed).toBe(true);
    expect(cmp.strict.totalTeamRewardAssigned).toBeCloseTo(DEV_SEEDS.length * 1.0, 6);
    expect(cmp.legacyControl.totalTeamRewardAssigned).toBeCloseTo(DEV_SEEDS.length * 3.0, 6);

    expect(cmp.earlyEventLeakCount).toBe(DEV_SEEDS.length);
    expect(cmp.alreadyInPlaceLeakCount).toBe(DEV_SEEDS.length);
    expect(cmp.duplicateTeamRewardLeakCount).toBe(DEV_SEEDS.length * 2);

    expect(cmp.earlyEventLeakedCredit).toBeCloseTo(DEV_SEEDS.length * 0.75, 6);
    expect(cmp.alreadyInPlaceLeakedCredit).toBeCloseTo(DEV_SEEDS.length * 1.5, 6);
    expect(cmp.duplicateTeamRewardLeakedCredit).toBeCloseTo(DEV_SEEDS.length * 1.0, 6);
    expect(cmp.leakedCreditTotal).toBeCloseTo(DEV_SEEDS.length * 3.25, 6);
    expect(cmp.leakageRate).toBeGreaterThan(0.5);
  });

  it('replays all four canonical failure cases deterministically', () => {
    const cases = buildReplayableFailureCases();
    expect(cases).toHaveLength(4);

    for (const c of cases) {
      if (c.records) {
        const cmp = compareStrictVsLegacyControl(c.records);
        expect(cmp.strict.totalCreditedReward).toBeCloseTo(c.expectedStrictCredit!, 6);
        expect(cmp.legacyControl.totalCreditedReward).toBeCloseTo(c.expectedLegacyCredit!, 6);
        expect(cmp.leakedCreditTotal).toBeCloseTo(c.expectedLeakage!, 6);
        expect(cmp.controlRestoredBugConfirmed).toBe(true);
      } else {
        const memCheck = verifyRecurrentMemoryRecovery(c.seed, 'neural-v2', realScenario(c.seed));
        expect(memCheck.corruptedStateRejected).toBe(c.memoryExpectation!.expectedCorruptedRejected);
        expect(memCheck.staleFingerprintRejected).toBe(c.memoryExpectation!.expectedStaleFingerprintRejected);
      }
    }
  });

  it('verifies recurrent memory recovery across JSON save/load and rejects bad checkpoints', () => {
    const seed = 121_000_201;
    const res = verifyRecurrentMemoryRecovery(seed, 'neural-v2', realScenario(seed));
    expect(res.roundTripStateExact).toBe(true);
    expect(res.maxMemoryDiff).toBe(0);
    expect(res.nextDecisionLogitsExact).toBe(true);
    expect(res.maxLogitDiff).toBe(0);
    expect(res.nextActionIndexExact).toBe(true);
    expect(res.corruptedStateRejected).toBe(true);
    expect(res.staleFingerprintRejected).toBe(true);
    expect(res.wrongWidthRejected).toBe(true);
  });

  it('verifies exact browser-vs-training observation parity with zero leaks', () => {
    const seed = 121_000_202;
    const res = verifyObservationParity(seed, 'neural-v2', realScenario(seed));
    expect(res.allFinite).toBe(true);
    expect(res.maxFeatureDiff).toBe(0);
    expect(res.maxLogitDiff).toBe(0);
    expect(res.maxMemoryDiff).toBe(0);
    expect(res.actionIndexMatch).toBe(true);
    expect(res.observationParityOk).toBe(true);
    expect(res.forbiddenFieldLeakFree).toBe(true);
  });

  it('builds a compact, reproducible training dataset sample with only audited voluntary records', () => {
    const ds1 = buildTrainingDatasetSample(DEV_SEEDS);
    const ds2 = buildTrainingDatasetSample(DEV_SEEDS);
    expect(ds1).toEqual(ds2);
    expect(ds1.version).toBe('d53-v1');
    expect(ds1.seedPartition).toBe('dev');
    expect(ds1.includedVoluntaryCount).toBe(DEV_SEEDS.length * 2);
    expect(ds1.samples.every((s) => s.category === 'voluntary' && s.causalChainValid)).toBe(true);
    expect(ds1.samples.every((s) => s.outcomeTick >= s.movementStartTick && s.acceptanceTick >= s.instructionTick)).toBe(true);
  });
});
