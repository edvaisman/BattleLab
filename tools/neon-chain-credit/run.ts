/** Gemini Neon starter. Use only the development worlds on the matching PR. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
const game = loadGame('neon_salt_plain_standard')!;
game.seed = 17100000;
game.mission!.generals = ['command-rules', 'command-rules'];
let sampled = 0;
const spy: Council = {
  ...scripted,
  pick(b, k, duty, units, options, h) {
    const result = scripted.pick(b, k, duty, units, options, h);
    sampled++;
    console.log(
      JSON.stringify({ tick: b.v.tick, side: b.v.side, slot: k, duty, choice: options[result.index].id }),
    );
    return result;
  },
};
const w = new BattleSimulation(game, false, undefined, undefined, spy);
const s = w.mission!.current;
function potential() {
  const score = s.score,
    p = score.controlTicks;
  return (
    0.65 * (p ? (p[0] - p[1]) / (game.mission!.sustain * 20) : 0) +
    0.45 * (score.present[0] / s.initial[0] - score.present[1] / s.initial[1])
  );
}
let previous = 0;
while (w.tick < 1220 && w.winnerArmyId === -1) {
  const before = potential();
  w.step();
  if (w.tick % 20 === 0 || w.winnerArmyId >= 0) {
    const v = potential();
    if (w.tick % 100 === 20)
      console.log(JSON.stringify({ tick: w.tick, earlier: before - previous, currentTick: v - before }));
    previous = v;
  }
}
assert(sampled > 2);
