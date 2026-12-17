/** Offline starter. The actor pair is frozen. Only the normal call controls
 * play. A comparison on the same input has no effect on later memories. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { guided, guidedSHA } from '../command-chain/guided.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';

const game = loadGame('v3_district')!;
game.seed = 17900000;
game.mission!.generals = ['command-rules', 'fair'];
const policy = guided();
const decisions: unknown[] = [];
const live: Council = {
  fingerprint: policy.fingerprint,
  pick(b, slot, duty, units, options, previous) {
    assert.equal(b.v.side, 0);
    const normal = policy.pick(b, slot, duty, units, options, previous);
    if (slot >= 0) {
      const neutral = policy.pick(b, slot, 'continue', units, options, previous);
      decisions.push({
        tick: b.v.tick,
        slot,
        duty,
        choices: options.map((o) => o.id),
        actual: normal.index,
        neutral: neutral.index,
        maxChange: Math.max(...normal.logits.map((x, i) => Math.abs(x - neutral.logits[i]))),
      });
    }
    return normal;
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, live);
while (w.tick < 420) w.step();
assert(decisions.length);
console.log(JSON.stringify({ weights: guidedSHA, seed: game.seed, digest: w.getStateDigest(), decisions }));
