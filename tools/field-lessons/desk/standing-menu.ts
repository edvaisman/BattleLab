/** Replay all available army × tactic choices at the standing-order example.
 * Restrict to the actual menu. No fabricated destinations or injected orders. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Exercise, type State } from '../../../apps/web/src/desk/engine.js';
import { first } from '../../../apps/web/src/desk/rules.js';
import { differences } from '../../../apps/web/src/desk/reconsider.js';

const location = process.argv[2];
assert(location);
mkdirSync(location, { recursive: true });
const game = new Exercise(first);
let turn = game.issue(0, 100);
assert.equal(turn.live?.view.tick, 1020);
assert.equal(turn.live.plan.army.options.length, 4);
const original = structuredClone(turn.live);
const army = original.plan.army;
const startTime = Date.now();
const labels: string[] = [];
let ref: State | undefined;
for (const id of ['protect', 'reinforce', 'continue', 'press']) {
  const j = army.options.findIndex((a) => a.id === id);
  assert(j >= 0);
  turn = game.choose(turn.version, -1, j);
  const choices = structuredClone(turn.live!.plan.commanders);
  const free = choices.filter((g) => g.options.length > 1);
  assert(free.length <= 1);
  const sector = free[0]?.slot ?? 0;
  const field = choices[sector];
  const alternatives = field.options
    .map((_, n) => n)
    .sort((a, b) => Number(b === field.normal) - Number(a === field.normal));
  for (const k of alternatives) {
    turn = game.choose(turn.version, -1, j);
    if (k !== field.normal) turn = game.choose(turn.version, sector, k);
    const current = turn.live!;
    assert.deepEqual(current.view, original.view);
    assert.equal(current.plan.army.index, j);
    assert.equal(current.plan.commanders[sector].index, k);
    const key = id + '-' + field.options[k].id;
    labels.push(key);
    const s = game.issue(turn.version, 'end');
    assert(s.movie && s.end && s.last);
    if (!ref) {
      assert.equal(key, 'protect-near');
      ref = s;
    }
    const control = ref.movie!;
    const movie = s.movie;
    const orders = movie.orders[0][0].units;
    assert.deepEqual(movie.orders[1][0], control.orders[1][0]);
    assert.equal(s.last.tick, 1020);
    assert.equal(s.last.moves.length, orders.length);
    if (key === 'protect-near')
      assert.deepEqual([s.end.tick, s.end.own, s.end.other, s.end.losses], [5394, 0, 2400, 809]);
    if (key === 'reinforce-combine')
      assert.deepEqual([s.end.tick, s.end.own, s.end.other, s.end.losses], [5921, 2400, 2140, 762]);
    const byFirstChange = (side: 0 | 1, from: number) => {
      for (let n = 0; n < Math.min(movie.orders[side].length, control.orders[side].length); n++) {
        const now = movie.orders[side][n],
          was = control.orders[side][n];
        assert.equal(now.tick, was.tick);
        if (now.tick <= from) continue;
        const d = differences(was.units, now.units);
        if (d.before.length || d.after.length) return { tick: now.tick, ...d };
      }
    };
    const rival = byFirstChange(1, 1020);
    const follow = rival ? byFirstChange(0, rival.tick) : undefined;
    const track = (i: number) => {
      const newWork = movie.orders[0].find((x) => x.tick > 1020 && x.units.some((o) => o.unit === i));
      const row = movie.frames[0];
      const x = row.bodies[3 * i],
        z = row.bodies[3 * i + 1];
      const sample = movie.frames.find((x) => x.tick >= 1420) ?? movie.frames.at(-1)!;
      return {
        unit: i,
        next: newWork?.tick,
        nextTask: newWork?.units.find((x) => x.unit === i),
        sample: sample.tick,
        x,
        z,
        initial: row.bodies[3 * i + 2],
        people: sample.bodies[3 * i + 2],
        afterX: sample.bodies[3 * i],
        afterZ: sample.bodies[3 * i + 1],
      };
    };
    const record = {
      key,
      slot: sector,
      trainedTactic: k === field.normal,
      trainedGeneral: j === army.normal,
      baselineWork: control.orders[0][0].units,
      orders,
      moves: s.last.moves,
      rival,
      follow,
      twoSpears: [track(1), track(8)],
      end: s.end,
    };
    const path = join(location, key + '.json');
    if (existsSync(path)) assert.equal(readFileSync(path, 'utf8'), JSON.stringify(record) + '\n');
    else writeFileSync(path, JSON.stringify(record) + '\n', { flag: 'wx' });
    console.log(
      key,
      s.end.tick,
      s.end.winner,
      s.end.own,
      s.end.other,
      s.end.losses,
      rival?.tick,
      follow?.tick,
      Math.round((Date.now() - startTime) / 1000),
    );
    turn = game.reset(game.undo(s.version).version);
    assert.deepEqual(turn.live, original);
  }
}
assert.equal(new Set(labels).size, 10);
assert.equal(labels.length, 10);
