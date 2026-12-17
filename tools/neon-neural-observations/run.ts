/** Development probe for the actual inputs to the recurrent policy. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { greedy, parseModel, type Sampler } from '../../packages/simulation-core/src/v3/neural/network.js';
import weights from '../../packages/simulation-core/src/v3/neural/weights.json';

const model = parseModel(weights);
function capture(received?: number) {
  const setup = loadGame('neon_salt_plain_standard')!;
  setup.seed = 15000000;
  setup.mission!.generals = ['neural-v1', 'fair'];
  const records: unknown[] = [];
  const sampler: Sampler = (side, tick, input, memory, plans) => {
    const selected = greedy(model, input, memory);
    records.push({
      side,
      tick,
      plans,
      features: digestState(input),
      logits: digestState(selected.logits),
      state: digestState(selected.memory),
    });
    return selected;
  };
  const world = new BattleSimulation(setup, false, undefined, sampler);
  if (received)
    world.mission!.current.pendingReports[0] = {
      army: 0,
      source: 0,
      post: 0,
      tick: 0,
      received,
      x: 4,
      z: 8,
      front: { x: 4, z: 8, span: 15, facing: 0, engaged: false },
    };
  while (world.tick < 20) world.step();
  assert.equal(records.length, 1);
  return records[0];
}
const clean = capture(),
  pending = capture(21),
  delivered = capture(20);
assert.deepEqual(clean, pending);
assert.notDeepEqual(clean, delivered);
console.log({ clean, pending, delivered });
