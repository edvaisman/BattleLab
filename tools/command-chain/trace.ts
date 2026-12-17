import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { scripted } from '../../packages/simulation-core/src/v3/chain/review.js';
import { effects } from './effects.js';

const { values } = parseArgs({
  options: {
    weights: { type: 'string' },
    game: { type: 'string', multiple: true },
    first: { type: 'string', default: '16600000' },
    count: { type: 'string', default: '1' },
  },
});
const policy = values.weights ? council(JSON.parse(readFileSync(values.weights, 'utf8'))) : scripted;
for (const id of values.game ?? [
  'neon_salt_plain_standard',
  'neon_north_market_peer_40v40',
  'v3_court',
  'neon_league_games',
  'v3_bellstone',
]) {
  for (let i = 0; i < Number(values.count); i++)
    for (const seat of [0, 1] as const) {
      const run = effects(id, Number(values.first) + i, seat, policy);
      console.log(JSON.stringify(run));
    }
}
