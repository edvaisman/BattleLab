import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { council } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { experiment } from './experiment.js';

const raw = readFileSync(process.argv[2]);
const weights = createHash('sha256').update(raw).digest('hex');
const actor = council(JSON.parse(raw.toString('utf8')));
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify({ weights, ...experiment(JSON.parse(line), actor) }));
}
