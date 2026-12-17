import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { contrast, type World } from './contrast.js';
const data = readFileSync(process.argv[2]);
const reference = createHash('sha256').update(data).digest('hex');
const actor = council(JSON.parse(data.toString('utf8')));
for await (const line of createInterface({ input: process.stdin })) {
  const job: World = JSON.parse(line);
  assert(Number.isSafeInteger(job.seed) && job.seed >= 9000000 && job.seed < 9100000);
  assert(job.seat === 0 || job.seat === 1);
  console.log(JSON.stringify({ reference, ...contrast(job, actor) }));
}
