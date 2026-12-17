import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  compareSeedSeat,
  CREDIT_ARMS,
  type CreditArm,
  type CreditMatchResult,
  getCreditWeightsSha256,
  runLockRegression,
  runNullInterventionControl,
  summarizeComparisons,
} from '../tools/neon-neural-credit/study.js';

describe('PR #104 four-condition matched opening × follow-up credit study', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getCreditWeightsSha256()).toBe('52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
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

  it('checks the matched evidence and both directions of winner changes independently', () => {
    const lines = readFileSync(new URL('../tools/neon-neural-credit/district.jsonl', import.meta.url), 'utf8')
      .trim()
      .split('\n');
    expect(lines).toHaveLength(24);
    const wins = [0, 0, 0, 0];
    let gained = 0;
    let lost = 0;
    let delayed = 0;
    for (const [i, line] of lines.entries()) {
      const row = JSON.parse(line);
      expect(row.boardId).toBe('v3_district');
      expect(row.seed).toBe(15100000 + Math.floor(i / 2));
      expect(row.seat).toBe(i % 2);
      expect(row.naturalTwin).toBe('release_policy');
      expect(row.naturalDigest).toBeTruthy();
      const arms: Record<
        CreditArm,
        Pick<
          CreditMatchResult,
          | 'winner'
          | 'points'
          | 'margin'
          | 'firstMemoryDigest'
          | 'accepted'
          | 'scoring'
          | 'arrived'
          | 'newOrders'
        >
      > = row.arms;
      for (const [k, name] of CREDIT_ARMS.entries()) {
        const arm = arms[name];
        expect([0, 1]).toContain(arm.winner);
        expect(arm.margin).toBe(arm.points![i % 2] - arm.points![1 - (i % 2)]);
        expect(arm.firstMemoryDigest).toBeTruthy();
        expect(arm.firstMemoryDigest).toBe(arms.keep_keep.firstMemoryDigest);
        expect(arm.scoring).toBeLessThanOrEqual(arm.arrived);
        expect(arm.arrived).toBeLessThanOrEqual(arm.newOrders);
        expect(arm.newOrders).toBeLessThanOrEqual(arm.accepted);
        if (arm.winner === row.seat) wins[k]++;
      }
      expect(arms.release_keep.accepted).toBe(4);
      expect(arms.keep_keep.accepted).toBe(0);
      expect(row.firstDiffKeepPolicyVsKeepKeep.tick).toBe(120);
      delayed += arms.keep_policy.margin - arms.keep_keep.margin;
      if (arms.release_policy.winner !== arms.release_keep.winner) {
        expect(row.firstDiffReleasePolicyVsReleaseKeep.tick).toBeGreaterThan(20);
        if (arms.release_policy.winner === row.seat) gained++;
        else lost++;
      }
    }
    expect(wins).toEqual([7, 16, 17, 18]);
    expect([gained, lost]).toEqual([3, 2]);
    expect(delayed / lines.length).toBe(252.5);
  });

  for (const seat of [0, 1] as const) {
    it(`computes the exact same first recurrent transition across all four arms on Market District (seat ${seat})`, () => {
      const pair = compareSeedSeat('v3_district', 15100000, seat, 60);
      expect(pair.openingReleaseAvailable).toBe(true);
      expect(pair.firstMemoryMatchedAllArms).toBe(true);
      expect(pair.arms.keep_keep.openingPlan).toBe('keep');
      expect(pair.arms.keep_policy.openingPlan).toBe('keep');
      expect(pair.arms.release_keep.openingPlan).toBe('reinforce');
      expect(pair.arms.release_policy.openingPlan).toBe('reinforce');
      expect(pair.naturalTwin).toBe('release_policy');
      expect(pair.naturalDigest).toBeTruthy();
      expect(pair.arms.keep_policy.outcome).toBe('unfinished');
      expect(() => summarizeComparisons([pair])).toThrow('complete games');
    }, 60_000);
  }
});
