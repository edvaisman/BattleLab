/** Development starter for the direct comparison after an identical opening. */
import assert from 'node:assert/strict';
import { playPair } from '../neural/match.js';

const pair = playPair('neon_long_orchard_wooded', 15_600_000, 'neural-v1', 'release-only');
for (const game of pair.games) {
  assert.equal(game.opening, 'reinforce');
  assert(game.opponent.accepted > 0);
  const { side, tick, winner, points, digest, candidate, opponent } = game;
  console.log(
    JSON.stringify({
      side,
      tick,
      winner,
      points,
      digest,
      neuralOrders: candidate.accepted,
      openingOnlyOrders: opponent.accepted,
    }),
  );
}
