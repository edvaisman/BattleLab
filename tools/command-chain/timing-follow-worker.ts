import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { council, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import { inspect } from './timing-follow.js';
import type { Fixture } from './field-menu.js';
const read = (path: string) => {
  const raw = readFileSync(path);
  return {
    pin: createHash('sha256').update(raw).digest('hex'),
    actor: council(parseBundle(JSON.parse(raw.toString('utf8')))),
  };
};
const { pin: weights, actor: a } = read(process.argv[2]);
const { pin: other, actor: b } = read(process.argv[3]);
for await (const line of createInterface({ input: process.stdin })) {
  const job: Fixture = JSON.parse(line);
  assert.equal(job.id, 'neon_four_bells_standard');
  const trials = {
    interval: inspect(job, a, a, 'none'),
    decision: inspect(job, b, b, 'none'),
    switchGeneral: inspect(job, b, a, 'none'),
    switchCommander: inspect(job, a, b, 'none'),
    once: inspect(job, b, b, 'once'),
    repeat: inspect(job, b, b, 'repeat'),
  };
  console.log(JSON.stringify({ ...job, weights, other, trials }));
}
