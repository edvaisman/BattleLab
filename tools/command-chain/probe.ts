import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BattleSimulation } from '@battlelab/simulation-core';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { fieldSetup } from './field.js';
import { withProbes } from './influence.js';

const { values } = parseArgs({
  options: {
    weights: { type: 'string' },
    game: { type: 'string', multiple: true },
    first: { type: 'string', default: '17470000' },
    count: { type: 'string', default: '2' },
    limit: { type: 'string' },
  },
});
assert(values.weights);
const data = readFileSync(values.weights);
const actor = council(JSON.parse(data.toString('utf8')));
const weights = createHash('sha256').update(data).digest('hex');
const first = Number(values.first),
  count = Number(values.count),
  limit = values.limit ? Number(values.limit) : Infinity;
assert(Number.isSafeInteger(first) && first > 0 && Number.isSafeInteger(count) && count > 0 && limit >= 20);
for (const game of values.game ?? [
  'neon_salt_plain_standard',
  'v3_court',
  'neon_four_bells_standard',
  'v3_district',
  'challenge',
  'mixed',
]) {
  for (let seed = first; seed < first + count; seed++) {
    const setup = fieldSetup(game, seed, 'command-rules');
    const { results, observer } = withProbes(actor);
    const w = new BattleSimulation(setup, false, undefined, undefined, observer);
    while (w.tick < limit && w.winnerArmyId < 0) w.step();
    console.log(JSON.stringify({ game, seed, weights, tick: w.tick, winner: w.winnerArmyId, ...results }));
  }
}
