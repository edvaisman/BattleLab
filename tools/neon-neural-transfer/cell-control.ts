/** One-tick counterfactual on two isolated Fair vs Fair worlds, plus CLI entry
 * points for the full-game 12-seed study and dense/10k performance smokes.
 * The ordinary engine stays untouched. No production patch or release implied. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { unpackArmyId } from '../../packages/simulation-core/src/types.js';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { assertDevelopmentSeed, reverseTeamBlocks } from './control.js';
import { runPerformanceSmoke, runVisibilityStudy } from '../neon-visibility/study.js';

export function runOneTickControl(id = 'neon_reed_crossing', seed = 15_000_000) {
  assertDevelopmentSeed(seed);
  const game = loadGame(id)!;
  assert(game?.mission?.engine === 'command-v1');
  game.seed = seed;
  game.mission!.generals = ['fair', 'fair'];

  function probe(reversed: boolean, filterFirst: boolean) {
    const w = new BattleSimulation(reversed ? reverseTeamBlocks(game) : structuredClone(game), false);
    while (w.tick < 351 && w.winnerArmyId < 0) w.step();
    assert.equal(w.tick, 351);
    const index = w.formations.findIndex((f) => f.id === 'nk_sundisk');
    assert(index >= 0, 'Missing Reed Crossing sight probe group');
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
  return { map: game.id, seed: game.seed, group: 'nk_sundisk', tick: 352, runs };
}

const isMain = process.argv[1]?.endsWith('cell-control.ts');
if (isMain) {
  const args = process.argv.slice(2);
  if (args[0] === '--study') {
    let maps = ['neon_reed_crossing', 'neon_valley_seals'];
    let count = 12;
    let startSeed = 15_000_000;
    let outPath: string | null = null;
    for (let i = 1; i < args.length; i++) {
      if (args[i] === '--maps' && args[i + 1]) maps = args[++i].split(',');
      else if (args[i] === '--seeds' && args[i + 1]) count = Number(args[++i]);
      else if (args[i] === '--start' && args[i + 1]) startSeed = Number(args[++i]);
      else if (args[i] === '--out' && args[i + 1]) outPath = args[++i];
    }
    const report = runVisibilityStudy({ maps, count, startSeed });
    const json = JSON.stringify(report, null, 2);
    if (outPath) {
      fs.writeFileSync(outPath, json + '\n');
      console.log(
        JSON.stringify(
          {
            outPath,
            weights: report.weights,
            summary: report.summary,
            duplicateControl: report.duplicateControl,
            smokes: report.smokes,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(json);
    }
  } else if (args[0] === '--smoke') {
    const id = args[1] ?? 'v3_grand';
    const ticks = Number(args[2] ?? '20');
    console.log(JSON.stringify(runPerformanceSmoke(id, 15_000_000, ticks), null, 2));
  } else {
    console.log(JSON.stringify(runOneTickControl(), null, 2));
  }
}
