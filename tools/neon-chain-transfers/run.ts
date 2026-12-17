import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
const game = loadGame('neon_four_bells_standard')!;
game.seed = 17300000;
game.mission!.generals = ['command-rules', 'fair'];
const council: Council = {
  ...scripted,
  pick(b, slot, duty, units, options, memory) {
    const chosen = scripted.pick(b, slot, duty, units, options, memory);
    if (slot === -1 && b.v.tick > 20)
      console.log(
        JSON.stringify({
          tick: b.v.tick,
          plans: options.map((o) => [o.id, 'transfers' in o ? o.transfers : []]),
          chosen: chosen.index,
        }),
      );
    return chosen;
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, council);
while (w.tick < 720 && w.winnerArmyId < 0) w.step();
console.log(
  JSON.stringify({
    tick: w.tick,
    active: w.mission!.current.generalDecision!.sides[0].chain!.commanders.map((c) => c.members),
  }),
);
