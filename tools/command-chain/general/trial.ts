/** Give only the General advice. The deployed hierarchy retains its own
 * memory update and can respond freely to the resulting orders. */
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { dispatch, reference } from '../field-menu.js';
import { timingMatch, teamFor } from '../timing-match.js';
import { type Job, Outcome } from './collect.js';
import { encodeVote } from './features.js';
import { type Network, type Memory, type Forecast, firstBest } from './forecast.js';

export type Mode = 'released' | 'full' | 'reset' | 'repeat';
export const GAIN = 0.025,
  DELAY = 600;
type Vote = {
  turn: number;
  tick: number;
  normal: number;
  issued: number;
  name: string;
  chosen: string;
  identity: string;
  labels: string[];
  transfers: number;
  advice?: Forecast[];
};
type Trace = { tick: number; ours: string; rival: string };
const opposite = (seat: 0 | 1) => (seat === 0 ? 1 : 0);

export function intervene(job: Job, mode: Mode, net: Network) {
  const repeated = mode === 'repeat';
  let previous = 0,
    lastChange = -Infinity;
  let history: Memory | undefined;
  const votes: Vote[] = [];
  let pending: Vote | undefined;
  const general: Council = {
    fingerprint: reference.fingerprint,
    pick(...args) {
      const [board, slot, , , options] = args;
      const tick = board.v.tick;
      assert(slot === -1 && board.v.side === job.seat && tick > previous && !pending);
      const prev = reference.pick(...args);
      const normal = prev.index;
      assert(prev.memory && options.length > 1 && options[normal]);
      const turn = votes.length + 1;
      const x = encodeVote(args, previous);
      previous = tick;
      const labels = options.map((p) => {
        assert('focus' in p);
        return p.id + '/' + p.focus;
      });
      const identity = digestState([args, prev]);
      let issued = normal;
      let advice: Forecast[] | undefined;
      // A once-only reset still gets exactly the same current input as full.
      if (repeated || (mode !== 'released' && turn <= job.ordinal)) {
        const hidden = net.advance(x.state, mode === 'reset' ? undefined : history);
        const ready = repeated ? turn >= 2 && tick - lastChange >= DELAY : turn === job.ordinal;
        if (ready) {
          advice = x.actions.map((a) => net.score(hidden, a));
          const top = firstBest(advice);
          if (!repeated || advice[top].value - advice[normal].value >= GAIN) issued = top;
          if (issued !== normal) lastChange = tick;
        }
        history = { hidden, chosen: x.actions[issued] };
      }
      const selected = options[issued];
      assert('transfers' in selected);
      pending = {
        turn,
        tick,
        normal,
        issued,
        name: labels[normal],
        chosen: labels[issued],
        identity,
        labels,
        transfers: selected.transfers.filter((t) => t.from >= 0).length,
        advice,
      };
      votes.push(pending);
      return issued === normal ? prev : { ...prev, index: issued };
    },
  };
  const trace: Trace[] = [];
  const windows: Outcome[] = [];
  let active: Outcome[] = [];
  let before = 0;
  let army = 0;
  const game = timingMatch(job, teamFor(job, general, reference), {
    issued(w, work) {
      const them = dispatch(w, opposite(job.seat)).work;
      trace.push({ tick: w.tick, ours: digestState(work), rival: digestState(them) });
      for (const e of active) e.changed(w.tick, them);
      if (!pending) return;
      assert.equal(w.tick, pending.tick);
      const current = dispatch(w, job.seat);
      const command = w.mission!.current.generalDecision!.sides[job.seat].chain!;
      assert.equal(command.directive + '/' + command.focus, pending.chosen);
      assert.equal(current.transfers!.filter((t) => t.from >= 0).length, pending.transfers);
      const e = new Outcome(w.tick, job.seat, [work, them], before);
      windows.push(e);
      active.push(e);
      pending = undefined;
    },
    moved(w) {
      if (!army) army = w.mission!.current.initial[job.seat];
      if (w.tick % 100 === 19) before = w.getArmySummaries()[job.seat].casualties;
      if (active.length) active = active.filter((e) => !e.record(w));
    },
  });
  assert(!pending && !active.length && windows.length === votes.length && army > 0);
  assert.equal(
    votes.length,
    Object.values(game.plans).reduce((a, n) => a + n, 0),
  );
  return { game, trace, votes, windows, army, ordinal: job.ordinal };
}

