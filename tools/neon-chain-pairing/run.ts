/** Gemini Neon starter. Use only the development worlds on the matching PR. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
const game = loadGame('neon_salt_plain_standard')!;
game.seed = 17000000;
game.mission!.generals = ['command-rules', 'command-rules'];
let offered = 0;
const spy: Council = {
  ...scripted,
  pick(b, slot, duty, units, options, h) {
    const result = scripted.pick(b, slot, duty, units, options, h);
    const choice = options.find((p) => p.id === 'combine');
    if (slot >= 0 && choice && 'orders' in choice) {
      offered++;
      console.log(
        JSON.stringify({
          tick: b.v.tick,
          side: b.v.side,
          slot,
          duty,
          chosen: options[result.index].id,
          pairs: choice.orders.map((o) => [
            o.groupId,
            o.method,
            units.find((u) => u.index === o.partner)?.id ?? null,
          ]),
        }),
      );
    }
    return result;
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, spy);
while (w.tick < 120) w.step();
assert(offered > 0);
