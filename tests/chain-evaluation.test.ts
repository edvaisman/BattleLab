import { describe, expect, it } from 'vitest';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { playMatch } from '../tools/neural/match.js';
import { duel, match, type Contest } from '../tools/command-chain/duel.js';
import type { Row } from '../tools/command-chain/bench.js';
import { difference, summarize } from '../tools/command-chain/results.js';
import type { Council } from '../packages/simulation-core/src/v3/chain/review.js';

const game: Contest = {
  id: 'neon_long_orchard_clearing',
  candidate: 'neural-v1',
  opponent: 'fair',
  opening: 'release',
  seed: 16400000,
};
describe('Measuring actual outcomes after a common opening', () => {
  it('matches the deployed v1 handoff through the final tick and rejects missing releases', () => {
    const s = loadGame(game.id)!;
    s.seed = game.seed;
    const previous = playMatch(s, 0, 'neural-v1', 'fair-after-release');
    const now = match(game, 0);
    expect(now.common).toBe(previous.commonOpening);
    expect(now.digest).toBe(previous.digest);
    expect(now.winner).toBe(previous.winner);
    expect(now.points).toEqual(previous.points);
    expect(() => match({ ...game, id: 'neon_salt_plain_standard' }, 0)).toThrow();
  });
  it('observes the common opening, real receipts and the final tick without altering play', () => {
    const trial: Contest = { ...game, candidate: 'command-rules' };
    const bare = match(trial, 1);
    let steps = 0;
    let opening = '';
    let mode = '';
    let accepted = 0;
    const sampled = match(trial, 1, undefined, undefined, (w) => {
      steps++;
      if (w.tick === 20) opening = w.getStateDigest();
      if (w.tick < 120 || w.tick % 100 !== 20) return;
      const memory = w.mission!.current.generalDecision!.sides[1];
      mode = memory.mode;
      accepted += memory.recipients.filter((v) => v.accepted).length;
    });
    expect(sampled).toEqual(bare);
    expect(steps).toBe(bare.tick);
    expect(opening).toBe(bare.common);
    expect(mode).toBe('command-rules');
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBe(bare.candidate.orders);
  });
  it('checks the whole pair and refuses mismatched initial conditions or damaged scoring', () => {
    const row: Row = {
      version: 1,
      v1: '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
      weights: null,
      ...duel(game),
    };
    const before = summarize([row]);
    expect(before.wins + before.losses + before.draws).toBe(2);
    expect(difference([row], [row])).toMatchObject({ changed: 0, delta: 0, interval95: [0, 0] });
    const changed = structuredClone(row);
    changed.games[0].common = 'other';
    expect(() => summarize([changed])).toThrow();
    changed.games[1].common = 'other';
    expect(() => difference([changed], [row])).toThrow();
    const bad = structuredClone(row);
    bad.games[0].candidate.scoring = 999;
    expect(() => summarize([bad])).toThrow();
    expect(() => summarize([row, row])).toThrow();
  });
  it.each(['general', 'commanders', 'both'] as const)(
    'only calls the relevant candidate networks for %s',
    (candidate) => {
      const calls = new Set<string>();
      const observer: Council = {
        fingerprint: 'fixture',
        pick(b, slot, _duty, _units, options) {
          calls.add(b.v.side + '/' + (slot < 0 ? 'general' : 'commanders'));
          return { index: 0, logits: options.map(() => 0) };
        },
      };
      const trial: Contest = {
        ...game,
        candidate,
        opponent: 'command-rules',
        opening: 'free',
        id: 'neon_salt_plain_standard',
      };
      expect(() => match(trial, 1)).toThrow(/Supply/);
      const played = match(trial, 1, observer);
      expect(calls).toEqual(
        new Set(candidate === 'both' ? ['1/general', '1/commanders'] : ['1/' + candidate]),
      );
      expect(played.candidate.generalChoices).toBeGreaterThan(0);
      expect(played.candidate.commanderChoices).toBeGreaterThan(0);
      expect(played.opponent.orders).toBeGreaterThan(0);
    },
  );
});
