/** Use an already recorded index to locate, never to rank, this observation.
 * Observe only the actual board supplied to pick. Later physical samples
 * explain the two examples, never the policy. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { digestState } from '@battlelab/simulation-core';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import { initial, council, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { dispatch, type Fixture } from './field-menu.js';
import { teamFor, timingMatch } from './timing-match.js';
import type { inspect } from './timing-follow.js';

const root = 'benchmarks/v3/chain/field-credit/timing/step40/four-bells';
const modelPath = process.argv.slice(2).find((s) => !s.startsWith('--'));
const model = modelPath
  ? readFileSync(modelPath)
  : gunzipSync(readFileSync(join(root, '../../decision-40.json.gz')));
const pin = createHash('sha256').update(model).digest('hex');
const player = council(parseBundle(JSON.parse(model.toString('utf8'))));
type Record40 = Fixture & { other: string; trials: Record<'decision' | 'once', ReturnType<typeof inspect>> };
const starts: Record40[] = [];
for (const part of JSON.parse(readFileSync(join(root, 'games.json'), 'utf8'))) {
  const raw = gunzipSync(readFileSync(join(root, part.file)));
  assert.equal(createHash('sha256').update(raw).digest('hex'), part.sha256);
  starts.push(
    ...raw
      .toString('utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
  );
}
assert.equal(starts.length, 160);

function read(job: Fixture, record: ReturnType<typeof inspect>, keep: boolean, full: boolean) {
  const natural = teamFor(job, player, player);
  const first = record.first;
  assert(first);
  function description(args: Parameters<Council['pick']>, p: ReturnType<Council['pick']>) {
    const [b, slot, duty, units, menu, prior] = args;
    const obs = observe(b, slot, duty, units, menu);
    const before = prior ?? initial(slot);
    const sight = b.v.groups.find((g) => g.relation === 'other');
    const reports = b.v.dispatches.filter((d) => units.some((u) => u.index === d.source));
    const action = menu[p.index];
    assert('orders' in action);
    const other = menu.findIndex((q) => q.id === 'continue' && 'orders' in q && !q.orders.length);
    assert(other >= 0 && action.id === first!.from && duty === first!.duty && p.memory?.length === 24);
    const details = action.orders.map((o) => {
      const u = units.find((x) => x.index === o.groupIndex)!;
      assert(u && !u.locked && u.available);
      return {
        id: u.id,
        role: u.role,
        people: u.people,
        stalled: u.stalled,
        traffic: u.traffic,
        energy: u.energy,
        stress: u.stress,
        inside: u.inside,
        method: u.method,
        to: o.method,
        paired: !!u.partner,
        link: o.partner >= 0,
        task: u.assignment,
        next: o.task,
        lastAssigned: u.lastAssigned,
        old: [u.goal.x, u.goal.z],
        new: [o.x, o.z],
        position: [u.x, u.z],
        distance: Math.hypot(u.x - u.goal.x, u.z - u.goal.z),
        change: Math.hypot(o.x - u.goal.x, o.z - u.goal.z),
      };
    });
    return {
      tick: b.v.tick,
      slot,
      duty,
      from: action.id,
      tactical: obs.plans.map((_, i) => menu[i].id),
      request: other,
      input: digestState([obs, before]),
      output: digestState([p.memory, p.logits]),
      friendlyInside: b.v.own.inside,
      report: sight ? { people: sight.people, x: sight.x, z: sight.z } : null,
      dispatch: reports.map((d) => d.cause),
      logits: p.logits,
      lead: p.logits[p.index] - p.logits[other],
      details,
      features: full ? { obs, prior: before } : undefined,
    };
  }
  let observation: ReturnType<typeof description> | undefined;
  const control: Council = {
    fingerprint: natural.fingerprint,
    pick(...args) {
      const [b, slot] = args;
      const p = natural.pick(...args);
      if (b.v.side !== job.seat || b.v.tick !== first.tick || slot !== first.slot) return p;
      assert(!observation);
      observation = description(args, p);
      return keep ? { ...p, index: observation.request } : p;
    },
  };
  type Frame = {
    t: number;
    body: string;
    men: number[];
    inside: number[];
    points: number[];
    x: number;
    z: number;
    intent: string;
    task: string;
  };
  const frames: Frame[] = [];
  const orders: { t: number; arm: number; hash: string }[] = [];
  const m = timingMatch(
    job,
    control,
    full
      ? {
          issued(w) {
            for (const arm of [0, 1] as const) {
              const { work } = dispatch(w, arm);
              orders.push({ t: w.tick, arm, hash: digestState(work) });
            }
          },
          moved(w) {
            if (w.tick < first.tick - 1) return;
            const target = w.formations[first.tasks[0]],
              s = w.mission!.current;
            const g = s.groups[target.index];
            const men = [0, 0],
              inside = [0, 0];
            const body = w.formations.map((f) => {
              men[f.armyId] += f.aliveCount;
              inside[f.armyId] += s.groups[f.index].field!.inside;
              return [f.centroidX, f.centroidZ];
            });
            frames.push({
              t: w.tick,
              body: digestState(body),
              men,
              inside,
              points: s.score.controlTicks!.slice(),
              x: target.centroidX,
              z: target.centroidZ,
              intent: g.intent,
              task: g.field!.order.task,
            });
          },
        }
      : undefined,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(m)), record.match, 'Unexpected replay');
  assert(observation !== undefined);
  return { observation: observation as ReturnType<typeof description>, frames, orders };
}

const rows = [];
for (const r of starts) {
  assert(r.other === pin && r.id === 'neon_four_bells_standard');
  const { seed, seat, id, rival } = r;
  const job = { seed, seat, id, rival };
  const old = r.trials.decision,
    once = r.trials.once;
  if (!old.first) {
    assert.deepEqual(old, once);
    rows.push(job);
    continue;
  }
  const full = seat === 1 && (seed === 36004003 || seed === 36004006);
  const a = read(job, old, false, full);
  const out = { ...job, view: a.observation };
  if (!full) {
    rows.push(out);
    continue;
  }
  const b = read(job, once, true, true);
  assert.deepEqual(a.observation, b.observation);
  assert.deepEqual(a.frames[0], b.frames[0]);
  const keys = ['body', 'men', 'inside', 'points', 'intent', 'task'] as const;
  const delta = (key: (typeof keys)[number]) => {
    const i = a.frames.findIndex(
      (f, i) => b.frames[i] && JSON.stringify(f[key]) !== JSON.stringify(b.frames[i][key]),
    );
    return i < 0 ? null : { t: a.frames[i].t, current: a.frames[i], kept: b.frames[i] };
  };
  const firstOrder = (army: number) =>
    a.orders.find((o, i) => o.arm === army && b.orders[i] && b.orders[i].hash !== o.hash)?.t;
  const detail = {
    firstOwn: firstOrder(seat),
    firstRival: firstOrder(1 - seat),
    differences: Object.fromEntries(keys.map((k) => [k, delta(k)])),
    final: [old.match.base, once.match.base],
  };
  assert.equal(detail.firstOwn, old.first.tick);
  console.log(
    seed,
    seat,
    detail.firstRival,
    keys.map((key) => [key, detail.differences[key]?.t]),
  );
  rows.push({ ...out, detail });
}
const path = join(root, 'opportunities.json');
const raw = JSON.stringify(rows, (_k, v) => (typeof v === 'number' ? Number(v.toFixed(8)) : v)) + '\n';
if (process.argv.includes('--archive')) writeFileSync(path, raw);
else assert.equal(readFileSync(path, 'utf8'), raw);
console.log('All 160 pairs accounted for');
