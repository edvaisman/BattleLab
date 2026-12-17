import { inspectReview } from '../tools/neural/decision.js';
import { describe, expect, it } from 'vitest';
import { analyzeMemoryCounterexample, getMemoryWeightsSha256 } from '../tools/neon-neural-memory/trace.js';

describe('PR #107 GRU memory decision trace and single-review reset', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getMemoryWeightsSha256()).toBe('52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
  });

  it('traces real divergence on Salt Plain 15200030 seat 0 and reproduces it with a single-review reset', () => {
    const res = analyzeMemoryCounterexample('neon_salt_plain_standard', 15_200_030, 0);

    expect(res.deployedMatchesCarried).toBe(true);
    expect(res.duplicateMatchesCarried).toBe(true);
    expect(res.shamRoundTripMatchesCarried).toBe(true);
    expect(res.firstMemoryInDiffTick).not.toBeNull();
    expect(res.firstChoiceDiffTick).toBe(1220);
    expect(res.firstMemoryInDiffTick).toBe(320);
    expect(res.firstOrderDiff?.kind).toBe('different-group-same-tick');
    expect(res.firstOrderDiff?.carriedOrder?.groupId).toBe('sp_a4');
    expect(res.firstOrderDiff?.alwaysResetOrder?.groupId).toBe('sp_a1');
    expect(res.singleResetTicks).toEqual([1220]);
    expect(res.delayedResetTicks).toEqual([1420]);
    expect(res.singleResetMatchesAlwaysResetFinal).toBe(true);
    expect(res.singleResetMotionMatchesAlwaysReset).toBe(true);
    expect(res.firstOrderDiff).not.toBeNull();
    expect(res.preInterventionIdentical).toBe(true);
    expect(res.singleResetReproducesFirstChoice).toBe(true);
    expect(res.delayedResetMatchesCarriedAtDiffTick).toBe(true);
    expect(res.outcomes.carried.ordersDigest).not.toBe(res.outcomes.alwaysReset.ordersDigest);
    expect(res.outcomes.carried.tick).toBe(1754);
    expect(res.outcomes.alwaysReset.tick).toBe(1734);
  }, 30_000);
  it('replicates the change of winner without claiming equal hidden states', () => {
    const result = analyzeMemoryCounterexample('neon_salt_plain_standard', 15_201_003, 1);
    expect(result.preInterventionIdentical).toBe(true);
    expect(result.firstChoiceDiffTick).toBe(820);
    const trace = inspectReview('neon_salt_plain_standard', 15_201_003, 1, 820);
    expect(trace.kind).toBe('choice');
    if (trace.kind !== 'choice') throw new Error('Missing scored choice');
    expect(trace.options[trace.preferred].recipients.filter((r) => r.accepted).map((r) => r.group)).toEqual([
      'sp_b3',
    ]);
    const alternate = trace.options[trace.withZeroMemory];
    expect(alternate.goal).toContain('Squad 4');
    expect(alternate.applied).toBe('keep');
    expect(alternate.recipients.some((r) => r.accepted)).toBe(false);
    expect(result.firstOrderDiff?.carriedOrder).toMatchObject({ tick: 820, groupId: 'sp_b3' });
    expect(result.firstOrderDiff?.alwaysResetOrder).toMatchObject({ tick: 920, groupId: 'sp_b2' });
    expect(result.firstChange.movement?.tick).toBe(825);
    expect(result.firstChange.score?.tick).toBe(1656);
    expect(result.outcomes.carried.winner).toBe(0);
    expect(result.outcomes.singleReset?.winner).toBe(1);
    expect(result.outcomes.delayedReset?.winner).toBe(0);
    expect(result.singleResetMotionMatchesAlwaysReset).toBe(true);
    expect(result.singleResetStateMatchesAlwaysReset).toBe(false);
  }, 30_000);
});
