/** Train on actual General turns, with one matched, full-menu experiment per
 * sampled start. A commander's private state never enters the examples. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { dispatch, reference, result, setup, type Fixture } from '../field-menu.js';
import { teamFor } from '../timing-match.js';
import { encodeVote, pack, type Input } from './features.js';

type Save = ReturnType<BattleSimulation['captureSnapshot']>;
type Work = ReturnType<typeof dispatch>['work'];
type Order = { tick: number; work: Work };
const sides = [0, 1] as const;
const WINDOW = 400;

export class Outcome {
  private reached = new Set<number>();
  private superseded = new Set<number>();
  private tick = 0;
  private opponents = 0;
  private start = 0;
  private end = 0;
  private own = 0;
  private unitTicks = 0;
  constructor(
    readonly at: number,
    readonly seat: 0 | 1,
    readonly orders: Work[],
    losses: number,
  ) {
    this.start = losses;
  }
  changed(tick: number, rival: Work) {
    if (tick > this.at && tick - this.at < WINDOW && rival.length) this.opponents++;
  }
  record(w: BattleSimulation) {
    assert(w.tick === this.at + this.tick && this.tick < WINDOW);
    const m = w.mission!.current;
    for (const o of this.orders[0]) {
      const g = m.groups[o.j],
        f = w.formations[o.j];
      if (this.superseded.has(o.j)) continue;
      if (
        g.assignedAt !== this.at ||
        g.lock ||
        !f.aliveCount ||
        f.isRouting ||
        g.rally?.phase === 'reforming'
      ) {
        this.superseded.add(o.j);
        continue;
      }
      if (Math.hypot(f.centroidX - o.x, f.centroidZ - o.z) <= 12) this.reached.add(o.j);
    }
    this.tick++;
    this.unitTicks += m.score.inside[this.seat];
    const done = this.tick === WINDOW || w.winnerArmyId >= 0;
    if (done) {
      this.end = w.getArmySummaries()[this.seat].casualties;
      this.own = m.initial[this.seat];
    }
    return done;
  }
  labels() {
    assert(this.tick > 0 && this.own > 0 && this.end >= this.start);
    // [duration, accepted, arrived, own person-ticks in objective,
    //  own casualties, subsequent opposing reviews that assigned work].
    return [
      this.tick,
      this.orders[0].length,
      this.reached.size,
      this.unitTicks,
      this.end - this.start,
      this.opponents,
    ];
  }
}
type InputRow = {
  tick: number;
  state: Int8Array;
  acts: Int8Array[];
  normal: number;
  witness: string;
  labels: string[];
};
function encode(args: Input, vote: ReturnType<Council['pick']>, last: number, match: boolean): InputRow {
  const [b, , , , menu] = args;
  const x = encodeVote(args, last);
  assert(vote.memory);
  return {
    tick: b.v.tick,
    state: x.state,
    acts: x.actions,
    normal: vote.index,
    witness: match ? digestState([args, vote]) : '',
    labels: match
      ? menu.map((p) => {
          assert('focus' in p);
          return p.id + '/' + p.focus;
        })
      : [],
  };
}

export type Job = Fixture & { ordinal: number };
export function collect(job: Job) {
  const { seat, ordinal } = job;
  assert(Number.isInteger(ordinal) && ordinal >= 2);
  const opponent = seat === 0 ? 1 : 0;
  const policy = teamFor(job, reference, reference);
  let pending: InputRow | undefined;
  let branch: number | undefined;
  let selected: InputRow | undefined;
  let earlier = 0,
    calls = 0;
  let matched: Save | undefined;
  let previous = 0;
  const facts: { row: InputRow; outcome: Outcome }[] = [];
  let active: Outcome[] = [];
  let trace: Order[][] = [[], []];
  let current: Outcome | undefined;
  let intervention = 0;
  const council: Council = {
    fingerprint: policy.fingerprint,
    pick(...args) {
      const p = policy.pick(...args);
      const [b, slot] = args;
      if (b.v.side !== seat || slot !== -1) return p;
      if (branch !== undefined) {
        if (intervention) return p;
        assert(selected && b.v.tick === selected.tick && args[4][branch]);
        const check = encode(args, p, earlier, true);
        assert.deepEqual(check, selected, 'A different General vote');
        pending = check;
        intervention++;
        return { ...p, index: branch };
      }
      calls++;
      pending = encode(args, p, previous, calls === ordinal);
      if (calls === ordinal) {
        selected = pending;
        earlier = previous;
      }
      previous = b.v.tick;
      return p;
    },
  };
  let before = 0;
  const w = new BattleSimulation(setup(job), false, undefined, undefined, council, () => {
    const pair = sides.map((i) => dispatch(w, i).work);
    for (const o of active) o.changed(w.tick, pair[opponent]);
    for (const i of sides) if (pair[i].length) trace[i].push({ tick: w.tick, work: pair[i] });
    if (pending) {
      assert.equal(pending.tick, w.tick);
      const event = new Outcome(w.tick, seat, [pair[seat], pair[opponent]], before);
      active.push(event);
      if (branch === undefined) facts.push({ row: pending, outcome: event });
      if (calls === ordinal || branch !== undefined) current = event;
      pending = undefined;
    }
  });
  const limit = w.mission!.spec.seconds * 20;
  const step = () => {
    if (w.tick % 100 === 19) before = w.getArmySummaries()[seat].casualties;
    w.step();
    assert(!pending && w.tick <= limit);
    if (active.length) active = active.filter((x) => !x.record(w));
  };
  while (w.winnerArmyId < 0) {
    if (calls === ordinal - 1 && w.tick % 100 === 19) matched = w.captureSnapshot();
    step();
  }
  assert(!active.length && calls === facts.length);
  const base = result(w, seat);
  const original = trace;
  const army = w.mission!.current.initial.slice();
  const history = facts.map(({ row, outcome }) => [
    row.tick,
    pack([row.state, row.acts[row.normal]]),
    ...outcome.labels(),
  ]);
  const entry = { ...job, army, base, history, logs: original.map((o) => digestState(o)) };
  if (!selected) {
    assert(calls < ordinal);
    return { ...entry, decision: null };
  }
  const vote = selected;
  assert(matched && current && matched.tick === vote.tick - 1);
  const originalVote = current;
  const prefix = digestState(matched);
  const originalTail = original.map((log) => log.filter((r) => r.tick >= vote.tick));
  function diff(a: Order[], b: Order[], end: number) {
    let i = 0;
    while (
      i < a.length &&
      i < b.length &&
      a[i].tick === b[i].tick &&
      JSON.stringify(a[i].work) === JSON.stringify(b[i].work)
    )
      i++;
    const t = Math.min(a[i]?.tick ?? Infinity, b[i]?.tick ?? Infinity);
    return t <= end ? t : null;
  }
  function another(index: number) {
    w.restoreSnapshot(matched!);
    assert.equal(digestState(w.captureSnapshot()), prefix, 'Incorrect prefix');
    branch = index;
    intervention = 0;
    trace = [[], []];
    current = undefined;
    step();
    // Only the first General vote in the continuation can change. Later
    // reviews use both ordinary policies with their real recurrent updates.
    const changed = current as Outcome | undefined;
    assert(intervention === 1 && changed && w.tick === vote.tick);
    assert.deepEqual(changed.orders[1], originalVote.orders[1], 'Simultaneous rival changed');
    while (w.winnerArmyId < 0) step();
    assert.equal(intervention, 1);
    assert(!active.length);
    const ending = result(w, seat);
    if (index === vote.normal) {
      assert.deepEqual(ending, base, 'Natural ending changed');
      assert.deepEqual(changed.labels(), originalVote.labels());
      assert.deepEqual(trace, originalTail, 'Changed accepted work');
    }
    const diffs = sides.map((i) => diff(originalTail[i], trace[i], Math.min(base.ticks, ending.ticks)));
    assert(!diffs[opponent] || diffs[opponent]! > vote.tick);
    assert.equal(
      diffs[seat] === vote.tick,
      JSON.stringify(changed.orders[0]) !== JSON.stringify(originalVote.orders[0]),
    );
    return {
      first: digestState(changed.orders[0]),
      window: changed.labels(),
      ours: diffs[seat],
      rival: diffs[opponent],
      ending,
    };
  }
  const branches = vote.acts.map((_, i) => another(i));
  return {
    ...entry,
    decision: {
      tick: vote.tick,
      normal: vote.normal,
      prefix,
      observation: vote.witness,
      menu: pack(vote.acts),
      labels: vote.labels,
      branches,
    },
  };
}
