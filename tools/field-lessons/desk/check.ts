/** Slow proof, independent of the browser and kept out of the fast suites.
 * Compare the restored game against an ordinary, uninterrupted hierarchy,
 * including every displayed replay sample and the full accepted work. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { Exercise, field, type State } from '../../../apps/web/src/desk/engine.js';
import { first, type Setup } from '../../../apps/web/src/desk/rules.js';
import { finish } from '../../../apps/web/src/desk/report.js';

const expected = {
  'balanced-v1': {
    moved: [8325, 1, 1744, 2400, 1136, 1102],
    kept: [3464, 1, 0, 2400, 613, 522],
    changes: [920, 925, 1045, 958, 1320],
  },
  'daring-v1': {
    moved: [5862, 0, 2400, 2010, 813, 982],
    kept: [5394, 1, 0, 2400, 809, 756],
    changes: [920, 925, 997, 1034, 1420],
  },
} as const;
function checkResult(s: State) {
  const r = s.end!;
  assert(s.movie && r && !s.live && !s.retry);
  assert.deepEqual(s.movie.result, r);
  assert.equal(s.movie.frames[0].tick, s.last!.tick);
  assert.equal(s.movie.frames.at(-1)!.tick, r.tick);
  assert.equal(s.movie.groups.length, 20);
  // Match T3's on-field headcounts, which include departed troops in
  // attrition. The desktop separately reports real casualties and withdrawals.
  const absent = [0, 0];
  for (const g of s.movie.groups) absent[g.side] += g.initial - s.movie.frames.at(-1)!.bodies[3 * g.unit + 2];
  return [r.tick, r.winner, r.own, r.other, absent[s.setup.side], absent[1 - s.setup.side]];
}
function stock(s: State) {
  const m = s.movie!,
    w = new BattleSimulation(field(s.setup), false);
  let frames = 0,
    reviews = 0;
  while (w.winnerArmyId < 0) {
    w.step();
    if (w.tick < m.frames[0].tick) continue;
    if (w.tick % 100 === 20) {
      for (const side of [0, 1] as const) {
        const v = w.mission!.current.generalDecision!.sides[side];
        const accepted = v.recipients
          .filter((a) => a.accepted)
          .sort((a, b) => a.groupIndex - b.groupIndex)
          .map((a) => {
            const g = w.mission!.current.groups[a.groupIndex],
              o = g.field!.order;
            return {
              unit: a.groupIndex,
              slot: o.issuer!.slot,
              task: a.task,
              method: o.method,
              partner: o.partner,
              x: g.goalX,
              z: g.goalZ,
            };
          });
        assert.deepEqual(m.orders[side][reviews], { tick: w.tick, units: accepted });
      }
      reviews++;
    }
    if (w.tick % 10 === 0 || w.winnerArmyId >= 0) {
      const score = w.mission!.current.score.controlTicks!;
      const data = Float32Array.from(w.formations.flatMap((f) => [f.centroidX, f.centroidZ, f.aliveCount]));
      assert.deepEqual(m.frames[frames++], {
        tick: w.tick,
        bodies: data,
        score: [score[s.setup.side], score[1 - s.setup.side]],
      });
    }
  }
  assert.deepEqual(finish(w, s.setup.side), s.end);
  assert.equal(m.frames.length, frames);
  assert.equal(m.orders[0].length, reviews);
  assert.equal(m.orders[1].length, reviews);
  console.log(
    s.setup.field,
    s.setup.side,
    s.setup.rival,
    'stock exact',
    frames,
    'frames',
    reviews,
    'reviews',
  );
}
function replay(rival: keyof typeof expected) {
  const ref = expected[rival],
    a = new Exercise({ ...first, rival });
  const s = a.state(),
    { view, plan } = s.live!;
  assert.deepEqual(
    [view.tick, view.contact?.observed, view.contact?.received, view.contact?.source],
    [920, 877, 900, 6],
  );
  assert.deepEqual([plan.army.normal, plan.army.options.length], [4, 6]);
  const pick = a.choose(s.version, -1, 5);
  assert.deepEqual(pick.live!.plan.army.options[5].moves, [{ unit: 1, from: 1, to: 2 }]);
  const advanced = a.issue(pick.version, 100);
  assert.equal(advanced.live!.view.tick, 1020);
  const back = a.undo(advanced.version);
  assert.deepEqual(back.live, pick.live);
  const sent = a.issue(back.version, 'end');
  assert.deepEqual(checkResult(sent), ref.moved);
  assert(!sent.comparison);
  assert.deepEqual(sent.last!.reviews[0], advanced.last!.reviews[0]);
  assert.equal(sent.movie!.auto, false);
  const resume = a.undo(sent.version);
  assert(resume.retry && !('movie' in resume) && !('comparison' in resume));
  assert.deepEqual(resume.live, pick.live);
  const normal = a.reset(resume.version);
  assert.deepEqual(normal.live, s.live);
  const done = a.issue(normal.version, 'end');
  assert.deepEqual(checkResult(done), ref.kept);
  assert(done.movie!.auto);
  const c = done.comparison!;
  assert.deepEqual(c.previous, sent.movie);
  const when = [c.own?.tick, c.motion, c.lives, c.points, c.rival?.tick];
  assert.deepEqual(when, ref.changes);
  console.log(
    rival,
    'independent branch results',
    JSON.stringify([checkResult(sent), checkResult(done)]),
    'first differences',
    when,
  );
  console.log('casualties and exits', rival, JSON.stringify([sent.end, done.end]), c.casualties);
  console.log('first opposing order differences', JSON.stringify(c.rival));
  console.log('our first later change', JSON.stringify(c.counter));
  for (const m of [c.previous, done.movie!]) {
    assert(m.councils.length > 0);
    console.log(
      rival,
      m.directive,
      JSON.stringify(m.councils.filter((b) => b.tick === (b.side === 0 ? c.counter?.tick : c.rival?.tick))),
    );
  }
  if (rival === 'balanced-v1') {
    assert.deepEqual(
      [sent.end!.losses, sent.end!.withdrawn, done.end!.losses, done.end!.withdrawn],
      [1043, 93, 613, 0],
    );
  }
  assert.equal(c.casualties, ref.changes[2]);
  stock(done);
}
const cases: Setup[] = [
  { ...first, field: 'v3_mixed_crossing', side: 1, rival: 'neural-v2', start: 420 },
  { ...first, field: 'v4_open_steppe', side: 1, rival: 'maneuvering-v1', start: 720 },
  { ...first, field: 'v4_wooded_valley', side: 0, rival: 'economical-v1', start: 1520 },
];
for (const rival of ['balanced-v1', 'daring-v1'] as const) replay(rival);
for (const s of cases) {
  const a = new Exercise(s);
  const d = a.issue(a.state().version, 'end');
  checkResult(d);
  stock(d);
}
