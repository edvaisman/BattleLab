import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { play } from './trial.js';
const weights = createHash('sha256').update(readFileSync(process.argv[2])).digest('hex');
assert.equal(weights, '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd');
for await (const line of createInterface({ input: process.stdin })) {
  const j = JSON.parse(line);
  console.log(JSON.stringify({ weights, ...play(j, j.seed % 1000 < 2) }));
}
