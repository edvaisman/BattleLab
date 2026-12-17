/** Gemini Neon starter. See the matching PR for development seeds and tests. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';

const game = loadGame('v3_district')!;
game.seed = 16700000;
game.mission!.generals = ['command-rules', 'command-rules'];
const snapshots: string[] = [];
const spy: Council = {
  ...scripted,
  pick(b, slot, duty, units, options, h) {
    const obs = observe(b, slot, duty, units, options);
    const hash = digestState(obs);
    const row = {
      tick: b.v.tick,
      side: b.v.side,
      slot,
      duty,
      formations: obs.groups.length,
      menu: options.map((o) => o.id),
      hash,
    };
    snapshots.push(hash);
    console.log(JSON.stringify(row));
    return scripted.pick(b, slot, duty, units, options, h);
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, spy);
while (w.tick < 120) w.step();
assert(snapshots.length > 2);
