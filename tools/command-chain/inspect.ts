/** Cross-check live hierarchies using standalone checks from #116–118.
 * Only run the catalog smoke after freezing selection. It includes unseen boards. */
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { catalog } from '../../apps/web/src/battleSetup.js';
import { audit } from './verify.js';
const { values } = parseArgs({
  options: {
    catalog: { type: 'boolean' },
    manual: { type: 'boolean' },
    rules: { type: 'boolean' },
    both: { type: 'boolean' },
    game: { type: 'string', multiple: true },
    first: { type: 'string', default: '16920000' },
    count: { type: 'string', default: '1' },
  },
});
const first = Number(values.first),
  count = Number(values.count);
assert(Number.isSafeInteger(first) && first > 0 && Number.isSafeInteger(count) && count > 0);
assert(!values.catalog || !values.game);
const games = values.catalog
  ? catalog.filter((item) => item.section !== 'Classic').map((item) => item.id)
  : (values.game ?? [
      'neon_salt_plain_standard',
      'neon_four_bells_standard',
      'neon_lantern_relay',
      'neon_league_games',
      'neon_north_market_peer_40v40',
      'v3_court',
      'v3_relay',
      'v3_bellstone',
      'v3_ridge',
      'v3_district',
    ]);
const target = values.rules ? 'command-rules' : 'neural-v2';
const opponent = values.both ? target : 'command-rules';
for (const id of games)
  for (let i = first; i < first + count; i++) {
    for (const seat of target === opponent ? [0] : [0, 1]) {
      const report = audit(id, i, seat === 0 ? [target, opponent] : [opponent, target], {
        limit: values.catalog ? 121 : undefined,
        manual: values.manual,
      });
      console.log(JSON.stringify(report));
    }
  }
