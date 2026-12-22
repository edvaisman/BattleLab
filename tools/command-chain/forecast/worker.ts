/** One verified model service per offline worker. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { compile, MINIMUM } from './value.js';
import { trial } from './trial.js';
import type { Fixture } from '../field-menu.js';

const [path, player] = process.argv.slice(2);
const raw = readFileSync(path);
const weights = createHash('sha256').update(raw).digest('hex');
const lock = JSON.parse(readFileSync('benchmarks/v3/chain/field-credit/forecast/checkpoint.json', 'utf8'));
assert.equal(lock.threshold, MINIMUM);
assert(weights === lock.sha256 && lock.dtype === 'float32-le');
const estimate = compile(lock.width, raw, weights);
assert(player === 'learn' || player === 'once' || player === 'rules' || player === 'released');
for await (const line of createInterface({ input: process.stdin })) {
  const job: Fixture = JSON.parse(line);
  console.log(JSON.stringify({ ...trial(job, player, estimate), weights }));
}
