/** A paired audit of two player permissions using the actual exercise.
 * Keep the typed recording inside this process. Publish the decision,
 * orders, trajectory comparisons, result and full replay digests. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Exercise } from '../../../../apps/web/src/desk/engine.js';
import { first, type Setup } from '../../../../apps/web/src/desk/rules.js';
import { suggestion, receipt } from '../../../../apps/web/src/desk/standing-panel.js';
import { differences } from '../../../../apps/web/src/desk/reconsider.js';
import type { Replay, Work } from '../../../../apps/web/src/desk/comparison.js';
import type { Instruction, Standing } from '../../../../apps/web/src/desk/standing.js';

const strict: Instruction = { trigger: 'pressure', sector: -1, reply: 'reinforce', seconds: 60 };
const local: Instruction = { ...strict, fallback: 'local' };
assert.deepEqual(strict, suggestion);
const fields = ['v3_contested_ridge', 'v4_wooded_valley', 'v4_open_steppe', 'v3_mixed_crossing'] as const;
function game(i: number, example: boolean): Setup {
  const k = Math.floor(i / 16),
    r = Math.floor((i % 16) / 8);
  return {
    ...first,
    field: fields[k],
    side: i % 2 === 0 ? 0 : 1,
    rival: r ? 'balanced-v1' : 'daring-v1',
    seed: (example ? 56000000 : 62000000) + 10000 * k + 1000 * r + Math.floor((i % 8) / 2),
    start: 920,
  };
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function motion(a: Replay, b: Replay, unit: number, when: number, q: Standing) {
  const j = 3 * unit;
  // Compare that formation for at most 20 seconds and stop before
  // either arm replaces the assignment or loses the unit.
  const stop = [when + 400, a.result.tick, b.result.tick];
  for (const run of [q.execution, q.ordinary]) {
    const tracking = run.find((r) => r.unit === unit);
    if (tracking) {
      if (tracking.replaced) stop.push(tracking.replaced - 1);
      if (tracking.lost) stop.push(tracking.lost - 1);
    }
  }
  for (const r of [a, b]) {
    const later = r.orders[r.groups[unit].side as 0 | 1].find(
      (x) => x.tick > when && x.units.some((u) => u.unit === unit),
    );
    if (later) stop.push(later.tick - 1);
  }
  const until = Math.min(...stop);
  const right = new Map(b.frames.map((f) => [f.tick, f.bodies]));
  let firstAt: number | null = null,
    max = 0,
    seen = 0;
  for (const frame of a.frames) {
    const t = frame.tick,
      v = right.get(t);
    if (t <= when || t > until || !v || t % 10 !== 0) continue;
    const u = frame.bodies;
    if (!u[j + 2] || !v[j + 2]) break;
    const d = Math.hypot(u[j] - v[j], u[j + 1] - v[j + 1]);
    seen++;
    if (d > 0.001 && firstAt === null) firstAt = t;
    max = Math.max(d, max);
  }
  return { unit, name: a.groups[unit].name, through: until, samples: seen, firstAt, max };
}

function one(i: number, example: boolean) {
  const setup = game(i, example);
  const exercise = new Exercise(setup);
  const snap = structuredClone(exercise.state());
  const fixture = { setup, index: i };
  if (!snap.live) {
    assert(snap.end);
    return { ...fixture, early: snap.end };
  }
  function play(rule: Instruction) {
    const before = exercise.state();
    assert.deepEqual(before.live, snap.live);
    const result = exercise.standing(before.version, rule);
    const { movie, standing: q, comparison: c } = result;
    assert(movie && q && c && c.previous.auto && movie.auto);
    const { assigned, without, execution, ordinary, ...record } = q;
    const option = q.order,
      base = c.previous;
    const label = receipt(q, movie);
    const inScope = (w: Work) => w.slot === option?.signal.sector;
    const diff = differences(without.filter(inScope), assigned.filter(inScope));
    const changed = [...new Set([...diff.before, ...diff.after].map((x) => x.unit))].sort((a, b) => a - b);
    const omitted = diff.before.filter((x) => !diff.after.some((y) => x.unit === y.unit)).map((x) => x.unit);
    const replacements = diff.after.map((x) => x.unit);
    if (option?.local) {
      assert.equal(rule.fallback, 'local');
      assert(!option.transfers.length && option.local.options.includes(option.local.choice));
    } else if (option) assert(option.transfers.length);
    if (!option?.changed) assert.deepEqual(movie, base);
    const travel = changed.map((unit) => motion(movie, base, unit, option!.tick, q));
    const effect = {
      own: c.own?.tick,
      rival: c.rival?.tick,
      counter: c.counter?.tick,
      motion: c.motion,
      losses: c.casualties,
      points: c.points,
      until: c.until,
    };
    const released = { ending: base.result, digest: digest(base) };
    const observed = {
      record,
      assigned,
      without,
      changed,
      omitted,
      replacements,
      travel,
      effect,
      text: label,
      ending: movie.result,
      digest: digest(movie),
    };
    assert.deepEqual(exercise.original(result.version).live, snap.live);
    return { released, observed };
  }
  const waiting = play(strict),
    delegated = play(local);
  assert.deepEqual(waiting.released, delegated.released, 'The repeated control changed');
  const a = waiting.observed,
    b = delegated.observed;
  const reply = b.record.order;
  assert.deepEqual(a.record.first, b.record.first, 'Different first report');
  if (!reply?.local) {
    assert.equal(a.digest, b.digest, 'No local intervention should change play');
    assert.deepEqual(a.record.order, reply);
  } else {
    assert(!a.record.order || a.record.order.tick > reply.tick, 'Overrode a legal reinforcement');
  }
  return { ...fixture, released: waiting.released, strict: a, local: b };
}

const root = process.argv[2],
  worker = Number(process.argv[3]),
  total = Number(process.argv[4]);
const example = process.argv[5] === '--example';
assert(
  root &&
    Number.isInteger(total) &&
    total >= 1 &&
    total <= 64 &&
    Number.isInteger(worker) &&
    worker >= 0 &&
    worker < total,
);
assert(!process.argv[5] || example);
mkdirSync(root, { recursive: true });
const start = Date.now();
for (let i = worker; i < 64; i += total) {
  const name = join(root, String(i).padStart(2, '0') + '.json');
  if (existsSync(name)) {
    const old = JSON.parse(readFileSync(name, 'utf8'));
    assert.deepEqual(old.setup, game(i, example));
    assert.equal(old.index, i);
    continue;
  }
  const r = one(i, example);
  writeFileSync(name, JSON.stringify(r) + '\n', { flag: 'wx' });
  console.log(
    i,
    r.setup.field,
    r.setup.side,
    'local' in r
      ? [
          r.local.record.order?.local?.choice ?? '-',
          r.local.changed.length,
          r.strict.changed.length,
          r.strict.ending.winner,
          r.local.ending.winner,
        ].join('/')
      : 'early',
    ((Date.now() - start) / 1000).toFixed(1) + 's',
  );
}
