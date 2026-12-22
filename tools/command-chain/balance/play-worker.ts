import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { council, parseBundle } from '../../../packages/simulation-core/src/v3/chain/network.js';
import original from '../../../packages/simulation-core/src/v3/chain/weights.json';
import { type Fixture } from '../field-menu.js';
import { teamFor, timingMatch } from '../timing-match.js';

const bytes = readFileSync(process.argv[2]);
const team = process.argv[3];
const weights = createHash('sha256').update(bytes).digest('hex');
const model = parseBundle(JSON.parse(bytes.toString('utf8')));
assert.deepEqual(model.general, parseBundle(original).general);
assert(
  (team === 'released') === (weights === '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd'),
);
const actor = council(model);
for await (const line of createInterface({ input: process.stdin })) {
  const job: Fixture = JSON.parse(line);
  assert(['command-rules', 'neural-v2'].includes(job.rival));
  const verdict = timingMatch(job, teamFor(job, actor, actor));
  console.log(JSON.stringify({ team, weights, ...verdict }));
}
