/** Change only a legal General vote. The callback can see its own observation
 * and past choices. The observer below is a separate, write-only recorder. */
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { dispatch, type Fixture } from '../field-menu.js';
import { timingMatch, teamFor } from '../timing-match.js';

export const arms = ['natural', 'wait', 'cover', 'space'] as const;
type Arm = (typeof arms)[number] | 'null';
type Order = { id: string; focus: number; tick: number };
type Trigger = {
  earlier: Order;
  tick: number;
  gap: number;
  focus: number;
  arrivals: number;
  observed: string;
  incoming: string;
  next: string;
  options: [string, number][];
  normal: number;
  wait: number;
  cover: number;
};
type Request = { tick: number; proposed: number; issued: number };
type Record = { first?: Trigger; repeats: number; decisions: number; changes: Request[] };
type Work = ReturnType<typeof dispatch>['work'];
// Interventions are defined relative to the most recent actual selection,
// not a section of the simulation the General could not observe.
export function repeated(actor: Council, mode: Arm) {
  let previous: Order | undefined;
  const log: Record = { decisions: 0, repeats: 0, changes: [] };
  const policy: Council = {
    fingerprint: actor.fingerprint,
    pick(...args) {
      const [b, slot, , , menu, memory] = args;
      assert.equal(slot, -1);
      assert.equal(b.v.vision, 'fair-reports');
      assert(menu.length > 1);
      const tick = b.v.tick;
      const vote = actor.pick(...args);
      const proposed = vote.index;
      const option = menu[proposed];
      assert('focus' in option && vote.memory);
      log.decisions++;
      let issued = proposed;
      if (previous && previous.id === 'press' && option.id === 'press' && previous.focus === option.focus) {
        log.repeats++;
        const wait = menu.findIndex((q) => q.id === 'continue');
        const cover = menu.findIndex((q) => q.id === 'protect' && 'focus' in q && q.focus === option.focus);
        assert(wait >= 0 && cover >= 0 && previous.tick < tick && memory);
        if (!log.first) {
          const earlier = previous;
          log.first = {
            earlier,
            tick,
            gap: tick - earlier.tick,
            focus: option.focus,
            arrivals: b.v.dispatches.filter((d) => d.arrives > earlier.tick && d.arrives <= tick).length,
            observed: digestState(args.slice(0, 5)),
            incoming: digestState(memory),
            next: digestState(vote.memory),
            options: menu.map((q) => {
              assert('focus' in q);
              return [q.id, q.focus];
            }),
            normal: proposed,
            wait,
            cover,
          };
          if (mode === 'wait') issued = wait;
          if (mode === 'cover') issued = cover;
        }
        if (mode === 'space') issued = wait;
      }
      const actual = menu[issued];
      assert('focus' in actual);
      previous = { id: actual.id, focus: actual.focus, tick };
      if (issued !== proposed) log.changes.push({ tick, proposed, issued });
      // Reissuing the exact original index in the null arm tests this path.
      if (issued === proposed && !(mode === 'null' && tick === log.first?.tick)) return vote;
      return { ...vote, index: issued };
    },
  };
  return { policy, log };
}

type Entry = { tick: number; ours: Work; rival: Work };
type Frame = { xy: number[]; life: number[]; control: number[] };
function simulate(job: Fixture, actor: Council, mode: Arm) {
  assert(job.rival === 'neural-v2' || job.rival === 'command-rules');
  const { policy, log } = repeated(actor, mode);
  const orders: Entry[] = [],
    frames: Frame[] = [];
  let prefix: string | undefined;
  const game = timingMatch(job, teamFor(job, policy, actor), {
    issued(w, ours) {
      orders.push({ tick: w.tick, ours, rival: dispatch(w, job.seat === 0 ? 1 : 0).work });
    },
    moved(w) {
      const m = w.mission!.current;
      if (!log.first && w.tick % 100 === 19) prefix = w.getStateDigest();
      frames.push({
        xy: w.tick % 5 ? [] : w.formations.flatMap((f) => [f.centroidX, f.centroidZ]),
        life: w.formations.map((f) => f.aliveCount),
        control: [m.score.leader, m.score.held, ...(m.score.controlTicks ?? [])],
      });
    },
  });
  const at = log.first && orders.find((x) => x.tick === log.first?.tick);
  if (log.first) assert(at && prefix && at.tick > log.first.earlier.tick);
  assert.equal(
    log.decisions,
    Object.values(game.plans).reduce((x, y) => x + y, 0),
  );
  const { first, ...votes } = log;
  const record = { ...game, ...votes, at: at?.ours ?? null };
  const witness = first ? { ...first, prefix, rival: at!.rival } : null;
  return { record, witness, orders, frames };
}
type Run = ReturnType<typeof simulate>;
function firstEffect(a: Run, b: Run) {
  assert.deepEqual(b.witness, a.witness);
  if (!a.witness) {
    assert.deepEqual(b, a);
    return null;
  }
  const { tick } = a.witness;
  const first = (k: keyof Frame) => {
    const n = Math.min(a.frames.length, b.frames.length);
    for (let i = 0; i < n; i++) {
      const x = a.frames[i][k],
        y = b.frames[i][k];
      assert(x.length === y.length);
      if (x.some((v, j) => v !== y[j])) return i + 1;
    }
    return null;
  };
  const orders = (k: 'ours' | 'rival', after: number) => {
    const n = Math.min(a.orders.length, b.orders.length);
    for (let i = 0; i < n; i++) {
      const x = a.orders[i],
        y = b.orders[i];
      assert.equal(x.tick, y.tick);
      if (x.tick > after && JSON.stringify(x[k]) !== JSON.stringify(y[k])) return x.tick;
    }
    return null;
  };
  const changed = {
    orders: orders('ours', 0),
    motion: first('xy'),
    people: first('life'),
    control: first('control'),
    reply: orders('rival', 0),
    later: orders('ours', tick),
  };
  for (const t of Object.values(changed)) if (t !== null) assert(t >= tick);
  assert(changed.reply === null || changed.reply > tick);
  return changed;
}

export type Start = Fixture & { control: boolean };
export function experiment({ control, ...job }: Start, actor: Council) {
  const original = simulate(job, actor, 'natural');
  const arm = (mode: (typeof arms)[number]) => {
    const run = mode === 'natural' ? original : simulate(job, actor, mode);
    if (control) assert.deepEqual(simulate(job, actor, mode), run);
    const diff = mode === 'natural' ? null : firstEffect(original, run);
    if (mode === 'wait' || mode === 'cover') {
      assert.equal(run.record.changes.length, original.witness ? 1 : 0);
    }
    if (mode === 'space') assert.equal(run.record.repeats, run.record.changes.length);
    return { ...run.record, diff };
  };
  if (control) assert.deepEqual(simulate(job, actor, 'null'), original);
  return {
    control,
    witness: original.witness,
    games: Object.fromEntries(arms.map((mode) => [mode, arm(mode)])),
  };
}
