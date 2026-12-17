import { describe, expect, it } from 'vitest';
import {
  analyzeMemoryCounterexample,
  getMemoryWeightsSha256,
} from '../tools/neon-neural-memory/trace.js';

describe('PR #107 GRU memory decision trace and single-review reset', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getMemoryWeightsSha256()).toBe(
      '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    );
  });

  it('traces real divergence on Salt Plain 15200030 seat 0 and reproduces it with a single-review reset', () => {
    const res = analyzeMemoryCounterexample('neon_salt_plain_standard', 15_200_030, 0);

    expect(res.deployedMatchesCarried).toBe(true);
    expect(res.duplicateMatchesCarried).toBe(true);
    expect(res.shamRoundTripMatchesCarried).toBe(true);
    expect(res.firstMemoryInDiffTick).not.toBeNull();
    expect(res.firstChoiceDiffTick).not.toBeNull();
    expect(res.firstOrderDiff).not.toBeNull();
    expect(res.preInterventionIdentical).toBe(true);
    expect(res.singleResetReproducesFirstChoice).toBe(true);
    expect(res.delayedResetMatchesCarriedAtDiffTick).toBe(true);
    expect(res.outcomes.carried.ordersDigest).not.toBe(res.outcomes.alwaysReset.ordersDigest);
    expect(res.outcomes.carried.tick).toBe(1754);
    expect(res.outcomes.alwaysReset.tick).toBe(1734);
  }, 30_000);
});
