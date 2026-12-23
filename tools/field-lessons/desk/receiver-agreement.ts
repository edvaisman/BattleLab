/** Test the other seat and the case where the General already planned
 * this transfer. The first instruction must be inert. The later test of a
 * commander can still change orders while preserving the same army plan. */
import assert from 'node:assert/strict';
import { Exercise } from '../../../apps/web/src/desk/engine.js';
import { suggestion } from '../../../apps/web/src/desk/standing-panel.js';

const exercise = new Exercise({
  field: 'v3_contested_ridge',
  side: 1,
  seed: 56000003,
  rival: 'daring-v1',
  start: 920,
});
const first = exercise.state();
const pair = exercise.standing(first.version, suggestion);
assert(pair.movie && pair.comparison && pair.standing && pair.receiver);
const other = pair.comparison.previous;
assert.equal(pair.standing.order?.changed, false);
assert.equal(pair.standing.order.tick, 1020);
assert.deepEqual(pair.standing.order.transfers, [{ unit: 18, from: 1, to: 0 }]);
assert.deepEqual(pair.standing.assigned, pair.standing.without);
assert.deepEqual(pair.movie.frames, other.frames);
assert.deepEqual(pair.movie.orders, other.orders);
assert.deepEqual(pair.movie.result, other.result);
assert.equal(pair.movie.result.own, 2400);
assert.equal(pair.movie.result.other, 589);
assert.equal(pair.movie.result.losses, 766);
assert.equal(pair.receiver.slot, 0);
const choice = pair.receiver.options.findIndex(
  (p, i) => i !== pair.receiver!.normal && p.orders.some((a) => a.unit === 18 && a.method !== 'brace'),
);
assert(choice >= 0);
console.log(
  'Agreed transfer',
  pair.receiver.options[pair.receiver.normal].id,
  pair.receiver.options[choice].id,
);
const test = exercise.tryTactic(pair.version, choice);
assert(test.standing && test.receiver && test.comparison && test.movie);
assert.equal(test.receiver.selected, choice);
assert.deepEqual(test.standing.order, pair.standing.order);
assert.deepEqual(test.standing.without, pair.standing.assigned);
assert.notDeepEqual(test.standing.assigned, pair.standing.assigned);
assert.equal(test.comparison.own?.tick, 1020);
assert.deepEqual(test.comparison.previous.result, pair.movie.result);
assert(test.activity?.some((r) => r.unit === 18 && r.ticks > 0));
assert.throws(() => exercise.restorePair(pair.version));
const restored = exercise.restorePair(test.version);
assert.deepEqual(restored.movie, pair.movie);
assert.deepEqual(restored.comparison, pair.comparison);
const returned = exercise.original(restored.version);
assert.deepEqual(returned.live, first.live);
assert.equal(returned.remainingUndo, first.remainingUndo);
console.log(
  'Restored the identical pair and original turn after changing only the commander',
  test.movie.result,
);
