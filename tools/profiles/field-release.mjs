/** Reconcile the saved games against the actual production runs. No simulations. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'benchmarks/v3/profiles/field-release';
const read = (name) => readFileSync(join(root, name), 'utf8');
const data = (name) => JSON.parse(read(name + '.json'));
const lines = (name) =>
  read(name + '.jsonl')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s));
const sum = (a, fn) => a.reduce((n, x) => n + fn(x), 0);
const omitVersion = ({ digest, field, ...rest }) => rest;

const gates = [7, 8].map((id) => data('field-v' + id));
for (const result of gates) {
  assert.equal(result.status, 'PASS');
  assert.equal(result.checks.length, 7);
  assert(result.checks.every((v) => v.pass));
  assert.equal(result.cases.length, 24);
}
const byGame = new Map();
for (const [i, row] of gates[1].cases.entries()) {
  const old = gates[0].cases[i];
  if (i % 2 === 0) assert.deepEqual(old, row);
  else {
    assert.equal(old.field, 'profiles-v7');
    assert.equal(row.field, 'profiles-v8');
    if (row.id !== 'v3_mixed_crossing') assert.deepEqual(omitVersion(old), omitVersion(row));
    byGame.set([row.id, row.seed, ...row.generals].join('/'), row);
  }
}
assert.equal(byGame.size, 12);
const bridge = data('crossings');
assert.deepEqual(bridge.exposure.map((a) => a.seed).sort(), [18110000, 18110001]);
assert.equal(bridge.matches.length, 4);
for (const e of bridge.exposure) {
  const [old, current] = e.runs;
  assert(old.unsafe > 0 && current.unsafe === 0);
  assert.deepEqual(
    current.outcomes.map((x) => x.seconds),
    [12, 24, 48],
  );
  assert(current.outcomes[1].losses < old.outcomes[1].losses);
  const matches = bridge.matches.filter((x) => x.seed === e.seed);
  assert.equal(matches.length, 2);
  assert.equal(matches[0].winner, matches[1].winner);
  assert.equal(matches[0].tick, matches[1].tick);
  for (const [i, m] of matches.entries()) {
    const match = gates[i].cases.find(
      (x) => x.id === 'v3_mixed_crossing' && x.seed === e.seed && x.field === m.rules,
    );
    assert.equal(m.digest, match.digest);
    assert.equal(m.alive, match.alive);
  }
  console.log('Crossing', e.seed, 'additional survivors', matches[1].alive - matches[0].alive);
}

const games = new Map();
for (const [name, size] of [
  ['initial', 6],
  ['league', 20],
]) {
  const old = data(name + '-v7').cases;
  const rows = data(name + '-v8');
  assert.equal(old.length, size);
  assert.equal(rows.length, size);
  assert.equal(new Set(rows.map((r) => r.game)).size, size);
  for (const [idx, row] of rows.entries()) {
    const { game, v4, suite, sameClock } = row;
    assert.equal(game, old[idx].game);
    assert.equal(idx, row.idx);
    assert.deepEqual(v4, old[idx].v4);
    assert.equal(suite.field, 'profiles-v8');
    assert.equal(suite.restarted, true);
    assert.deepEqual(omitVersion(suite), omitVersion(old[idx].suite));
    assert.equal(sameClock.tick, Math.min(v4.tick, suite.tick));
    for (const key of ['v4', 'suite']) {
      assert(sameClock[key] >= row[key].alive && sameClock[key] <= row[key].initial);
      if (row[key].tick === sameClock.tick) assert.equal(sameClock[key], row[key].alive);
    }
    const key = [row.scenario, game.split('_')[0], ...row.generals].join('/');
    if (byGame.has(key)) assert.equal(byGame.get(key).digest, suite.digest);
    if (games.has(key)) assert.deepEqual(games.get(key), { v4, suite, sameClock });
    games.set(key, { v4, suite, sameClock });
  }
  for (const field of ['v4', 'suite']) {
    const total = (k) => sum(rows, (r) => r[field][k]);
    console.log(name, field, {
      starting: total('initial'),
      atEarlierFinish: sum(rows, (r) => r.sameClock[field]),
      atEnd: total('alive'),
      meanSeconds: total('tick') / size / 20,
      onClock: rows.filter((r) => r[field].tick === 8400).length,
      switches: total('gcSwitches'),
      relief: [total('reliefCompleted'), total('reliefOffered')],
      gaps: total('coverageGaps'),
    });
  }
}
assert.equal(games.size, 24);
const order = lines('order');
assert.equal(new Set(order.map((r) => r.id)).size, 4);
for (const r of order) {
  assert.deepEqual(r.first, {});
  const [a, b] = r.result;
  assert.deepEqual([a.tick, a.winner, a.points], [b.tick, b.winner, b.points]);
  const key = [r.id, r.seed, ...r.modes].join('/');
  assert.equal(a.digest, (byGame.get(key) ?? games.get(key).suite).digest);
}
const valley = data('valley');
const start = order.find((r) => r.id === valley.id).result[0];
assert.equal(start.tick, valley.tick);
assert.deepEqual(
  start.points,
  valley.points.map((s) => Math.round(20 * s)),
);
assert.equal(start.winner, valley.winner);
for (const { tick, contact, action, plan, withoutSight } of valley.exchange) {
  assert(contact.observed < contact.received && contact.received <= tick);
  assert.notDeepEqual(plan, withoutSight);
  assert(action.moved > tick);
}
assert.equal(valley.exchange.length, 6);
const exchange = data('response');
assert.deepEqual([exchange.id, exchange.seed, exchange.field], [valley.id, valley.seed, valley.field]);
assert.deepEqual(exchange.reply.report.flag, exchange.attack.order.i);
assert.deepEqual(exchange.answer.report.flag, exchange.reply.order.i);
for (const [trial, order] of [
  [exchange.noReply, exchange.reply],
  [exchange.noCounter, exchange.answer],
]) {
  assert.equal(trial.commonThrough, order.tick - 1);
  assert.equal(trial.omit.i, order.order.i);
  assert.equal(trial.omit.tick, order.tick);
  assert(
    trial.fire >= order.tick &&
      trial.motion >= order.tick &&
      trial.metre >= trial.motion &&
      trial.losses <= exchange.limit,
  );
  assert.notEqual(trial.finalDigest, exchange.finalDigest);
}
assert.notDeepEqual(exchange.noReply.at111s.plan, exchange.answer.plan);
assert.deepEqual(exchange.noCounter.at111s.plan, exchange.answer.plan);
const contact = data('ridge-contact');
const pair = games.get('v3_contested_ridge/' + contact.game.replaceAll('_', '/'));
assert.equal(contact.trials.length, 2);
for (const [i, key] of ['v4', 'suite'].entries()) {
  const t = contact.trials[i];
  assert.equal(t.digest, pair[key].digest);
  assert.equal(t.field, pair[key].field);
  assert.equal(t.winner, pair[key].win);
  assert.equal(t.final.tick, pair[key].tick);
  assert.equal(sum(t.final.alive, (n) => n), pair[key].alive);
  const sameTime = t.samples.find((s) => s.tick === pair.sameClock.tick);
  assert.equal(sum(sameTime.alive, (n) => n), pair.sameClock[key]);
}
const [original, changed] = contact.trials;
assert.deepEqual(original.samples.at(-1).alive, [613, 929]);
assert.deepEqual(changed.samples.at(-1).alive, [670, 723]);
assert.notEqual(original.winner, changed.winner);

const firstCrossing = '575e3a983259683a120b7ac75eacebeff2ae954c';
const playback = '9c8163a2ab4296f89d4691b8e896aedf68038068';
function verifySaves(browser, revision) {
  assert.equal(browser.length, 10);
  const expected = new Map([
    ['browser', 4],
    ['direct', 2],
    ['upgrade', 2],
    ['offline', 2],
  ]);
  for (const [check, count] of expected) {
    const runs = browser.filter((r) => r.check === check);
    assert.equal(runs.length, count);
    assert.equal(new Set(runs.map((r) => r.id)).size, count);
    assert.equal(new Set(runs.map((r) => r.id.split('-')[0])).size, 2);
    for (const r of runs) {
      assert(r.restored && r.people === 3000 && r.tick >= 121);
      assert.equal(r.field, check === 'upgrade' ? 'profiles-v7' : 'profiles-v8');
      if (check === 'upgrade') assert.equal(r.continuedIn, revision);
      if (check === 'upgrade' || check === 'direct') assert.equal(r.board, 'v3_mixed_crossing');
      if (check === 'offline') assert.equal(r.transport, r.id.startsWith('webkit-') ? 'file' : 'http');
    }
  }
}
verifySaves(lines('browser'), firstCrossing);
const current = lines('playback');
assert(current.every((r) => r.revision === playback));
verifySaves(current.filter((r) => r.check !== 'riders' && r.check !== 'finish'), playback);
const riders = current.filter((r) => r.check === 'riders');
assert.equal(riders.length, 1);
const [cavalry] = riders;
assert.equal(cavalry.board, valley.id);
assert.equal(cavalry.seed, valley.seed);
assert.equal(cavalry.field, valley.field);
assert.deepEqual(cavalry.opts, valley.generals);
assert(cavalry.restored && cavalry.selected === 19 && cavalry.tick >= 986);
assert.match(cavalry.order, /Sweep/);
const complete = current.filter((r) => r.check === 'finish');
assert(complete.some((r) => r.id === 'webkit-phone-web' && r.backend === 'Local'));
for (const r of complete) {
  assert.equal(r.tick, valley.tick);
  assert(r.readout.includes('Control points ' + valley.points.join('–')));
}
console.log('Checked all four listing controls, both exchanges, 21 restored games and the Valley finish.');

const turns = data('orbit');
assert.equal(turns.field, valley.field);
assert.equal(turns.ticks, 58);
assert.deepEqual(
  turns.boards.map((b) => b.map),
  ['v4_wooded_valley', 'v4_open_steppe'],
);
for (const b of turns.boards) {
  const groups = b.results.filter((row) => row.window === 'first').map((r) => r.unit);
  assert.equal(new Set(groups).size, 4);
  const fatigued = b.results.filter((row) => row.window === 'tired').map((r) => r.unit);
  assert.deepEqual([...fatigued, ...b.missing].sort(), groups.sort());
  for (const r of b.results) {
    assert(r.people > 0 && r.tick + turns.ticks - 1 <= b.through);
    assert(r.changed && r.opposite.requestedDegrees < 90);
    assert.equal(r.nullEnd, r.referenceEnd);
    assert.equal(r.referenceEnd, r.uninterruptedEnd);
    if (r.window === 'tired') assert(r.startStamina <= 0.25);
    assert(r.normal.requestedDegrees >= 120);
    for (const t of [r.normal, r.opposite]) {
      assert(t.legTicks > 0 && t.legTicks <= turns.ticks);
      assert(t.movingShots <= t.shots && t.firingTicks <= t.shots);
    }
  }
}
for (const window of ['first', 'tired']) {
  const trials = turns.boards.flatMap((b) => b.results.filter((r) => r.window === window));
  for (const arm of ['normal', 'opposite']) {
    const total = (key) => sum(trials, (r) => r[arm][key]);
    console.log(window, arm, {
      cases: trials.length,
      shots: total('shots'),
      moving: total('movingShots'),
      firingTicks: total('firingTicks'),
      losses: total('lost'),
      meanStaminaSpentPoints: trials.length ? Number(((-100 * total('stamina')) / trials.length).toFixed(3)) : null,
    });
  }
}

// Both controls must match the original league. Always compare the same
// instant before comparing finishes, especially when a match hits the clock.
const study = data('empty-quiver');
const swap = study.mirror;
for (const [generals, baseline, at, arms] of [
  [study.generals, study.baseline, study.commonTime, [study.baseline, study.single, study.ongoing]],
  [swap.generals, swap.original, swap.commonTime, [swap.original, swap.revised]],
]) {
  const key = [study.map, study.seed, ...generals].join('/');
  const { suite } = games.get(key);
  assert.equal(study.field, suite.field);
  assert.equal(baseline.digest, suite.digest);
  assert.equal(baseline.tick, suite.tick);
  assert.equal(baseline.winner, suite.win);
  assert.equal(sum(baseline.alive, Number), suite.alive);
  assert.equal(at.tick, Math.min(...arms.map((a) => a.tick)));
  for (const arm of arms) {
    assert.equal(arm.bows[study.unit], arm.archers);
    assert(arm.control[arm.winner] > arm.control[1 - arm.winner]);
  }
}
assert.equal(study.original.tick, study.before.tick + 1);
assert.equal(study.original.stock, 0);
assert.equal(study.revised.target[0], study.original.target[0]);
assert.equal(study.revised.target[1], study.revised.z);
assert(study.original.target[1] < study.revised.target[1]);
assert.equal(study.reissued.once, study.original.target[1]);
assert(study.original.tick < study.firstMotion && study.firstMotion < study.firstLossDifference);
assert.deepEqual(study.ongoing.control, study.baseline.control);
assert.deepEqual(study.single.control, study.baseline.control);
assert.equal(swap.first.stock, 0);
assert.notEqual(swap.original.winner, swap.revised.winner);
console.log(
  'Archers at the first finish',
  ...[study.commonTime.ordinary, study.commonTime.once, study.commonTime.continuous].map(
    (a) => a.bows[study.unit],
  ),
);
console.log(
  'All foot archers with Generals exchanged at tick',
  swap.commonTime.tick,
  ...[swap.commonTime.ordinary, swap.commonTime.revised].map((a) => sum(Object.values(a.bows), Number)),
);