type Run = ReturnType<typeof intervene>;
function firstDiff(a: Run, b: Run, side: 'ours' | 'rival') {
  const n = Math.min(a.trace.length, b.trace.length);
  for (let i = 0; i < n; i++) {
    assert.equal(a.trace[i].tick, b.trace[i].tick);
    if (a.trace[i][side] !== b.trace[i][side]) return a.trace[i].tick;
  }
  return null;
}
function proof(r: Run, k: number) {
  const v = r.votes[k],
    win = r.windows[k];
  return {
    tick: v.tick,
    turn: v.turn,
    normal: v.normal,
    issued: v.issued,
    labels: v.labels,
    identity: v.identity,
    window: win.labels(),
    receipt: digestState(win.orders[0]),
    opposing: digestState(win.orders[1]),
    transfers: v.transfers,
  };
}
function ending(r: Run) {
  const g = r.game;
  return {
    ending: g.base,
    army: r.army,
    first: g.first,
    orders: g.orders,
    reply: g.reply,
    accepted: g.accepted,
    enemyOrders: g.opponentOrders,
    reserve: g.reserve,
    transfers: g.transfers,
    plans: g.plans,
    tactics: g.tactics,
    turns: r.votes.length,
  };
}
function compare(a: Run, b: Run, mode: Mode) {
  assert.deepEqual(a.game.common, b.game.common);
  assert.equal(a.game.field, b.game.field);
  assert.equal(a.army, b.army);
  const k = b.votes.findIndex((z) => z.normal !== z.issued);
  const ours = firstDiff(a, b, 'ours'),
    rival = firstDiff(a, b, 'rival');
  if (k < 0) {
    assert.deepEqual(a.game, b.game, 'Changed game despite no intervention');
    assert.deepEqual(a.trace, b.trace);
  } else {
    assert.equal(a.votes[k].identity, b.votes[k].identity, 'First intervention context differs');
    assert.deepEqual(a.windows[k].orders[1], b.windows[k].orders[1], 'Simultaneous enemy changed');
    assert((ours === null || ours >= b.votes[k].tick) && (rival === null || rival > b.votes[k].tick));
  }
  for (let i = 0; i <= (k < 0 ? a.votes.length - 1 : k); i++) {
    assert.equal(b.votes[i].identity, a.votes[i].identity);
  }
  if (mode !== 'repeat') assert(k < 0 || k + 1 === b.ordinal);
  const changes = b.votes.filter((v) => v.issued !== v.normal);
  const decisions = b.votes.flatMap((v, i) =>
    v.advice && (mode !== 'repeat' || v.issued !== v.normal) ? [{ ...proof(b, i), advice: v.advice }] : [],
  );
  return {
    ...ending(b),
    ours,
    rival,
    changes: changes.length,
    calls: b.votes.filter((v) => v.advice).length,
    audit:
      mode === 'repeat'
        ? b.votes.map((v) => {
            if (!v.advice) return [v.tick];
            const best = firstBest(v.advice);
            return [
              v.tick,
              v.labels.length,
              v.normal,
              best,
              v.advice[best].value - v.advice[v.normal].value,
              v.issued,
            ];
          })
        : undefined,
    original: k < 0 ? null : proof(a, k),
    decisions,
  };
}

export function battle(job: Job, net: Network, transfer: boolean) {
  assert(Number.isSafeInteger(job.ordinal) && job.ordinal >= 2);
  const a = intervene(job, 'released', net);
  const full = compare(a, intervene(job, 'full', net), 'full');
  const turn = a.votes[job.ordinal - 1] ? proof(a, job.ordinal - 1) : null;
  const common = { ...job, field: a.game.field, common: a.game.common, released: ending(a), turn, full };
  if (transfer) return common;
  const reset = compare(a, intervene(job, 'reset', net), 'reset');
  if (turn && full.decisions[0].issued === reset.decisions[0].issued) {
    assert.deepEqual(full.ending, reset.ending);
    assert(full.orders === reset.orders && full.reply === reset.reply);
  }
  const repeat = compare(a, intervene(job, 'repeat', net), 'repeat');
  return { ...common, reset, repeat };
}
