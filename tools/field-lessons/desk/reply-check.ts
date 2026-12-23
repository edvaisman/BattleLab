/** End-to-end regression against the separate, registered full continuations
 * of the Ridge review. No recorded battle or observation is fed to the game. */
import assert from 'node:assert/strict';
import { Exercise, type State } from '../../../apps/web/src/desk/engine.js';
import { first } from '../../../apps/web/src/desk/rules.js';
import { changed } from '../../../apps/web/src/desk/reconsider.js';

function verify(s: State) {
  const raw = JSON.stringify(s);
  assert(
    !raw.includes('consultations') &&
      !raw.includes('"memory":') &&
      !raw.includes('"board":') &&
      !raw.includes('"prior":') &&
      !raw.includes('"history":') &&
      !raw.includes('"input":') &&
      !raw.includes('"logits":'),
  );
  return structuredClone(s);
}

const desk = new Exercise(first);
const initial = verify(desk.state());
const reinforce = desk.choose(initial.version, -1, 5);
assert.throws(() => desk.testReply(reinforce.version, { moment: 0, alternative: 0 }));
const firstWin = desk.issue(reinforce.version, 'end');
assert.equal(firstWin.end?.winner, 0);
assert(!firstWin.moments);
assert.throws(() => desk.testReply(firstWin.version, { moment: 0, alternative: 0 }));
const original = desk.reset(desk.undo(firstWin.version).version);
const result = verify(desk.issue(original.version, 'end'));
assert(result.moments?.length);
console.log('Both endings', result.end?.tick, result.comparison?.previous.result.tick);
function find(tick: number, slot: number, option: string) {
  const moment = result.moments!.findIndex((m) => m.previous && m.tick === tick);
  assert(moment >= 0);
  const m = result.moments![moment];
  const alternative = m.alternatives.findIndex((a) => a.slot === slot && a.proposed.id === option);
  assert(alternative >= 0, option);
  return { moment, alternative };
}
const skip = find(1420, -1, 'continue');
const brace = find(1520, -1, 'continue');
const spread = find(1520, 1, 'spread');
const s = result.moments[skip.moment];
const b = result.moments[brace.moment];
const rec = b.tests.find((t) => typeof t.signal === 'object' && t.signal.slot === 1)?.recall;
assert(rec && rec.actions.length === 4);
assert.deepEqual(rec, {
  actions: Array.from({ length: 4 }, () => ({ id: 'combine', focus: -1 })),
  previous: [20, 820, 1020, 1420],
  stable: 1,
  choices: [
    { from: 0, to: 0, choice: { id: 'spread', focus: -1 } },
    { from: 1, to: 4, choice: { id: 'near', focus: -1 } },
  ],
});
assert(!s.tests.some((t) => t.recall));
assert.deepEqual(
  s.original.map((o) => o.unit),
  [17],
);
assert.deepEqual(
  b.original.map((o) => o.unit),
  [8],
);
assert.deepEqual(
  s.tests.slice(0, 2).map((a) => [a.signal, changed(a.changes)]),
  [
    ['sighting', true],
    ['dispatches', false],
  ],
);
assert.deepEqual(
  b.tests.slice(0, 4).map((a) => [a.signal, changed(a.changes)]),
  [
    ['sighting', false],
    ['dispatches', false],
    ['general', false],
    ['commanders', true],
  ],
);
assert.deepEqual(b.tests[3].changes, b.alternatives[spread.alternative].changes);
const resetCenter = b.tests.find((t) => typeof t.signal === 'object' && t.signal.slot === 1);
assert(resetCenter);
assert.deepEqual(resetCenter.changes, b.tests[3].changes);
assert.equal(resetCenter.match, spread.alternative);
for (const t of b.tests) if (typeof t.signal === 'object' && t.signal.slot !== 1) assert(!changed(t.changes));
assert.throws(() => desk.testReply(result.version, { moment: 0, alternative: 99 }));
assert.throws(() => desk.testReply(result.version, { moment: -1, alternative: 0 }));
assert.throws(() => desk.testReply(result.version + 1, skip));
assert.throws(() => desk.original(result.version));
const cases = [
  [skip, 5947, 1855, 750, 1420, 1820, 1425, 2675],
  [brace, 5611, 2198, 732, 2520, 1520, 1525, 2792],
  [spread, 5679, 2239, 750, 2420, 1520, 1525, 2792],
] as const;
for (const [selection, finish, points, losses, enemy, own, moved, claim] of cases) {
  const r = verify(desk.testReply(desk.state().version, selection));
  assert(r.trial && r.end && r.movie && r.comparison);
  assert.deepEqual(r.comparison.previous, firstWin.movie);
  assert.deepEqual(
    [r.end.winner, r.end.tick, r.end.own, r.end.other, r.end.losses],
    [0, finish, 2400, points, losses],
  );
  assert.deepEqual(
    [r.comparison.rival?.tick, r.comparison.own?.tick, r.comparison.motion, r.comparison.points],
    [enemy, own, moved, claim],
  );
  assert(!r.live && !r.moments && !r.remainingUndo);
  assert.throws(() => desk.undo(r.version));
  assert.throws(() => desk.testReply(r.version, selection));
  assert.throws(() => desk.original(r.version - 1));
  if (selection === skip)
    assert.deepEqual(
      r.movie.orders[0].find((t) => t.tick === 1520),
      firstWin.movie!.orders[0].find((t) => t.tick === 1520),
    );
  const back = desk.original(r.version);
  assert.deepEqual({ ...back, version: result.version }, result);
  console.log(
    'Confirmed',
    r.trial.moment.tick,
    r.trial.alternative.slot,
    r.trial.alternative.proposed.id,
    r.end.tick,
    r.end.other,
    r.end.losses,
    'first changed orders',
    enemy,
    own,
  );
}
const again = verify(desk.undo(desk.state().version));
assert(again.live && !again.movie && !again.moments && !again.trial && !again.comparison);
assert.deepEqual(again.live, initial.live);
console.log('Original pair and live input unchanged');
