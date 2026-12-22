/** One actor loaded per process. Each request uses a fresh simulation. */
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { council, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import original from '../../packages/simulation-core/src/v3/chain/weights.json';
import { menu, type Fixture } from './field-menu.js';

import { matchField } from './field-race.js';

const bytes = readFileSync(process.argv[2]);
const model = parseBundle(JSON.parse(bytes.toString('utf8')));
const deployed = parseBundle(original);
assert.deepEqual(model.general, deployed.general, 'Changed General');
for (const layer of ['group', 'groupGate', 'plan', 'planGate', 'input', 'recurrent'] as const)
  assert.deepEqual(model.commander[layer], deployed.commander[layer], 'Changed commander encoder');
const actor = council(model);
const weights = createHash('sha256').update(bytes).digest('hex');
for await (const line of createInterface({ input: process.stdin })) {
  const job: Fixture = JSON.parse(line);
  const player = process.argv[3];
  assert(
    player === undefined ||
      player === 'released' ||
      player === 'rules' ||
      player === 'learn' ||
      player === 'once',
  );
  const row = player ? matchField(job, actor, player) : menu(job, actor);
  console.log(JSON.stringify({ ...row, weights }));
}
