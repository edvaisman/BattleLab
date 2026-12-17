import { describe, expect, it } from 'vitest';
import {
  findFirstDifferingDispatch,
  loadVerifiedActors,
  runForcedOpeningGame,
  verifyTick20Openings,
} from '../tools/neon-neural-starts/study.js';

describe('PR #114: equal-opening comparison of frozen training starts (173, 174, 175)', () => {
  it('verifies all three actor files match replication.json SHA-256 checksums byte-for-byte', () => {
    const actors = loadVerifiedActors();
    expect(actors[173].checksum).toBe('52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
    expect(actors[174].checksum).toBe('502417bc1cb619f99ef2adb81f9606696bd2096f882da0ff5664c51180eeb51b');
    expect(actors[175].checksum).toBe('10aa66dd69588a61426b6f98d5969d95770b10622779acb2ec48781fd1d328cf');
  });

  it('verifies tick-20 openings, targets, and no-lock eligibility across all 3 actors and both seats on Market District 15700000', () => {
    const rows = verifyTick20Openings(15_700_000);
    expect(rows.length).toBe(12);
    for (const side of [0, 1] as const) {
      const refReinforce = rows.find(
        (r) => r.side === side && r.start === 173 && r.forcedOpening === 'reinforce',
      )!;
      expect(refReinforce.nativeOpening).toBe('reinforce');
      expect(refReinforce.accepted.length).toBe(4);
      expect(refReinforce.accepted.every((a) => a.lock === null)).toBe(true);

      for (const start of [174, 175] as const) {
        const forcedR = rows.find(
          (r) => r.side === side && r.start === start && r.forcedOpening === 'reinforce',
        )!;
        expect(forcedR.nativeOpening).toBe('keep');
        expect(forcedR.accepted).toEqual(refReinforce.accepted);

        const forcedK = rows.find((r) => r.side === side && r.start === start && r.forcedOpening === 'keep')!;
        expect(forcedK.accepted.length).toBe(0);
      }
    }
  });

  it('confirms Salt Plain has no eligible reserve release at tick 20', () => {
    const salt = runForcedOpeningGame('neon_salt_plain_standard', 15_700_000, 0, 173, 'reinforce');
    expect(salt.missingForcedOption).toBe(true);
    expect(salt.tick20Accepted.length).toBe(0);
  });

  it('produces identical tick-20 reserve-release assignments across 173 and 174 when forced to reinforce on 15700000 seat 0', async () => {
    // Let the runner flush status between the two long, synchronous simulations.
    const yieldToRunner = () => new Promise<void>((resolve) => setImmediate(resolve));
    await yieldToRunner();
    const r173 = runForcedOpeningGame('v3_district', 15_700_000, 0, 173, 'reinforce');
    await yieldToRunner();
    const r174 = runForcedOpeningGame('v3_district', 15_700_000, 0, 174, 'reinforce');
    expect(r173.nativeOpening).toBe('reinforce');
    expect(r174.nativeOpening).toBe('keep');
    expect(r173.tick20Accepted).toEqual(r174.tick20Accepted);
    expect(r173.tick20Accepted.length).toBe(4);
    expect(findFirstDifferingDispatch(r173, r174)).not.toBeNull();
    const renamed = structuredClone(r173);
    for (const dispatch of renamed.dispatches) {
      dispatch.goal = 'changed label';
      dispatch.planId = 'renamed';
    }
    expect(findFirstDifferingDispatch(r173, renamed)).toBeNull();
  }, 120_000);
});
