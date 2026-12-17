import { describe, expect, it } from 'vitest';
import {
  getDuelWeightsSha256,
  runDuelPairs,
  runNoReserveNegativeControl,
  summarizeDuelPairs,
  traceDuelMatch,
  verifyOpeningMatchAgainstSelfPlay,
  verifyDuelPair,
} from '../tools/neon-neural-duel/study.js';

const EXPECTED_WEIGHTS_SHA256 = '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90';

describe('PR #111: neural-v1 vs release-only head-to-head duel', () => {
  it('pins the frozen update-40 weights.json SHA-256 hash', () => {
    expect(getDuelWeightsSha256()).toBe(EXPECTED_WEIGHTS_SHA256);
  });

  it('negative control: no-reserve Salt Plain forces release-only to keep with 0 accepted orders', () => {
    const neg = runNoReserveNegativeControl(15_600_000);
    expect(neg.matchesPlayMatchDigest).toBe(true);
    expect(neg.seat0Reserves).toBe(0);
    expect(neg.seat1Reserves).toBe(0);
    expect(neg.seat1ReleaseOnlyTick20Plan).toBe('keep');
    expect(neg.seat1ReleaseOnlyAcceptedTotal).toBe(0);
  });

  it('matches playMatch state digests and tick-20 openings against release-only self-play on Long Orchard 15600000', () => {
    const check = verifyOpeningMatchAgainstSelfPlay('neon_long_orchard_wooded', 15_600_000);
    expect(check.allMatchPlayMatchDigest).toBe(true);
    expect(check.seat0OpeningMatched).toBe(true);
    expect(check.seat1OpeningMatched).toBe(true);
    expect(check.seat0Tick20Plan).toBe('reinforce');
    expect(check.seat1Tick20Plan).toBe('reinforce');
    expect(check.seat0Tick20Accepted).toBeGreaterThan(0);
    expect(check.seat1Tick20Accepted).toBeGreaterThan(0);
  });

  it('reproduces Long Orchard 15600000 where Neural on seat 0 issues more orders yet loses despite leading in points', () => {
    const pairs = runDuelPairs('neon_long_orchard_wooded', 15_600_000, 1);
    const summary = summarizeDuelPairs('neon_long_orchard_wooded', pairs);
    expect(summary.totalGames).toBe(2);
    const seat0Game = summary.rows.find((r) => r.neuralSeat === 0)!;
    expect(seat0Game.winner).toBe(1);
    expect(seat0Game.outcome).toBe('release-only');
    expect(seat0Game.neuralAccepted).toBe(8);
    expect(seat0Game.releaseAccepted).toBe(1);
    expect(seat0Game.neuralPointDiff).toBeGreaterThan(0);

    const [trace, otherSeat] = verifyDuelPair(pairs[0]);
    expect(otherSeat.matchesPlayMatchDigest).toBe(true);
    const withDraw = structuredClone(pairs);
    withDraw[0].games[0].winner = 2;
    expect(summarizeDuelPairs('neon_long_orchard_wooded', withDraw)).toMatchObject({
      draws: 1,
      pairsWithDraw: 1,
      splits: 0,
    });
    expect(trace.matchesPlayMatchDigest).toBe(true);
    expect(trace.sides[0].subsequentAcceptedCount).toBe(7);
    expect(trace.sides[1].subsequentAcceptedCount).toBe(0);
  });
});

it('rejects unrelated seeds, empty studies and invalid seats before starting a game', () => {
  expect(() => runDuelPairs('v3_district', 15600011, 2)).toThrow();
  expect(() => runDuelPairs('v3_district', 15600000, 0)).toThrow();
  expect(() => traceDuelMatch('v3_district', 20000000, 0)).toThrow();
  expect(() => traceDuelMatch('v3_district', 15600000, 2 as 0)).toThrow();
});
