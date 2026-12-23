/** A second reconstruction without the exercise, its replay recorder or a
 * changed policy. Use this only on the two published examples. No learning
 * or live policy reads the scoring clock history or the opponent's orders. */
import { strict as assert } from 'node:assert';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { field } from '../../../apps/web/src/desk/engine.js';
import { first, type Setup } from '../../../apps/web/src/desk/rules.js';
import { finish } from '../../../apps/web/src/desk/report.js';

const directory = process.argv[2];
assert(directory);
mkdirSync(directory, { recursive: true });
const valley = process.argv.includes('--valley');
const setup: Setup = valley
  ? { field: 'v4_wooded_valley', side: 1, start: 720, seed: 19010002, rival: 'balanced-v1' }
  : { ...first, rival: 'balanced-v1' };
const job = valley
  ? { order: 820, focus: 0, tick: 1920, slot: 0, unit: 13, replace: 'spread' }
  : { order: 920, focus: 2, tick: 1420, slot: 1, unit: 8, replace: 'combine' };
const { tick, unit } = job;
const reduce = (n: number) => Math.round(n * 1000) / 1000;

function sample(w: BattleSimulation) {
  const m = w.mission!.current,
    g = m.groups[unit],
    f = w.formations[unit];
  const a = g.field!,
    o = a.order;
  const dx = g.goalX - f.centroidX,
    dz = g.goalZ - f.centroidZ;
  const { contacts, taken, damage, deflected, harrying, braced, supported } = a.stats;
  return {
    tick: w.tick,
    at: g.assignedAt,
    x: reduce(f.centroidX),
    z: reduce(f.centroidZ),
    task: o.task,
    method: o.method,
    partner: o.partner,
    slot: o.issuer?.slot,
    goal: [reduce(g.goalX), reduce(g.goalZ)],
    distance: reduce(Math.hypot(dx, dz)),
    intent: g.intent,
    why: g.reason,
    inside: a.inside,
    alive: f.aliveCount,
    routing: f.isRouting,
    action: {
      spent: g.stats.spent,
      blocks: g.stats.blocks,
      contacts,
      taken,
      damage,
      deflected,
      harrying,
      braced,
      supported,
    },
    control: [...m.score.controlTicks!],
  };
}
function review(w: BattleSimulation) {
  const s = w.mission!.current;
  return ([0, 1] as const).map((side) => {
    const g = s.generalDecision!.sides[side];
    assert(!g.neuralFallback && g.vision === 'fair-reports');
    const accepted = g.recipients
      .filter((r) => r.accepted)
      .map((r) => {
        const o = s.groups[r.groupIndex].field!.order;
        return {
          unit: r.groupIndex,
          slot: o.issuer!.slot,
          method: o.method,
          task: o.task,
          partner: o.partner,
          x: o.x,
          z: o.z,
        };
      })
      .sort((a, b) => a.unit - b.unit);
    return { id: g.chain!.directive, focus: g.chain!.focus, accepted };
  });
}
function simulate(replace: boolean) {
  const signs: { tick: number; prior: string; vote: number; empty: number }[] = [];
  const normal = policyFor('neural-v2'),
    other = policyFor(setup.rival);
  let directed = 0;
  const policy: Council = {
    fingerprint: 'command-desk-v1',
    pick(...args) {
      const [b, slot, duty, units, options] = args;
      assert(b.v.vision === 'fair-reports');
      if (b.v.side !== setup.side) return other.pick(...args);
      const vote = normal.pick(...args);
      if (b.v.tick === job.order && slot === -1) {
        const index = options.findIndex((q) => q.id === 'reinforce' && 'focus' in q && q.focus === job.focus);
        assert(index >= 0);
        directed++;
        return { ...vote, index };
      }
      if (b.v.tick !== tick || slot !== job.slot) return vote;
      const empty = normal.pick(b, slot, duty, units, options, undefined);
      assert.equal(options[vote.index].id, 'near');
      assert.equal(options[empty.index].id, job.replace);
      signs.push({ tick: b.v.tick, prior: digestState([args, vote]), vote: vote.index, empty: empty.index });
      return { ...vote, index: replace ? empty.index : vote.index };
    },
  };
  const w = new BattleSimulation(field(setup), false, undefined, undefined, policy);
  while (w.tick < tick - 1) w.step();
  const prefix = w.getStateDigest();
  const marks = [sample(w)];
  const intervals: { tick: number; end: number; at: number; intent: string; why: string }[] = [];
  const records: { tick: number; teams: ReturnType<typeof review> }[] = [];
  const path: { x: number[]; z: number[]; alive: number[]; control: number[] }[] = [];
  let initial: ReturnType<typeof review> | undefined,
    inside = 0,
    nearest = Infinity,
    travel = 0,
    until = 0;
  let reassigned = 0;
  let lastX = w.formations[unit].centroidX,
    lastZ = w.formations[unit].centroidZ;
  while (w.winnerArmyId < 0) {
    w.step();
    const m = w.mission!.current,
      g = m.groups[unit],
      f = w.formations[unit];
    path.push({
      x: w.tick % 5 ? [] : w.formations.map((q) => q.centroidX),
      z: w.tick % 5 ? [] : w.formations.map((q) => q.centroidZ),
      alive: w.formations.map((q) => q.aliveCount),
      control: [...m.score.controlTicks!],
    });
    if (w.tick % 100 === 20) {
      const teams = review(w);
      if (w.tick === tick) initial = teams;
      records.push({ tick: w.tick, teams });
    }
    if (w.tick > tick + 1200) continue;
    if (
      w.tick === tick ||
      w.tick === tick + 5 ||
      w.tick === tick + 25 ||
      (w.tick - tick) % 100 === 0 ||
      w.tick - tick === 399
    )
      marks.push(sample(w));
    const last = intervals.at(-1);
    if (last && last.at === g.assignedAt && last.intent === g.intent && last.why === g.reason)
      last.end = w.tick;
    else intervals.push({ tick: w.tick, end: w.tick, at: g.assignedAt, intent: g.intent, why: g.reason });
    if (w.tick > tick && g.assignedAt !== marks[1].at && !reassigned) reassigned = w.tick;
    if (
      !reassigned &&
      w.tick < tick + 400 &&
      f.aliveCount &&
      !f.isRouting &&
      g.rally?.phase !== 'reforming' &&
      until === w.tick - tick
    ) {
      if (until) travel += Math.hypot(f.centroidX - lastX, f.centroidZ - lastZ);
      nearest = Math.min(nearest, Math.hypot(f.centroidX - g.goalX, f.centroidZ - g.goalZ));
      inside += g.field!.inside;
      until++;
    }
    lastX = f.centroidX;
    lastZ = f.centroidZ;
  }
  assert.equal(directed, 1);
  assert.equal(signs.length, 1);
  assert(initial && until > 0);
  const r = finish(w, setup.side);
  const ref = valley
    ? [7206, 2313, 2400, 973, 0]
    : replace
      ? [6131, 2400, 2100, 830, 0]
      : [8325, 1744, 2400, 1043, 93];
  assert.deepEqual([r.tick, r.own, r.other, r.losses, r.withdrawn], ref);
  const report = {
    replace,
    prefix,
    vote: signs[0],
    initial,
    reassigned,
    until,
    travel: reduce(travel),
    nearest: reduce(nearest),
    inside,
    marks,
    intervals,
    ending: r,
  };
  return { report, path, records };
}
const a = simulate(false),
  b = simulate(true);
