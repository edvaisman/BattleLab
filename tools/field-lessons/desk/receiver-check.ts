/** Check an independent command trial against the real desk, also restoring
 * both earlier battles and the live turn after every attempt. */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Movement } from '../../../apps/web/src/desk/report.js';
import type { Matched, Activity } from '../../../apps/web/src/desk/activity.js';
import { Exercise } from '../../../apps/web/src/desk/engine.js';
import { suggestion } from '../../../apps/web/src/desk/standing-panel.js';

const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
assert(process.argv.length > 2, 'Supply at least one independently completed trial.');
for (const path of process.argv.slice(2)) {
  const source = JSON.parse(readFileSync(path, 'utf8'));
  const world = new Exercise(source.setup);
  const start = world.state();
  let pair = world.standing(start.version, suggestion);
  assert(pair.movie && pair.standing && pair.comparison);
  const tick = source.order.tick;
  assert.deepEqual(pair.standing.order, source.order);
  assert.deepEqual(pair.movie.result, source.trained.ending);
  assert.deepEqual(pair.comparison.previous.result, source.ordinary.ending);
  const old = [hash(pair.movie), hash(pair.comparison.previous)];
  const tactics = pair.receiver;
  assert.equal(!!tactics, source.branches.length > 0);
  let count = 0;
  if (tactics) {
    assert.equal(tactics.normal, source.trained.menu.selected);
    assert.deepEqual(
      tactics.options.map((k) => k.id),
      source.trained.menu.options,
    );
    for (const invalid of [-1, NaN, 0.5, tactics.normal, tactics.options.length])
      assert.throws(() => world.tryTactic(pair.version, invalid));
    for (const trial of source.branches) {
      const index = trial.result.menu.index;
      const test = world.tryTactic(pair.version, index);
      assert.throws(() => world.tryTactic(pair.version, index));
      assert(test.receiver && test.comparison && test.standing && test.movie && test.activity);
      assert.equal(test.receiver.selected, index);
      assert.equal(hash(test.comparison.previous), old[0]);
      assert.deepEqual(test.movie.result, trial.result.ending);
      assert.deepEqual(plain(test.standing.assigned), trial.result.assignment);
      assert.deepEqual(plain(test.standing.without), source.trained.assignment);
      const opposing = test.movie.orders[1 - source.setup.side].find((x) => x.tick === tick);
      assert.deepEqual(plain(opposing?.units), source.trained.opposing);
      const c = test.comparison;
      assert.deepEqual(
        plain({
          own: c.own?.tick,
          rival: c.rival?.tick,
          subsequent: c.counter?.tick,
          motion: c.motion,
          casualties: c.casualties,
          present: c.lives,
          points: c.points,
          until: c.until,
        }),
        trial.effect,
      );
      for (const unit of trial.activity) {
        const x: Matched | undefined = test.activity.find((r) => r.unit === unit.unit);
        assert(x);
        assert.equal(x.now.originalPost, unit.sameWindow.now?.nearest);
        assert.equal(x.then.nearest, unit.sameWindow.then?.nearest);
        assert.equal(x.ticks, unit.movement.ticks);
        assert.equal(x.start, unit.movement.start);
        assert.deepEqual(x.stop, unit.movement.stop);
        const job: Movement | undefined = test.standing.execution.find((j) => j.unit === unit.unit);
        assert(job && job.slot === trial.result.slot);
        assert.equal(job.name, unit.name);
        if (unit.assigned.arrived !== undefined) assert.equal(job.arrived, unit.assigned.arrived);
        else assert(job.arrived === undefined || job.arrived > unit.assigned.through);
        if (unit.assigned.through === tick + x.ticks - 1 && unit.assigned.nearest !== null)
          assert.equal(x.now.nearest, unit.assigned.nearest);
        const { nearest: a, originalPost: reference, ...now }: Activity = x.now;
        const { nearest: b, ...then }: Activity = x.then;
        assert(a === undefined || a >= 0);
        assert.equal(reference === undefined, b === undefined);
        assert.deepEqual(plain(now), unit.movement.now);
        assert.deepEqual(plain(then), unit.movement.then);
      }
      assert.throws(() => world.tryTactic(test.version, index));
      pair = world.restorePair(test.version);
      assert.deepEqual([hash(pair.movie), hash(pair.comparison?.previous)], old);
      assert.deepEqual(pair.receiver, tactics);
      assert.throws(() => world.restorePair(pair.version));
      console.log('Verified', source.index, trial.result.tactic, trial.result.ending.winner);
      count++;
    }
  }
  const next = world.original(pair.version);
  assert.deepEqual(next.live, start.live);
  assert.equal(next.remainingUndo, start.remainingUndo);
  assert(!next.receiver && !next.movie && !next.standing);
  assert.throws(() => world.tryTactic(next.version, 0));
  console.log('Recovered', source.index, count, 'alternatives');
}
