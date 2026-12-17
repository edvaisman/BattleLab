/** Development probe for the Four Bells assignment in #105. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { greedy, parseModel, type Sampler } from '../../packages/simulation-core/src/v3/neural/network.js';
import raw from '../../packages/simulation-core/src/v3/neural/weights.json';

const actor = parseModel(raw);
for (const id of ['neon_four_bells_standard', 'neon_four_bells_mirrored']) {
  for (const seat of [0, 1] as const) {
    const game = loadGame(id)!;
    game.seed = 15_300_000;
    game.mission!.generals = ['fair', 'fair'];
    game.mission!.generals[seat] = 'neural-v1';
    let choices = 0,
      reviews = 0,
      accepted = 0;
    const probe: Sampler = (side, tick, input, previous, plans) => {
      assert.equal(side, seat);
      const decision = greedy(actor, input, previous);
      if (++choices === 1)
        console.log(
          JSON.stringify({ id, seat, tick, plans, logits: decision.logits, selected: plans[decision.index] }),
        );
      return decision;
    };
    const world = new BattleSimulation(game, false, undefined, probe);
    while (world.winnerArmyId < 0 && world.tick < game.mission!.seconds * 20) {
      world.step();
      const r = world.mission!.current.generalDecision?.sides[seat];
      if (r?.lastReviewTick !== world.tick) continue;
      assert(!r.neuralFallback);
      reviews++;
      accepted += r.recipients.filter((o) => o.accepted).length;
    }
    assert(world.winnerArmyId >= 0);
    console.log(JSON.stringify({ id, seat, reviews, choices, accepted, winner: world.winnerArmyId }));
  }
}
