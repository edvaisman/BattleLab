/** One change per world. Do not hand the trace or world to the actors. */
import assert from 'node:assert/strict';
import { type BattleSimulation, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { episode, type Job } from './curriculum.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import type { DirectivePlan } from '../../packages/simulation-core/src/v3/chain/types.js';

export function bestPress(options: Pick<DirectivePlan, 'id'>[], logits: number[]) {
  assert.equal(options.length, logits.length);
  let index = -1;
  options.forEach((o, i) => {
    assert(Number.isFinite(logits[i]));
    if (o.id === 'press' && (index < 0 || logits[i] > logits[index])) index = i;
  });
  return index;
}
function read(w: BattleSimulation, side: ArmyId) {
  const m = w.mission!.current,
    a = m.generalDecision!.sides[side],
    c = a.chain;
  assert(a.vision === 'fair-reports' && !a.neuralFallback);
  const work = a.recipients
    .filter((r) => r.accepted)
    .map((r) => {
      const g = m.groups[r.groupIndex],
        o = g.field!.order;
      assert(!g.lock && g.assignedAt === w.tick);
      return [r.groupIndex, g.goalX, g.goalZ, o.task, o.method, o.partner];
    });
  return {
    tick: a.lastReviewTick,
    plan: c?.directive ?? a.planId,
    focus: c?.focus,
    memory: digestState(c?.memory),
    roster: digestState(c?.commanders.map((k) => k.members)),
    tactics: c?.commanders.map((k) => k.tactic),
    count: work.length,
    orders: digestState(work),
  };
}
function positions(w: BattleSimulation, side: ArmyId) {
  const g = w.mission!.current.groups;
  return w.formations
    .filter((f) => f.armyId === side)
    .map((f) => [f.centroidX, f.centroidZ, g[f.index].field!.inside]);
}
type Point = ReturnType<typeof positions>;
type Moment = ReturnType<typeof read>;
type Event = {
  tick: number;
  natural: string;
  focus: number;
  transfers: number;
  newFocus: number;
  gap: number;
  prefix: string;
  inputs: string;
  sight?: number;
  phases: { own: Moment; enemy: Moment }[];
  points: Point[];
};
function run(job: Job, change?: number) {
  const side = job.rewardSeat,
    rival = side === 0 ? 1 : 0;
  const events: Event[] = [];
  let prefix = '',
    tickBefore = -1,
    edits = 0;
  const result = episode(job, {
    general(args, vote) {
      const [b, slot, duty, units, options, previous] = args,
        tick = b.v.tick;
      if (change !== undefined && tick !== change) return vote.index;
      const plans = options as DirectivePlan[],
        proposed = bestPress(plans, vote.logits);
      if (proposed < 0) return vote.index;
      assert(slot === -1 && tick === tickBefore + 1 && prefix.length === 16);
      const selected = plans[vote.index],
        alternative = plans[proposed];
      assert(
        selected.id !== 'press' &&
          alternative.id === 'press' &&
          alternative.focus >= 0 &&
          !alternative.transfers.length,
      );
      const inputs = digestState([observe(b, slot, duty, units, options), previous, plans, vote]);
      events.push({
        tick,
        natural: selected.id,
        focus: selected.focus,
        transfers: selected.transfers.length,
        newFocus: alternative.focus,
        gap: vote.logits[vote.index] - vote.logits[proposed],
        prefix,
        inputs,
        sight: b.contact?.observed,
        phases: [],
        points: [],
      });
      if (tick === change) {
        edits++;
        return proposed;
      }
      return vote.index;
    },
    step(w) {
      if (w.tick % 100 === 19 && (change === undefined || w.tick + 1 === change)) {
        prefix = w.getStateDigest();
        tickBefore = w.tick;
      }
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i],
          elapsed = w.tick - e.tick;
        if (elapsed > 200) break;
        if (elapsed < 100) e.points.push(positions(w, side));
        if (elapsed % 100 === 0) e.phases.push({ own: read(w, side), enemy: read(w, rival) });
      }
    },
  });
  if (change === undefined)
    assert.equal(events.length, result.telemetry[side ? 'seat1' : 'seat0'].pressAvail);
  else assert(edits === 1 && events.length === 1 && events[0].tick === change);
  return { result, events };
}
function compare(x: Event, y: Event) {
  const { phases: a, points: p, ...setup } = x,
    { phases: b, points: q, ...other } = y;
  assert.deepEqual(setup, other);
  assert.deepEqual(a[0].enemy, b[0].enemy);
  const s = a[0].own,
    t = b[0].own;
  assert(
    s.tick === x.tick &&
      t.tick === x.tick &&
      s.plan === x.natural &&
      t.plan === 'press' &&
      s.focus === x.focus &&
      t.focus === x.newFocus,
  );
  assert.equal(s.memory, t.memory);
  if (!x.transfers) assert.equal(s.roster, t.roster);
  const common = Math.min(p.length, q.length);
  assert(common > 0 && common <= 100);
  const first = (columns: number[]) =>
    p.slice(0, common).findIndex((pt, i) => pt.some((u, j) => columns.some((k) => u[k] !== q[i][j][k])));
  const response = (i: number, team: 'own' | 'enemy') => {
    if (!a[i] || !b[i]) return null;
    const orig = a[i][team],
      alt = b[i][team];
    // No fresh order evidence from a side that did not review at this time.
    if (orig.tick !== x.tick + 100 * i || alt.tick !== orig.tick) return null;
    return { plan: orig.plan !== alt.plan || orig.focus !== alt.focus, orders: orig.orders !== alt.orders };
  };
  return {
    ...setup,
    changedWork: s.orders !== t.orders,
    changedTactics: digestState(s.tactics) !== digestState(t.tactics),
    work: [s.count, t.count],
    firstMove: first([0, 1]),
    firstInside: first([2]),
    common,
    enemyNext: response(1, 'enemy'),
    ownNext: response(1, 'own'),
    ownSecond: response(2, 'own'),
  };
}
export function pressure(job: Job, expected: ReturnType<typeof episode>) {
  assert(job.candidate === 'clean05' && job.seat0 !== job.seat1);
  const normal = run(job);
  assert.deepEqual(normal.result, expected);
  const again = run(job);
  assert.deepEqual(normal, again);
  const arcs = normal.events.map((e) => {
    const { events, result: r } = run(job, e.tick);
    return {
      ...compare(e, events[0]),
      winner: r.winner,
      reason: r.reason,
      ticks: r.ticks,
      casualties: r.casualties,
      control: r.control,
      digest: r.digest,
    };
  });
  return { job, base: expected.digest, original: expected.winner, arcs };
}
