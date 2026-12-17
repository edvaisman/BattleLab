/** Gemini Neon starter. See the matching PR for development seeds and tests. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

const game = loadGame('v3_district')!;
game.seed = 16800000;
game.mission!.generals = ['command-rules', 'fair'];
let seen = 0;
const spy: Council = {
  ...scripted,
  pick(b, slot, duty, units, options, h) {
    const r = scripted.pick(b, slot, duty, units, options, h);
    if (slot >= 0 && options.some((o) => o.id === 'spread') && options.some((o) => o.id === 'combine')) {
      seen++;
      console.log(
        JSON.stringify({
          tick: b.v.tick,
          side: b.v.side,
          slot,
          duty,
          ids: units.map((u) => u.id),
          roles: units.map((u) => u.role),
          menu: options.map((o) => o.id),
          pick: options[r.index].id,
          signature: digestState(options),
        }),
      );
    }
    return r;
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, spy);
while (w.tick < 520) w.step();
assert(seen > 0);
