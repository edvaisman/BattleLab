import assert from 'node:assert/strict';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { playMatch } from '../neural/match.js';

/** Countercheck the assignment of a result to the proper player. Changing
 * the candidate seat and changing list order are independent operations. */
export function runControl(id: string, seed: number) {
  const original = loadGame(id);
  assert(original?.mission?.scoring === 'cumulative');
  assert(Number.isInteger(seed) && seed >= 10000000 && seed < 20000000, 'Use a development seed');
  original.seed = seed;
  const reverse = structuredClone(original);
  reverse.formations.sort((a, b) => b.armyId - a.armyId);
  assert.notDeepEqual(original.formations, reverse.formations);
  const games = ([0, 1] as const).map((side) => {
    const run = (s: typeof original) => playMatch(s, side, 'neural-v1', 'fair');
    const a = run(original),
      b = run(reverse);
    // Digests include the roster listing itself. Retain both for replay.
    const result = (g: typeof a) => ({
      side: g.side,
      tick: g.tick,
      points: g.points,
      winner: g.winner,
      reason: g.reason,
      candidate: g.candidate,
      opponent: g.opponent,
    });
    return { normal: a, reordered: b, same: JSON.stringify(result(a)) === JSON.stringify(result(b)) };
  });
  return { id, seed, games };
}
