import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { council } from '../../packages/simulation-core/src/v3/chain/network.js';
import { changeCommand, type Shift } from './retask.js';

const { values } = parseArgs({ options: { weights: { type: 'string' } } });
const bytes = values.weights ? readFileSync(values.weights) : undefined;
const actor = bytes ? council(JSON.parse(bytes.toString('utf-8'))) : undefined;
const weights = bytes ? createHash('sha256').update(bytes).digest('hex') : null;
const v1 = createHash('sha256')
  .update(readFileSync('packages/simulation-core/src/v3/neural/weights.json'))
  .digest('hex');
for await (const line of createInterface({ input: process.stdin })) {
  const result: Shift = { version: 1, weights, v1, ...changeCommand(JSON.parse(line), actor) };
  console.log(JSON.stringify(result));
}
