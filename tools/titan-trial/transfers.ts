/** Diagnostic with identical observation, menu and recurrent transition on
 * the crossing decision. Changes a legal plan, never a roster directly. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { DirectivePlan } from '../../packages/simulation-core/src/v3/chain/types.js';
import { TransferLedger } from '../command-chain/transfer.js';
import { setup, type Job, type play } from './match.js';
import { titan } from './model.js';

const active = (p: DirectivePlan) => p.transfers.some((t) => t.from >= 0);
export function alternative(plans: DirectivePlan[], scores: number[], index: number) {
  assert.equal(plans.length, scores.length);
  if (!active(plans[index])) return index;
  let next = -1;
  plans.forEach((p, i) => {
    if (!active(p) && (next < 0 || scores[i] > scores[next])) next = i;
  });
  assert(next >= 0, 'No legal alternative');
  return next;
}

const wide = titan(),
  current = policyFor('neural-v2');
type Intervention = 'original' | 'once' | 'always';
type Event = {
  tick: number;
  state: string;
  priorChoices: string;
  menuAndMemory: string;
  plan: DirectivePlan;
  substitute: DirectivePlan;
  difference: number;
};

function world(job: Job, mode: Intervention) {
  assert(job.opponent === 'neural-v2' && job.team === 'titan');
  const s = job.seat;
  const ledger = new TransferLedger(s);
  const changes: number[] = [];
  const prefix: unknown[] = [];
  const entries: unknown[] = [];
  let event: Event | undefined, firstOrders: unknown[] | undefined;
  let shifts = 0,
    releases = 0,
    accepted = 0;
  const policy: Council = {
    fingerprint: wide.fingerprint + '/titan',
    pick(...args) {
      const [b, slot, , , options] = args;
      assert(b.v.vision === 'fair-reports' && b.fieldRevision === 'profiles-v8');
      const pick = (b.v.side === s ? wide : current).pick(...args);
      const token = [b.v.tick, b.v.side, slot, pick.index, digestState(pick)];
      if (b.v.side === s && slot < 0) {
        const plans = options as DirectivePlan[];
        assert(plans.every((p) => 'transfers' in p));
        const i = alternative(plans, pick.logits, pick.index);
        if (i !== pick.index) {
          if (!event)
            event = {
              tick: b.v.tick,
              state: w.getStateDigest(),
              priorChoices: digestState(prefix),
              menuAndMemory: digestState([options, pick]),
              plan: plans[pick.index],
              substitute: plans[i],
              difference: pick.logits[pick.index] - pick.logits[i],
            };
          if (mode === 'always' || (mode === 'once' && !changes.length)) {
            changes.push(b.v.tick);
            return { ...pick, index: i };
          }
        }
      }
      if (!event) prefix.push(token);
      return pick;
    },
  };
  const w: BattleSimulation = new BattleSimulation(setup(job), false, undefined, undefined, policy, () => {
    const m = w.mission!.current;
    const a = m.generalDecision!.sides[s],
      c = a.chain!;
    assert(!a.neuralFallback && a.lastReviewTick === w.tick && a.vision === 'fair-reports');
    shifts += c.transfers.filter((t) => t.from >= 0).length;
    releases += c.transfers.filter((t) => t.from === -1).length;
    const orders = a.recipients
      .filter((r) => r.accepted)
      .map((r) => {
        const i = r.groupIndex,
          g = m.groups[i],
          o = g.field!.order;
        assert(
          !g.lock && g.assignedAt === w.tick && o.issuer && c.commanders[o.issuer.slot].members.includes(i),
        );
        return [i, g.goalX, g.goalZ, o.task, o.method, o.partner];
      });
    accepted += orders.length;
    if (orders.length) entries.push([w.tick, orders]);
    if (w.tick === event?.tick) firstOrders = orders;
  });
  return {
    w,
    step() {
      if (w.winnerArmyId < 0) {
        w.step();
        ledger.watch(w);
      }
    },
    finish() {
      const state = w.mission!.current;
      assert(w.winnerArmyId >= 0 && state.score.reason && w.tick <= w.mission!.spec.seconds * 20);
      assert(!event || firstOrders);
      return {
        digest: w.getStateDigest(),
        winner: w.winnerArmyId,
        ticks: w.tick,
        control: state.score.controlTicks!,
        casualties: w.getArmySummaries().map((a) => a.casualties),
        orders: digestState(entries),
        accepted,
        shifts,
        releases,
        moves: ledger.summary(shifts).moves,
        event,
        firstOrders,
        changes,
      };
    },
  };
}

type Arm = ReturnType<typeof world>;
type Motion = { tick: number; id: string; x: number; z: number; otherX: number; otherZ: number };
function firstMotion(a: Arm, b: Arm): Motion | undefined {
  if (a.w.tick !== b.w.tick) return;
  for (const [i, f] of a.w.formations.entries()) {
    const other = b.w.formations[i];
    if (f.centroidX !== other.centroidX || f.centroidZ !== other.centroidZ) {
      return {
        tick: a.w.tick,
        id: f.id,
        x: f.centroidX,
        z: f.centroidZ,
        otherX: other.centroidX,
        otherZ: other.centroidZ,
      };
    }
  }
}

export function diagnostic(expected: ReturnType<typeof play>) {
  const { id, seed, seat, opponent, team } = expected;
  const job = { id, seed, seat, opponent, team };
  const a = world(job, 'original'),
    b = world(job, 'once'),
    c = world(job, 'always');
  const set = [a, b, c];
  let onceMotion: Motion | undefined, alwaysMotion: Motion | undefined;
  const max = a.w.mission!.spec.seconds * 20;
  for (let t = 0; t < max && set.some((p) => p.w.winnerArmyId < 0); t++) {
    for (const p of set) p.step();
    onceMotion ??= firstMotion(a, b);
    alwaysMotion ??= firstMotion(a, c);
  }
  const original = a.finish(),
    once = b.finish(),
    always = c.finish();
  for (const k of ['digest', 'ticks', 'winner', 'control', 'casualties'] as const)
    assert.deepEqual(original[k], expected[k]);
  assert.equal(original.orders, expected.orders[seat]);
  assert.equal(original.shifts, expected.counts[seat].transfers);
  assert.equal(always.shifts, 0);
  for (const [arm, motion] of [
    [once, onceMotion],
    [always, alwaysMotion],
  ] as const) {
    assert.deepEqual(arm.event, original.event);
    if (original.event) {
      assert.equal(arm.changes[0], original.event.tick);
      assert(!motion || motion.tick >= original.event.tick);
    } else {
      assert(!motion);
      assert.deepEqual(arm, original);
    }
  }
  if (original.shifts) {
    assert(original.event && once.changes.length === 1);
    assert.deepEqual(once.firstOrders, always.firstOrders);
  }
  const { event, ...rest } = original;
  const omit = (arm: typeof original) => {
    const { event, ...r } = arm;
    return r;
  };
  return {
    id,
    seed,
    seat,
    event,
    original: rest,
    once: omit(once),
    always: omit(always),
    onceMotion,
    alwaysMotion,
  };
}
