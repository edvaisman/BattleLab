/** Offline starter. The actor pair is frozen. Only the normal call controls
 * play. A comparison on the same input has no effect on later memories. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { guided, guidedSHA } from '../command-chain/guided.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';

const game = loadGame('v3_district')!;
game.seed = 17800000;
game.mission!.generals = ['command-rules', 'fair'];
const policy = guided();
const decisions: unknown[] = [];
const live: Council = {
  fingerprint: policy.fingerprint,
  pick(b, slot, duty, units, options, previous) {
    assert.equal(b.v.side, 0);
    const normal = policy.pick(b, slot, duty, units, options, previous);
    const fresh = policy.pick(b, slot, duty, units, options, undefined);
    decisions.push({
      tick: b.v.tick,
      slot,
      prior: previous?.length ?? 0,
      choices: options.length,
      choice: normal.index,
      cleared: fresh.index,
      memoryWidth: normal.memory!.length,
    });
    return normal;
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, live);
while (w.tick < 420) w.step();
assert(decisions.length);
console.log(JSON.stringify({ weights: guidedSHA, seed: game.seed, digest: w.getStateDigest(), decisions }));
