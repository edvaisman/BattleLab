import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
const game = loadGame('neon_salt_plain_standard')!;
game.seed = 16920000;
game.mission!.generals = ['command-rules', 'command-rules'];
const w = new BattleSimulation(game, false);
while (w.tick < 1020) w.step();
const snapshot = w.captureSnapshot();
const recovered = new BattleSimulation(game, false);
recovered.resumeMission(structuredClone(snapshot));
for (let i = 0; i < 110; i++) {
  w.step();
  recovered.step();
}
assert.equal(w.getStateDigest(), recovered.getStateDigest());
console.log(
  JSON.stringify({
    tick: w.tick,
    digest: w.getStateDigest(),
    teams: w.mission!.current.generalDecision!.sides.map((t) => t.chain?.commanders.map((c) => c.members)),
  }),
);
