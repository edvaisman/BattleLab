/** Find the first development seed where the GRU changes an accepted order.
 * Compare the regular deployed path with the offline reset-memory control. */
import assert from 'node:assert/strict';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { playMatch } from '../neural/match.js';

const setup = loadGame('neon_salt_plain_standard')!;
const from = process.argv.includes('--scan') ? 15_200_000 : 15_200_030;
let games = 0;
search: for (let seed = from; seed < 15_200_032; seed++) {
  setup.seed = seed;
  for (const side of [0, 1] as const) {
    const carried = playMatch(setup, side, 'neural-v1', 'fair');
    const reset = playMatch(setup, side, 'zero-memory', 'fair');
    assert.equal(carried.opening, reset.opening);
    games += 2;
    if (carried.orders !== reset.orders) {
      console.log(JSON.stringify({ seed, side, carried, reset }));
      break search;
    }
  }
}
console.log('Completed', games, 'games. Keep the first discrepancy as an illustration only.');
