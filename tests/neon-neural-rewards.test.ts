import { describe, expect, it } from 'vitest';
import {
  getRewardsWeightsSha256,
  invokeRolloutWorker,
  runNegativeRewardControl,
  verifyRolloutAgainstReplay,
} from '../tools/neon-neural-rewards/audit.js';

describe('PR #108 self-play reward timing and terminal credit audit', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getRewardsWeightsSha256()).toBe(
      '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    );
  });

  it('replays Salt Plain 15400000 exactly, verifies duplicate, and catches swapped rewards', () => {
    const r1 = invokeRolloutWorker('neon_salt_plain_standard', 15_400_000, 15_400_900);
    const r2 = invokeRolloutWorker('neon_salt_plain_standard', 15_400_000, 15_400_900);
    const audit1 = verifyRolloutAgainstReplay(r1, 15_400_900);
    const audit2 = verifyRolloutAgainstReplay(r2, 15_400_900);

    expect(audit1.exactMatch).toBe(true);
    expect(audit1.terminalOffGrid).toBe(true);
    expect(audit1.endTick).toBe(2041);
    expect(audit1.maxRewardAbsError).toBeLessThan(1e-12);
    expect(audit1.trajectoryDigest).toBe(audit2.trajectoryDigest);
    expect(Math.abs(audit1.undiscountedZeroSumGap)).toBeLessThan(1e-9);

    const wrongSeed = verifyRolloutAgainstReplay(r1, 15_400_901);
    expect(wrongSeed.firstMismatch?.field).toBe('sampledAction');
    const neg = runNegativeRewardControl(r1, 15_400_900);
    expect(neg.caughtMutation).toBe(true);
    expect(neg.firstMismatch?.field).toBe('reward');
  }, 60_000);

  it('reconstructs non-point-scoring rewards cleanly on v3_court', () => {
    const rollout = invokeRolloutWorker('v3_court', 15_400_000, 15_400_920);
    const audit = verifyRolloutAgainstReplay(rollout, 15_400_920);

    expect(audit.exactMatch).toBe(true);
    expect(audit.pointScoring).toBe(false);
    expect(audit.seats[1].uncreditedBeforeFirst).toBeCloseTo(0.01875, 10);
    expect(audit.undiscountedZeroSumGap).toBeCloseTo(-0.01875, 10);
    expect(audit.maxRewardAbsError).toBeLessThan(1e-12);
  }, 60_000);
});
