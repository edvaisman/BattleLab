import { describe, expect, it } from 'vitest';
import {
  buildOpponentTapeScenario,
  checkMatchedOpponentTapeGuard,
  getOpeningsWeightsSha256,
  OPENING_TAPES,
  verifyOpponentTapeExecution,
  verifyPortabilityRoundTrip,
} from '../tools/neon-neural-openings/study.js';

describe('PR #109 Fair vs Neural against matching opponent openings', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getOpeningsWeightsSha256()).toBe(
      '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    );
  });

  it('verifies opponent reserve delivery, join locks, posts, and tick-121 hand-back on both seats', () => {
    for (const seat of [0, 1] as const) {
      for (const tapeId of OPENING_TAPES) {
        const chk = verifyOpponentTapeExecution(15_450_000, seat, tapeId);
        expect(chk.deliveredAt121).toBe(tapeId === 'none' ? 0 : 8);
        expect(chk.allReleasedDuringLock).toBe(true);
        expect(chk.allJoinLockedThrough120).toBe(true);
        expect(chk.allReleasedAt121).toBe(true);
        expect(chk.postsMatchedAtTick20).toBe(true);
      }
    }
  }, 30_000);

  it('catches a mutated opponent tape with the comparison guard', () => {
    const fair = buildOpponentTapeScenario(15_450_000, 0, 'spread-abcd', 'fair').scenario;
    const neural = buildOpponentTapeScenario(15_450_000, 0, 'spread-abcd', 'neural-v1').scenario;
    expect(checkMatchedOpponentTapeGuard(fair, neural).matched).toBe(true);

    const mutated = structuredClone(neural);
    mutated.mission!.orders[0].order = 'plaza-d';
    const check = checkMatchedOpponentTapeGuard(fair, mutated);
    expect(check.matched).toBe(false);
    expect(check.reason).toContain('tape');
  });

  it('preserves exact state digest across JSON serialization portability round-trip', () => {
    const res = verifyPortabilityRoundTrip(15_450_000, 0, 'spread-abcd');
    expect(res.portableDigestMatches).toBe(true);
  }, 45_000);
});
