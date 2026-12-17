/** Isolate the frozen network from formation physics, features and plan generation.
 * Times are observations of the machine running this command. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { gzipSync } from 'node:zlib';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  greedy,
  parseModel,
  type Observation,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';

const file = readFileSync('packages/simulation-core/src/v3/neural/weights.json');
const model = parseModel(JSON.parse(file.toString()));
const weights = Object.values(model.layers).reduce((s, a) => s + a.length, 0);
function measure(input: Observation, memory: number[]) {
  const choice = greedy(model, input, memory);
  const iterations = 2000;
  for (let i = 0; i < 200; i++) greedy(model, input, memory);
  const us = [];
  for (let i = 0; i < iterations; i++) {
    const t = performance.now();
    const next = greedy(model, input, memory);
    us.push((performance.now() - t) * 1000);
    assert.equal(next.index, choice.index);
  }
  us.sort((a, b) => a - b);
  return {
    groups: input.groups.length,
    proposals: input.plans.length,
    iterations,
    medianUs: us[iterations / 2],
    p95Us: us[Math.ceil(iterations * 0.95) - 1],
  };
}
const ids = ['neon_salt_plain_standard', 'v3_district', 'v3_crossroads'];
const results = ids.map((id) => {
  const game = loadGame(id)!;
  game.mission!.generals = ['neural-v1', 'fair'];
  const cases: ReturnType<typeof measure>[] = [];
  const sample: Sampler = (_side, _tick, obs, previous) => {
    cases.push(measure(obs, previous));
    return greedy(model, obs, previous);
  };
  const w = new BattleSimulation(game, false, undefined, sample);
  while (!cases.length && w.tick < 120) w.step();
  assert.equal(cases.length, 1);
  return { id, tick: w.tick, people: w.agentCount, ...cases[0] };
});
console.log(
  JSON.stringify(
    {
      node: process.version,
      cpu: cpus()[0].model,
      weights,
      numericBytes: weights * 8,
      jsonBytes: file.length,
      gzipBytes: gzipSync(file).length,
      sha256: createHash('sha256').update(file).digest('hex'),
      results,
    },
    null,
    2,
  ),
);