assert.equal(a.report.prefix, b.report.prefix);
assert.deepEqual(a.report.vote, b.report.vote);
assert.deepEqual(a.report.marks[0], b.report.marks[0]);
assert.deepEqual(a.report.initial[1 - setup.side], b.report.initial[1 - setup.side]);
const focus = (x: typeof a) => x.report.initial[setup.side].accepted.filter((q) => q.unit === unit);
const remaining = (x: typeof a) => x.report.initial[setup.side].accepted.filter((q) => q.unit !== unit);
assert.deepEqual(remaining(a), remaining(b));
assert.notDeepEqual(focus(a), focus(b));
function firstFrame(keys: ('x' | 'z' | 'alive' | 'control')[]) {
  for (let i = 0; i < Math.min(a.path.length, b.path.length); i++) {
    const units = keys.flatMap((k) => a.path[i][k].flatMap((v, j) => (v === b.path[i][k][j] ? [] : [j])));
    if (units.length) return { tick: i + tick, indices: [...new Set(units)] };
  }
  return null;
}
const movement = firstFrame(['x', 'z']),
  people = firstFrame(['alive']),
  control = firstFrame(['control']);
function firstChange(side: number, skip: number) {
  for (let i = skip; i < Math.min(a.records.length, b.records.length); i++) {
    const x = a.records[i],
      y = b.records[i];
    assert.equal(x.tick, y.tick);
    if (JSON.stringify(x.teams[side].accepted) !== JSON.stringify(y.teams[side].accepted))
      return { tick: x.tick, with: x.teams[side], alternative: y.teams[side] };
  }
  return null;
}
const reply = firstChange(1 - setup.side, 0),
  own = firstChange(setup.side, 1);
assert.deepEqual(
  [movement?.tick ?? null, people?.tick ?? null, control?.tick ?? null, reply?.tick ?? null],
  valley ? [null, null, null, null] : [1425, 1934, 2428, 2520],
);
const path = join(directory, (valley ? 'valley' : 'ridge') + '.json');
const data = { setup, job, movement, people, control, reply, own, original: a.report, alternative: b.report };
const text = JSON.stringify(data, null, 2) + '\n';
if (existsSync(path)) assert.equal(readFileSync(path, 'utf8'), text);
else writeFileSync(path, text, { flag: 'wx' });
console.log(path, movement, people, control, reply?.tick, own?.tick);
