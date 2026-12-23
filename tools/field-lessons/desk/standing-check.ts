/** Two complete examples and two controls. Each pair reuses an ordinary
 * interactive pause. Finishing normally after returning must reproduce the
 * baseline on both armies, including every replay frame and council. */
import assert from 'node:assert/strict';
import { Exercise } from '../../../apps/web/src/desk/engine.js';
import { first, type Setup } from '../../../apps/web/src/desk/rules.js';
import { type Instruction } from '../../../apps/web/src/desk/standing.js';
import { suggestion, pathNotes } from '../../../apps/web/src/desk/standing-panel.js';
import { notes } from '../../../apps/web/src/desk/aftermath.js';

const cases: [Setup, Instruction][] = [
  [first, suggestion],
  [
    { ...first, rival: 'balanced-v1' },
    { ...suggestion, sector: 2 },
  ],
  [
    { ...first, field: 'v4_wooded_valley', seed: 53001000, rival: 'balanced-v1', side: 1 },
    { ...suggestion, trigger: 'sighting', reply: 'press' },
  ],
  [
    { ...first, start: 20 },
    { sector: -1, trigger: 'losses', reply: 'press', seconds: 30 },
  ],
];
for (const [i, [setup, rule]] of cases.entries()) {
  if (process.argv[2] && i !== Number(process.argv[2])) continue;
  const progress = new Set<number | undefined>();
  const e = new Exercise(setup, (_tick, _from, _target, battle) => progress.add(battle));
  let s = e.state();
  if (i === 2) {
    s = e.issue(s.version, 100);
    const army = s.live!.plan.army;
    const pick = army.options.findIndex((_, j) => j !== army.normal);
    assert(pick >= 0);
    s = e.choose(s.version, -1, pick);
    assert.equal(s.remainingUndo, 1);
  }
  const before = structuredClone(s);
  assert.throws(() => e.standing(s.version + 1, rule));
  assert.throws(() => e.standing(s.version, { ...rule, seconds: -1 } as unknown as Instruction));
  assert.deepEqual(e.state(), before);
  const trial = structuredClone(e.standing(s.version, rule));
  assert(progress.has(1) && progress.has(2));
  assert(
    !trial.live && !trial.remainingUndo && trial.movie && trial.end && trial.comparison && trial.standing,
  );
  const { previous, own, rival, counter, motion, casualties, points } = trial.comparison;
  const { execution, assigned, ordinary, without, ...receipt } = trial.standing;
  const act = receipt.order;
  assert.doesNotMatch(
    JSON.stringify(trial),
    /"(?:consultations|prior|memory|evidence|board|snapshot|samples|logits)":/,
  );
  assert(!trial.moments && !trial.trial);
  assert.deepEqual(receipt.rule, rule);
  assert.equal(receipt.start, s.live!.view.tick);
  assert(trial.activity && !before.activity);
  const tracks = trial.activity;
  assert.deepEqual(
    tracks.map((t) => t.unit),
    [...new Set([...(act?.transfers ?? []), ...assigned, ...without].map((x) => x.unit))],
  );
  for (const m of tracks) {
    for (const v of [m.now, m.then]) {
      assert.equal(
        v.sequence.reduce((n, a) => n + a.duration, 0),
        m.ticks,
      );
      assert(v.support <= v.fired && v.meanInside >= 0 && v.secondsInside <= m.ticks / 20);
    }
  }
  if (i === 0) {
    const [spears, reserve] = tracks;
    assert.equal(spears.ticks, 272);
    assert.equal(spears.now.nearest?.toFixed(3), '30.516');
    assert.equal(reserve.now.nearest, undefined);
    assert.deepEqual(spears.stop, ['unavailable', 'paired']);
    assert.deepEqual(
      [spears.now.blocked, spears.now.from, spears.now.present, spears.now.secondsInside],
      [160, 200, 129, 13.6],
    );
    assert.equal((spears.now.meanInside * 13.6).toFixed(2), '2460.85');
    assert.equal(spears.now.travel.toFixed(3), '13.093');
    assert.equal(reserve.ticks, 100);
  } else if (i === 1) {
    const [mounted] = tracks;
    assert.equal(mounted.ticks, 400);
    assert.equal(mounted.now.nearest?.toFixed(3), '87.725');
    assert.equal(mounted.then.nearest?.toFixed(3), '43.858');
    assert.deepEqual(
      [mounted.now.fired, mounted.then.fired, mounted.now.support, mounted.then.support],
      [303, 324, 0, 51],
    );
    assert.deepEqual(mounted.now.sequence, [{ intent: 'circle', duration: 400 }]);
  }
  console.log('Activity', i, JSON.stringify(tracks));
  if (i <= 1) {
    assert(act?.changed);
    const signal = act.signal;
    assert.deepEqual(
      [signal.source, signal.observed, signal.received, act.tick],
      i ? [6, 1660, 1680, 1720] : [5, 940, 960, 1020],
    );
    assert.equal(receipt.blocked, i ? 2 : 0);
    assert.deepEqual(act.transfers, i ? [{ unit: 5, from: 0, to: 2 }] : [{ unit: 1, from: 1, to: 0 }]);
    assert.deepEqual(
      [own?.tick, motion, casualties, points, rival?.tick, counter?.tick],
      i ? [1720, 1840, 1852, 2600, 2220, 2320] : [1020, 1025, 1175, 1958, 1820, 1920],
    );
    const a = trial.end,
      b = previous.result;
    assert.deepEqual(
      [a.tick, a.own, a.other, a.losses, b.tick, b.own, b.other, b.losses],
      i ? [3726, 0, 2400, 616, 3464, 0, 2400, 613] : [5921, 2400, 2140, 762, 5394, 0, 2400, 809],
    );
    const moved = execution.find((x) => x.unit === act.transfers[0].unit);
    assert(moved && moved.slot === signal.sector);
    assert.equal(assigned.length, execution.length);
    assert.equal(without.length, ordinary.length);
  }
  if (i === 2) assert(!previous.auto && !trial.movie.auto);
  if (i === 3) {
    assert(!act && !receipt.first);
    assert.deepEqual(previous, trial.movie);
  }
  console.log(
    i,
    JSON.stringify({
      receipt,
      with: trial.end,
      without: previous.result,
      orders: pathNotes(trial.standing, true),
      ordinary: pathNotes(trial.standing, false),
    }),
  );
  assert.match(notes(trial), /Without standing order/);
  assert.match(notes(trial), /With standing order/);
  assert.throws(() => e.reset(trial.version));
  assert.throws(() => e.choose(trial.version, -1, 0));
  assert.throws(() => e.undo(trial.version));
  assert.throws(() => e.issue(trial.version, 'end'));
  assert.throws(() => e.standing(trial.version, rule));
  const again = e.original(trial.version);
  assert.deepEqual({ ...again, version: s.version }, before);
  const direct = e.issue(again.version, 'end');
  assert.deepEqual(previous, direct.movie);
  const back = e.undo(direct.version);
  assert.deepEqual(back.live, before.live);
  console.log(i, 'restored and verified against ordinary play');
}
