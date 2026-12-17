/** One-tick counterfactual on two isolated Fair vs Fair worlds. The
 * ordinary engine stays untouched. No production patch or release implied. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { unpackArmyId } from '../../packages/simulation-core/src/types.js';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { reverseTeamBlocks } from './control.js';

const game = loadGame('neon_reed_crossing')!;
game.seed = 15_000_000;
game.mission!.generals = ['fair', 'fair'];

function probe(reversed: boolean, filterFirst: boolean) {
  const w = new BattleSimulation(reversed ? reverseTeamBlocks(game) : structuredClone(game), false);
  while (w.tick < 351) w.step();
  const index = w.formations.findIndex((f) => f.id === 'nk_sundisk');
  const view = () => {
    const field = w.mission!.current.groups[index].field!;
    return digestState({
      aim: field.aim.map((p) => [p.x, p.z]),
      front: field.front && [field.front.x, field.front.z, field.front.count],
    });
  };
  const before = view();
  const grid = w.grid,
    visit = grid.forEachInRadius.bind(grid);
  const skipped = new Set<number>();
  // Change only the six-per-cell visibility query on tick 352. Preserve
  // the engine's cell order and the order of eligible members in each cell.
  grid.forEachInRadius = (x, z, r, mask, cap, visitor) => {
    if (cap !== 6 || (mask !== 1 && mask !== 2)) return visit(x, z, r, mask, cap, visitor);
    let last = -1,
      total = 0,
      eligible = 0;
    visit(x, z, r, mask, Infinity, (i) => {
      const cell = grid.agentCell[i];
      if (cell !== last) {
        last = cell;
        total = eligible = 0;
      }
      total++;
      if (!(mask & (1 << unpackArmyId(w.identityPacked[i])))) return;
      eligible++;
      if (total > cap && eligible <= cap) skipped.add(cell);
      if ((filterFirst ? eligible : total) <= cap) visitor(i);
    });
  };
  w.step();
  return { reversed, filterFirst, before, after: view(), affectedCells: skipped.size };
}
const runs = [probe(false, false), probe(true, false), probe(false, true), probe(true, true)];
assert.equal(new Set(runs.map((r) => r.before)).size, 1);
assert.notEqual(runs[0].after, runs[1].after);
assert.equal(runs[2].after, runs[3].after);
console.log(JSON.stringify({ map: game.id, seed: game.seed, group: 'nk_sundisk', tick: 352, runs }, null, 2));
