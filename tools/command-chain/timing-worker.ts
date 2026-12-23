import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { type Fixture } from './field-menu.js';
import { teamFor, timingMatch } from './timing-match.js';

const load = (path: string) => {
  const bytes = readFileSync(path);
  return {
    actor: council(JSON.parse(bytes.toString('utf8'))),
    pin: createHash('sha256').update(bytes).digest('hex'),
  };
};
const general = load(process.argv[2]),
  commander = load(process.argv[3]);
const team = process.argv[4];
assert(['released', 'interval', 'decision', 'switchGeneral', 'switchCommander'].includes(team));
for await (const line of createInterface({ input: process.stdin })) {
  const job: Fixture = JSON.parse(line);
  const verdict = timingMatch(job, teamFor(job, general.actor, commander.actor));
  console.log(JSON.stringify({ team, weights: general.pin, commander: commander.pin, ...verdict }));
}
