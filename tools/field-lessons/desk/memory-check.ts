/** Check two memory-sensitive choices against the separately reconstructed
 * traces in #151. Nothing from the completed run is read into the game. */
import assert from 'node:assert/strict';
import { Exercise, type State } from '../../../apps/web/src/desk/engine.js';
import { first, type Setup } from '../../../apps/web/src/desk/rules.js';

function checkPublic(s: State) {
  const payload = JSON.stringify(s);
  assert(!/"(?:history|consultations|input|logits|memory|board|prior|chronicle|next)":/.test(payload));
  if (!s.end) assert(!s.moments && !s.recollections && !payload.includes('"recall"'));
}

const valley = process.argv.includes('--valley');
const setup: Setup = valley
  ? { field: 'v4_wooded_valley', seed: 19010002, side: 1, rival: 'balanced-v1', start: 720 }
  : { ...first, rival: 'balanced-v1' };
const exercise = new Exercise(setup);
const initially = exercise.state();
checkPublic(initially);
const at = valley && initially.live?.view.tick === 720 ? exercise.issue(initially.version, 100) : initially;
const focus = valley ? 0 : 2;
assert.equal(at.live?.view.tick, valley ? 820 : 920);
checkPublic(at);
const army = at.live!.plan.army;
assert.equal(army.options[army.normal].id, 'protect');
const action = army.options.findIndex((q) => q.id === 'reinforce' && q.focus === focus);
assert(action >= 0);
const chosen = exercise.choose(at.version, -1, action);
assert.throws(() => exercise.testReply(chosen.version, { recollection: 0 }));
const one = exercise.issue(chosen.version, 'end');
checkPublic(one);
assert.equal(one.end?.tick, valley ? 7206 : 8325);
assert(!one.moments);
console.log(setup.field, 'checked first arm', one.end);

const slot = valley ? 0 : 1;
const tick = valley ? 1920 : 1420;
assert(one.recollections?.length);
const recollection = one.recollections.findIndex((r) => r.tick === tick && r.alternative.slot === slot);
assert(recollection >= 0);
console.log(
  'One finished battle',
  one.recollections.map((r) => [r.tick, r.alternative.slot, r.alternative.proposed.id]),
);
const test = one.recollections[recollection];
assert.throws(() => exercise.testReply(one.version, { recollection: -1 }));
assert.throws(() => exercise.testReply(one.version, { recollection: one.recollections!.length }));
assert.throws(() => exercise.testReply(one.version - 1, { recollection }));
assert(test?.recall);
const prior = valley ? [20, 620, 720, 820, 1120, 1320, 1520, 1720] : [20, 820, 1020];
const stable = valley ? 4 : 1;
const empty = valley ? 'spread' : 'combine';
const actual = valley
  ? ['sweep', 'sweep', 'combine', 'combine', 'combine', 'combine', 'combine', 'near']
  : ['combine', 'combine', 'combine'];
assert.equal(one.recollections.length, valley ? 9 : 8);
assert.deepEqual(test.recall, {
  actions: actual.map((id) => ({ id, focus: -1 })),
  previous: prior,
  stable,
  choices: [
    { from: 0, to: stable - 1, choice: { id: empty, focus: -1 } },
    { from: stable, to: prior.length, choice: { id: 'near', focus: -1 } },
  ],
});
console.log('Reproduced independent decision history', test.recall);
assert.equal(test.alternative.proposed.id, empty);
const changed = exercise.testReply(one.version, { recollection });
assert(!changed.recollections);
assert.deepEqual(changed.trial?.recall, test.recall);
checkPublic(changed);
assert(changed.end && changed.comparison);
const r = changed.end,
  c = changed.comparison;
assert.deepEqual(
  [r.tick, r.own, r.other, r.losses, r.withdrawn],
  valley ? [7206, 2313, 2400, 973, 0] : [6131, 2400, 2100, 830, 0],
);
assert.equal(c.own?.tick, tick);
assert.equal(c.rival?.tick, valley ? undefined : 2520);
assert.equal(c.motion, valley ? undefined : 1425);
assert.equal(c.lives, valley ? undefined : 1934);
assert.equal(c.points, valley ? undefined : 2428);
const back = exercise.original(changed.version);
assert.deepEqual({ ...back, version: one.version }, one);
const paused = exercise.reset(exercise.undo(back.version).version);
checkPublic(paused);
assert.deepEqual(paused.live, at.live);
console.log('Verified orders, motion, response, official ending, return and undo', r);
