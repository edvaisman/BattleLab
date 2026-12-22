import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import original from '../../../packages/simulation-core/src/v3/chain/weights.json';
import { parseBundle } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { sample } from './sample.js';
const released = parseBundle(original);
let model = released;
for await (const line of createInterface({ input: process.stdin })) {
  const { job, bundle } = JSON.parse(line);
  if (bundle) {
    model = parseBundle(bundle);
    assert.deepEqual(model.general, released.general, 'General changed');
  }
  console.log(JSON.stringify(sample(job, model, process.argv.includes('--proposals'))));
}
