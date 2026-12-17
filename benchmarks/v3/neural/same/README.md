# Check the deterministic General in a second checkout

The [paired rows](pairs.jsonl) use Fair on both sides. There are 60 distinct worlds. Each runs twice with the seat used for reporting exchanged. The game state, controller configuration and roster order stay fixed.

All 60 original final-state digests matched both seat records. The [output](original.txt) gives the game, seed and digest. I ran the same worlds directly in the [pre-neural build on #91](https://github.com/edvaisman/BattleLab/commit/db8a9e254810aac9f32a9818343ff24c3b26055a). The code below uses that checkout's menu, simulation, scoring and digest. It only reads the results of the new benchmark. It must reproduce both seat records exactly, including the end-state digest. Use Node 24, the pinned pnpm and a clean separate checkout.

```sh
export PAIRS="$PWD/benchmarks/v3/neural/same/pairs.jsonl"
git worktree add --detach ../fair-reference db8a9e254810aac9f32a9818343ff24c3b26055a
cd ../fair-reference
pnpm install --frozen-lockfile
node --import tsx --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BattleSimulation, controlPoints } from './packages/simulation-core/src/index.ts';
import { loadGame } from './apps/web/src/battleSetup.ts';
const rows = readFileSync(process.env.PAIRS, 'utf8').trim().split('\n').map((row) => JSON.parse(row));
assert.equal(rows.length, 60);
for (const { id, seed, games } of rows) {
  const setup = loadGame(id);
  setup.seed = seed;
  setup.mission.generals = ['fair', 'fair'];
  const sim = new BattleSimulation(setup, false);
  while (sim.winnerArmyId < 0 && sim.tick < setup.mission.seconds * 20) sim.step();
  const score = sim.mission.current.score;
  const digest = sim.getStateDigest();
  assert(sim.winnerArmyId >= 0 && score.reason);
  for (const g of games) {
    assert.equal(digest, g.digest, id + ' ' + seed);
    assert.equal(sim.winnerArmyId, g.winner);
    assert.equal(sim.tick, g.tick);
    assert.equal(score.reason, g.reason);
    assert.deepEqual(score.controlTicks && controlPoints(score.controlTicks), g.points);
  }
  console.log(id, seed, digest);
}
JS
```

This comparison covers the five main menu layouts at seeds 20000000–20000011. It checks the unmodified controller in these worlds. Changes to a rival's behavior can lead to different Fair decisions in head-to-head play.
