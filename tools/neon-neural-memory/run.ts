/**
 * PR #107 CLI runner — GRU memory decision trace, single-review reset,
 * and fresh development block (15201000+) on Salt Plain and Market District.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-memory/run.ts [--scan] [--skip-fresh]
 */
import assert from 'node:assert/strict';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { playMatch } from '../neural/match.js';
import { analyzeMemoryCounterexample, getMemoryWeightsSha256, runFreshBlock } from './trace.js';

const weightsSha256 = getMemoryWeightsSha256();
assert.equal(weightsSha256, '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');

if (process.argv.includes('--scan')) {
  const setup = loadGame('neon_salt_plain_standard')!;
  let games = 0;
  let found: unknown = null;
  search: for (let seed = 15_200_000; seed < 15_200_032; seed++) {
    setup.seed = seed;
    for (const side of [0, 1] as const) {
      const carried = playMatch(setup, side, 'neural-v1', 'fair');
      const reset = playMatch(setup, side, 'zero-memory', 'fair');
      assert.equal(carried.opening, reset.opening);
      games += 2;
      if (carried.orders !== reset.orders) {
        found = { seed, side, carried, reset };
        break search;
      }
    }
  }
  console.log(JSON.stringify({ weightsSha256, scannedGames: games, firstDiscovery: found }, null, 2));
  process.exit(0);
}

const discovery = analyzeMemoryCounterexample('neon_salt_plain_standard', 15_200_030, 0);
assert.equal(discovery.deployedMatchesCarried, true);
assert.equal(discovery.duplicateMatchesCarried, true);
assert.equal(discovery.shamRoundTripMatchesCarried, true);
assert.equal(discovery.preInterventionIdentical, true);
assert.equal(discovery.singleResetReproducesFirstChoice, true);
assert.equal(discovery.delayedResetMatchesCarriedAtDiffTick, true);

const skipFresh = process.argv.includes('--skip-fresh');
const winnerChange = skipFresh
  ? null
  : analyzeMemoryCounterexample('neon_salt_plain_standard', 15_201_003, 1);
if (winnerChange) {
  assert(
    winnerChange.deployedMatchesCarried &&
      winnerChange.duplicateMatchesCarried &&
      winnerChange.shamRoundTripMatchesCarried,
  );
  assert(
    winnerChange.preInterventionIdentical &&
      winnerChange.singleResetReproducesFirstChoice &&
      winnerChange.delayedResetMatchesCarriedAtDiffTick,
  );
  assert.notEqual(winnerChange.outcomes.carried.winner, winnerChange.outcomes.alwaysReset.winner);
}
const saltPlainFresh = skipFresh ? null : runFreshBlock('neon_salt_plain_standard', 15_201_000, 12);
const districtFresh = skipFresh ? null : runFreshBlock('v3_district', 15_201_000, 2);

console.log(
  JSON.stringify(
    {
      weightsSha256,
      discovery,
      winnerChange,
      freshDevelopmentBlocks: {
        saltPlain: saltPlainFresh,
        district: districtFresh,
      },
    },
    null,
    2,
  ),
);
