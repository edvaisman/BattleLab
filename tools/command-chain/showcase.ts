import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { serializeScenario } from '@battlelab/scenario-schema';
import { fieldSetup, demonstrate } from './field.js';
const { values } = parseArgs({
  options: {
    rules: { type: 'boolean' },
    game: { type: 'string', multiple: true },
    first: { type: 'string', default: '17450000' },
    count: { type: 'string', default: '1' },
    save: { type: 'string' },
    limit: { type: 'string' },
  },
});
const first = Number(values.first),
  n = Number(values.count);
const limit = values.limit ? Number(values.limit) : undefined;
assert(Number.isSafeInteger(n) && n > 0 && Number.isSafeInteger(first) && first > 0);
if (values.save) mkdirSync(values.save, { recursive: true });
for (const game of values.game ?? ['challenge', 'peer', 'neon_north_market_peer_40v40', 'mixed']) {
  for (let seed = first; seed < first + n; seed++) {
    assert(/^[a-zA-Z0-9_]+$/.test(game));
    const s = fieldSetup(game, seed, values.rules ? 'command-rules' : 'neural-v2');
    const row = demonstrate(s, limit);
    if (game === 'mixed') assert.equal(row.armies[0].initial + row.armies[1].initial, 5000);
    if (game === 'peer' || game === 'challenge') {
      assert.equal(row.armies[1].initial, 40);
      assert.equal(row.armies[1].stock, 960);
    }
    if (values.save)
      writeFileSync(values.save + '/' + game + '-' + seed + '.battlelab.json', serializeScenario(s));
    console.log(JSON.stringify({ game, ...row }));
  }
}
