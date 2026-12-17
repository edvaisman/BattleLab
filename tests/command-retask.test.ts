import { expect, it } from 'vitest';
import { changeCommand, commandEffect } from '../tools/command-chain/retask.js';

const play = (seed: number) => ({
  ...changeCommand({ id: 'peer', seed, candidate: 'command-rules', opponent: 'fair', opening: 'free' }),
  version: 1,
  weights: null,
  v1: '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
});

it('preserves the first choice point, allows a later transfer, and checks the blocked path', () => {
  const r = play(17450000);
  const [a, b] = r.conditions;
  expect(a.normal[0]).toMatchObject({
    tick: 1120,
    chosen: 'reinforce/0',
    alternative: 'protect/1',
    count: 1,
    rank: 2,
  });
  expect(b.normal[0]).toEqual(b.first.attempts[0]);
  expect(b.normal[0]).toEqual(b.all.attempts[0]);
  expect(b.first.game.candidate.transfers).toBeGreaterThan(0);
  expect(b.all.game.candidate.transfers).toBe(0);
  const stats = commandEffect([r]);
  expect(stats.gamesWithoutAttempt).toBe(0);
  expect(stats.laterTransferAfterDelay).toBe(1);
  expect(stats.all.effect.changed).toBe(2);
  expect(stats.all.effect.winnerChanged).toBe(0);
  b.first.attempts[0].before = '';
  expect(() => commandEffect([r])).toThrow(/different world/);
}, 120000);

it('requires identical games in all arms if no transfer was attempted', () => {
  const r = play(17450001);
  expect(commandEffect([r]).gamesWithoutAttempt).toBe(1);
  const [a] = r.conditions;
  expect(a.normal).toHaveLength(0);
  expect(a.first.game).toEqual(r.games[0]);
  expect(a.all.game).toEqual(r.games[0]);
  a.all.game.digest = 'replaced';
  expect(() => commandEffect([r])).toThrow(/inactive intervention/);
}, 120000);
