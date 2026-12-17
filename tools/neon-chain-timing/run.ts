import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
const game = loadGame('neon_lantern_relay')!;
game.seed = 17600000;
game.mission!.generals = ['command-rules', 'fair'];
const council: Council = {
  ...scripted,
  pick(b, slot, duty, units, options, memory) {
    const result = scripted.pick(b, slot, duty, units, options, memory);
    if (slot >= 0)
      console.log(
        JSON.stringify({
          tick: b.v.tick,
          slot,
          duty,
          formations: units.map((u) => [u.index, u.role, u.drill, u.x, u.z, u.pace]),
          plan: options[result.index],
        }),
      );
    return result;
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, council);
while (w.tick < 120 && w.winnerArmyId < 0) w.step();
console.log(
  JSON.stringify({ tick: w.tick, receipts: w.mission!.current.generalDecision!.sides[0].recipients.length }),
);
