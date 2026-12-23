import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { collect } from './collect.js';

const weights = createHash('sha256').update(readFileSync(process.argv[2])).digest('hex');
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify({ weights, ...collect(JSON.parse(line)) }));
}
