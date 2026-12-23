/** Twelve schedule-order checks on dedicated worlds. Uses the unmodified player. */
import assert from 'node:assert/strict';
import { FIELD_RULES } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { listing } from '../profiles/listing.js';

for (const id of [
  'neon_salt_plain_standard',
  'neon_north_market_peer_40v40',
  'neon_four_bells_standard',
  'v3_district',
  'v3_contested_ridge',
  'v4_wooded_valley',
]) {
  for (const seat of [0, 1]) {
    const game = loadGame(id);
    assert(game?.mission?.engine === 'command-v1');
    const field = !!game.mission.commandRules;
    if (field) game.mission.commandRules = FIELD_RULES;
    game.seed = 19990500;
    game.mission.generals = ['neural-v2', 'neural-v2'];
    game.mission.generals[1 - seat] = field ? 'daring-v1' : 'command-rules';
    const observed = listing(game);
    assert.deepEqual(observed.first, {});
    const [{ tick, winner, points }, b] = observed.result;
    assert(winner >= 0 && b.tick === tick && b.winner === winner);
    assert.deepEqual(b.points, points);
    console.log(JSON.stringify(observed));
  }
}
