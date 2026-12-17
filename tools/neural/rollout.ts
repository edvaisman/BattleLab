/** A persistent JSONL worker for CPU self-play. One model for both sides,
 * two private action streams, and no reuse of the game RNG for sampling. */
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import {
  parseModel,
  predict,
  type Model,
  type Observation,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';

interface Transition {
  tick: number;
  obs: Observation;
  memory: number[];
  logits: number[];
  action: number;
  reward: number;
}
interface Request {
  id: string;
  seed: number;
  sampleSeed: number;
  model: Model;
}
function play({ id, seed, sampleSeed, model }: Request) {
  const setup = loadGame(id);
  assert(setup?.mission?.engine === 'command-v1');
  setup.mission.generals = ['neural-v1', 'neural-v1'];
  setup.seed = seed;
  const weights = parseModel(model);
  const rng = [0, 1].map((i) => new SeededRng('self-play/' + sampleSeed + '/' + i));
  const paths: Transition[][] = [[], []];
  const sample: Sampler = (side, tick, obs, memory) => {
    const result = predict(weights, obs, memory);
    const high = Math.max(...result.logits);
    const exps = result.logits.map((x) => Math.exp(x - high));
    let u = rng[side].next() * exps.reduce((a, b) => a + b, 0);
    let action = 0;
    while (action < exps.length - 1 && (u -= exps[action]) > 0) action++;
    assert(Number.isFinite(u), 'Non-finite action distribution');
    paths[side].push({ tick, obs, memory, logits: result.logits, action, reward: 0 });
    return { ...result, index: action };
  };
  const w = new BattleSimulation(setup, false, undefined, sample);
  const state = w.mission!.current;
  const score = state.score;
  // Public points and remaining active fractions are *training rewards*
  // only, measured after stepping. They are never attached to observations.
  function potential() {
    const points = score.controlTicks;
    const margin = points ? (points[0] - points[1]) / (setup!.mission!.sustain * 20) : 0;
    return 0.65 * margin + 0.45 * (score.present[0] / state.initial[0] - score.present[1] / state.initial[1]);
  }
  let last = 0;
  const limit = setup.mission.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (w.tick % 20 === 0 || w.winnerArmyId >= 0) {
      const next = potential();
      const prize = w.winnerArmyId === 0 ? 1 : w.winnerArmyId === 1 ? -1 : 0;
      const change = next - last + prize;
      const a = paths[0].at(-1),
        b = paths[1].at(-1);
      if (a) a.reward += change;
      if (b) b.reward -= change;
      last = next;
    }
  }
  assert(w.winnerArmyId >= 0 && score.reason, 'Training requires a completed game');
  return { id, seed, paths, ticks: w.tick, winner: w.winnerArmyId, reason: score.reason };
}
for await (const line of createInterface({ input: process.stdin })) {
  console.log(JSON.stringify(play(JSON.parse(line))));
}
