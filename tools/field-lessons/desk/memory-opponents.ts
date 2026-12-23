/** The same initial Ridge armies against two opponents, with no player
 * override. Verify the two later left commander changes from #151 using
 * the actual browser exercise and the archived user-facing results. */
import assert from 'node:assert/strict';
import { Exercise } from '../../../apps/web/src/desk/engine.js';
import { first } from '../../../apps/web/src/desk/rules.js';

for (const rival of ['daring-v1', 'balanced-v1'] as const) {
  const daring = rival === 'daring-v1';
  const setup = { ...first, rival, seed: 19000002 };
  const exercise = new Exercise(setup);
  const origin = exercise.state();
  assert(origin.live && origin.live.view.tick <= 1020);
  assert(!origin.recollections);
  const game = exercise.issue(origin.version, 'end');
  const tick = daring ? 1720 : 1820;
  const row = game.recollections?.find((r) => r.tick === tick && r.alternative.slot === 0);
  assert(row && game.recollections && game.end);
  assert.deepEqual(
    [row.alternative.original.id, row.alternative.proposed.id],
    daring ? ['near', 'spread'] : ['combine', 'continue'],
  );
  assert.deepEqual(row.recall.previous, [20, 620, 720, 1120]);
  assert.equal(row.recall.stable, 1);
  assert.deepEqual(
    [game.end.tick, game.end.own, game.end.other, game.end.losses],
    daring ? [7202, 2400, 2117, 912] : [6981, 877, 2400, 1077],
  );
  const changes = row.alternative.changes;
  if (daring) {
    assert.equal(changes.before.length, 1);
    assert.equal(changes.after.length, 1);
    const a = changes.before[0],
      b = changes.after[0];
    assert.equal(a.unit, 3);
    assert.equal(a.method, 'cover');
    assert.equal(a.partner, 0);
    assert.deepEqual({ ...a, x: b.x }, b);
    assert(Math.abs(a.x - b.x - 0.96) < 1e-10);
  }
  console.log('Replay', rival, origin.live.view.tick, tick, JSON.stringify({ changes, recall: row.recall }));
  const altered = exercise.testReply(game.version, { recollection: game.recollections.indexOf(row) });
  const c = altered.comparison;
  assert(c && altered.end);
  assert.deepEqual(
    [c.own?.tick, c.motion, c.lives, c.points, c.rival?.tick],
    daring ? [1720, 1725, 1749, 2745, 2120] : [1820, 1825, 1838, 2887, 2320],
  );
  assert.deepEqual(
    [altered.end.tick, altered.end.own, altered.end.other, altered.end.losses],
    daring ? [7534, 1238, 2400, 1010] : [6197, 2400, 2297, 802],
  );
  assert.deepEqual({ ...exercise.original(altered.version), version: game.version }, game);
  console.log(rival, 'verified', game.end.winner, altered.end.winner, 'restored original');
}
