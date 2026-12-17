import { describe, expect, it } from 'vitest';
import {
  compareSeedSeat,
  getCreditWeightsSha256,
  runLockRegression,
  runNullInterventionControl,
  summarizeComparisons,
} from '../tools/neon-neural-credit/study.js';

describe('PR #104 four-condition matched opening × follow-up credit study', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getCreditWeightsSha256()).toBe(
      '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    );
  });

  it('records a null intervention on Salt Plain where opening reserve release is unavailable', () => {
    const controls = runNullInterventionControl([15100000]);
    expect(controls).toHaveLength(2);
    for (const c of controls) {
      expect(c.openingReleaseAvailable).toBe(false);
      expect(c.firstMemoryMatchedAllArms).toBe(true);
      expect(c.keepArmsBitwiseIdentical).toBe(true);
      expect(c.policyArmsBitwiseIdentical).toBe(true);
    }
  });

  it('never overrides a player-locked reserve in opening release or policy follow-up', () => {
    const res = runLockRegression('v3_district', 15100000);
    expect(res).toHaveLength(4);
    for (const r of res) {
      expect(r.reviewsObserved).toBeGreaterThan(0);
      expect(r.lockedGroupNeverAccepted).toBe(true);
      expect(r.lockRemainedIntact).toBe(true);
    }
  });

  for (const seat of [0, 1] as const) {
    it(`computes the exact same first recurrent transition across all four arms on Market District (seat ${seat})`, () => {
      const pair = compareSeedSeat('v3_district', 15100000, seat, 400);
      expect(pair.openingReleaseAvailable).toBe(true);
      expect(pair.firstMemoryMatchedAllArms).toBe(true);
      expect(pair.arms.keep_keep.openingPlan).toBe('keep');
      expect(pair.arms.keep_policy.openingPlan).toBe('keep');
      expect(pair.arms.release_keep.openingPlan).toBe('reinforce');
      expect(pair.arms.release_policy.openingPlan).toBe('reinforce');
      const summary = summarizeComparisons([pair]);
      expect(summary.totalSeedSeats).toBe(1);
      expect(summary.allFirstMemoryMatched).toBe(true);
    }, 60_000);
  }
});
