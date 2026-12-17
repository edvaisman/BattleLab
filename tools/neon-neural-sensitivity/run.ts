/** #105. Does the roster-order result extend to the primary game? */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { reverseTeamBlocks } from '../neon-neural-transfer/control.js';
import { compact, runPairCounterfactual } from '../neon-visibility/study.js';
const id = 'v3_district',
  seed = 15_500_000;
const setup = loadGame(id)!;
setup.seed = seed;
setup.mission!.generals = ['neural-v1', 'fair'];
function pose(game: typeof setup) {
  const w = new BattleSimulation(game, false);
  return w.formations
    .map((f) => ({
      id: f.id,
      side: f.armyId,
      count: f.initialCount,
      start: digestState(w.kinematicsA.slice(4 * f.startAgentIdx, 4 * (f.startAgentIdx + f.initialCount))),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
assert.deepEqual(pose(setup), pose(reverseTeamBlocks(setup)));
for (const mode of ['current', 'two-list'] as const) {
  const pair = runPairCounterfactual(id, seed, mode, { neuralSide: 0 });
  const { sight, ...summary } = compact(pair);
  console.log(
    JSON.stringify({ id, seed, mode, ...summary, maxScan: Math.max(...sight.map((m) => m.maxCellScans)) }),
  );
}
