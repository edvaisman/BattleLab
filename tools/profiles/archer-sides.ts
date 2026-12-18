/** Each side gets the movement change in a separate game. Running from
 * tick zero keeps the asymmetric games independent of the paired result. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { enableEmptyQuiverClear } from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { counters, finish, schedule, startConfig, type Start } from './archer-battles.js';

function arm(start: Start, side: 0 | 1) {
  const run = counters(new BattleSimulation(startConfig(start), false));
  const enabled = run.bows.filter((f) => f.armyId === side).map((f) => f.id);
  assert.equal(enabled.length, 2);
  enableEmptyQuiverClear(run.w, { formations: enabled });
  const { tick, reason, winner, digest, control, alive, archers } = finish(run);
  return { tick, reason, winner, digest, control, alive, archers };
}
const starts = schedule();
const [first = 0, stride = 1, stop = starts.length] = process.argv.slice(2).map(Number);
assert(
  [first, stride, stop].every(Number.isInteger) &&
    first >= 0 &&
    stride > 0 &&
    first < stop &&
    stop <= starts.length,
);
for (let i = first; i < stop; i += stride) {
  const start = starts[i];
  console.log(JSON.stringify({ i, ...start, only0: arm(start, 0), only1: arm(start, 1) }));
}
