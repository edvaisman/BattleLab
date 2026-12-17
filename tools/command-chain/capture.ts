/** Record exactly what enters and leaves the two actors, before any action is
 * applied. This adapter runs offline and never reads an opponent's roster. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import { council, initial, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Observation } from '../../packages/simulation-core/src/v3/neural/network.js';
import { fieldSetup } from './field.js';

export type Sample = {
  side: number;
  tick: number;
  slot: number;
  obs: Observation;
  prior: number[];
  memory: number[];
  scores: number[];
  selected: number;
};

export function capture(file: unknown, id: string, seed: number, horizon: number) {
  const model = parseBundle(file);
  const policy = council(model);
  const samples: Sample[] = [];
  const last = new Map<string, number[]>();
  const observer: Council = {
    fingerprint: policy.fingerprint,
    pick(b, slot, duty, units, proposals, previous) {
      const inputs = observe(b, slot, duty, units, proposals);
      const prior = previous ?? initial(slot);
      const turn = b.v.side + '/' + slot;
      assert.deepEqual(prior, last.get(turn) ?? initial(slot), 'Memory changed outside a decision');
      const { memory, logits, index } = policy.pick(b, slot, duty, units, proposals, prior);
      assert(memory && logits.length === proposals.length && logits.length >= 2);
      assert.equal(index, logits.indexOf(Math.max(...logits)));
      last.set(turn, memory.slice());
      samples.push({
        side: b.v.side,
        tick: b.v.tick,
        slot,
        obs: inputs,
        prior: prior.slice(),
        memory: memory.slice(),
        scores: logits.slice(),
        selected: index,
      });
      return { memory, logits, index };
    },
  };
  const game = fieldSetup(id, seed, 'command-rules');
  const w = new BattleSimulation(game, false, undefined, undefined, observer);
  while (w.tick < horizon && w.winnerArmyId < 0) w.step();
  return { id, seed, end: w.tick, people: w.agentCount, digest: w.getStateDigest(), samples };
}
