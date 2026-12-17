import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
const game = loadGame('v3_ridge')!;
game.seed = 17700000;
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
          formations: units.map((u) => [u.index, u.role, u.drill, u.mounted, u.shield, u.supplies]),
          plans: options.map((o) =>
            'orders' in o ? [o.id, o.orders.map((a) => [a.groupId, a.method, a.task])] : null,
          ),
          selected: result.index,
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
