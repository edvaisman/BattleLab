import { describe, expect, it } from 'vitest';
import { loadGame } from '../apps/web/src/battleSetup.js';
import {
  getWeightsFingerprint,
  makeNegativeControl,
  makePositiveControl,
  reverseTeamBlocks,
  runControl,
  traceDivergence,
} from '../tools/neon-neural-transfer/control.js';

describe('neon neural transfer & roster-order control (#100)', () => {
  it('separates candidate seat from team listing and excludes the main test split', () => {
    expect(() => runControl('neon_salt_plain_standard', 20_000_000)).toThrow(/development/);
    expect(() => runControl('neon_salt_plain_standard', 14_999_999)).toThrow(/development/);

    const weights = getWeightsFingerprint();
    expect(weights.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(weights.bytes).toBeGreaterThan(0);

    const result = runControl('neon_salt_plain_standard', 15_000_000);
    expect(result.weightsHash).toBe(weights.sha256);
    expect(result.games.map((g) => g.normal.side)).toEqual([0, 1]);
    for (const pair of result.games) {
      expect(pair.normal.digest).not.toBe(pair.reordered.digest);
      expect(pair.normal.candidate.reviews).toBeGreaterThan(0);
      expect(pair.normal.opponent.reviews).toBeGreaterThan(0);
      expect(pair.same).toBe(true);
      expect(pair.timingChanged).toBe(false);
      expect(pair.scoreChanged).toBe(false);
      expect(pair.winnerChanged).toBe(false);
    }
  });

  it('reverses team blocks without changing within-side formation order', () => {
    const game = loadGame('neon_reed_crossing')!;
    const rev = reverseTeamBlocks(game);
    expect(rev.formations.slice(0, 3).every((f) => f.armyId === 1)).toBe(true);
    expect(rev.formations.slice(3).every((f) => f.armyId === 0)).toBe(true);
    expect(rev.formations.filter((f) => f.armyId === 0).map((f) => f.id)).toEqual(
      game.formations.filter((f) => f.armyId === 0).map((f) => f.id),
    );
    expect(rev.formations.filter((f) => f.armyId === 1).map((f) => f.id)).toEqual(
      game.formations.filter((f) => f.armyId === 1).map((f) => f.id),
    );
  });

  it('validates negative (literal duplicate) and positive (legal changed setup) controls', () => {
    const game = loadGame('neon_reed_crossing')!;
    game.seed = 15_000_000;

    const neg = traceDivergence(game, makeNegativeControl(game), ['neural-v1', 'fair'], {
      id: 'neon_reed_crossing',
      seed: 15_000_000,
      matchup: 'neural-vs-fair',
    });
    expect(neg.earliest).toBeNull();
    expect(neg.outcome.nullFinding).toBe(true);
    expect(neg.outcome.normal.digest).toBe(neg.outcome.reordered.digest);

    const pos = traceDivergence(game, makePositiveControl(game), ['neural-v1', 'fair'], {
      id: 'neon_reed_crossing',
      seed: 15_000_000,
      matchup: 'neural-vs-fair',
    });
    expect(pos.earliest).not.toBeNull();
    expect(pos.outcome.nullFinding).toBe(false);
  });

  it('proves Reed Crossing seed 15000000 diverges before any differing accepted order', () => {
    const fairResult = runControl('neon_reed_crossing', 15_000_000, 'fair-vs-fair');
    expect(fairResult.games[0].normal.tick).toBe(2947);
    expect(fairResult.games[0].reordered.tick).toBe(2936);
    expect(fairResult.games[0].winnerChanged).toBe(false);

    const game = loadGame('neon_reed_crossing')!;
    game.seed = 15_000_000;
    const trace = traceDivergence(game, reverseTeamBlocks(game), ['fair', 'fair'], {
      id: 'neon_reed_crossing',
      seed: 15_000_000,
      matchup: 'fair-vs-fair',
    });
    expect(trace.earliest).not.toBeNull();
    expect(trace.earliest!.stage).toBe('fieldSight');
    expect(trace.earliest!.tick).toBe(352);
    expect(trace.firstByStage.presence?.tick).toBe(396);
    expect(trace.firstByStage.publicPoints?.tick).toBe(537);
    expect(trace.precedesAcceptedOrder).toBe(true);
    expect(trace.firstByStage.acceptedJob?.tick).toBe(1220);
    expect(trace.outcome.normal.acceptedOrders).toBe(9);
    expect(trace.outcome.reordered.acceptedOrders).toBe(8);
    if (trace.firstByStage.acceptedJob) {
      expect(trace.earliest!.tick).toBeLessThan(trace.firstByStage.acceptedJob.tick);
    }
  });
});
