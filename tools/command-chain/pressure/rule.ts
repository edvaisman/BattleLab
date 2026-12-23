/** Closed-loop counterfactual. The decision uses only the local menu, the
 * recipient's own formations and reports already delivered to this army.
 * There is no simulation handle, replay index or retained arrival history. */
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { MAX_DISPATCH_AGE } from '../../../packages/simulation-core/src/v3/fieldState.js';
import { teamFor, timingMatch } from '../timing-match.js';
import type { Fixture } from '../field-menu.js';

type Inputs = Parameters<Council['pick']>;
export type Gate = 'pressure' | 'losses' | 'any';

export function reports([b, , , members]: Inputs) {
  // The observation contract in generalView already checks army, arrival, age,
  // reassignment and lock. Membership is determined after the General's move.
  return b.v.dispatches
    .filter(
      (d) =>
        members.some((u) => u.index === d.source && !u.locked) &&
        d.arrives <= b.v.tick &&
        d.observed <= b.v.tick &&
        b.v.tick - d.observed <= MAX_DISPATCH_AGE,
    )
    .map(({ source, observed, arrives, cause }) => ({ source, observed, arrives, cause }));
}

export function opportunity(args: Inputs, p: ReturnType<Council['pick']>) {
  const [b, slot, duty, units, menu] = args;
  if (slot < 0 || duty !== 'continue') return;
  const idx = menu.findIndex((a) => a.id === 'continue' && 'orders' in a && !a.orders.length);
  const proposed = menu[p.index];
  if (idx < 0 || !('orders' in proposed) || !proposed.orders.length) return;
  const targets = proposed.orders.flatMap((a) => {
    const u = units.find((q) => q.index === a.groupIndex);
    if (
      !u ||
      !u.available ||
      u.heldBack ||
      u.locked ||
      u.retreating ||
      u.lastAssigned <= 0 ||
      u.lastAssigned >= b.v.tick
    )
      return [];
    const distance = Math.hypot(u.x - u.goal.x, u.z - u.goal.z);
    return distance > 12
      ? [{ unit: u.index, last: u.lastAssigned, goal: [u.goal.x, u.goal.z], distance }]
      : [];
  });
  if (!targets.length) return;
  const mail = reports(args);
  return { tick: b.v.tick, slot, idx, targets, mail, from: proposed.id, orders: proposed.orders.length };
}

export function choose(mail: ReturnType<typeof reports>, gate: Gate) {
  return gate === 'any' || (mail.length === 1 && mail[0].cause === gate);
}

export function liveRule(job: Fixture, player: Council, gate: Gate) {
  const policy = teamFor(job, player, player);
  type Change = NonNullable<ReturnType<typeof opportunity>> & { input: string; kept: boolean };
  const pending: Change[] = [];
  const log: Change[] = [];
  const actor: Council = {
    fingerprint: policy.fingerprint,
    pick(...args) {
      const p = policy.pick(...args);
      if (args[0].v.side !== job.seat) return p;
      const item = opportunity(args, p);
      if (!item) return p;
      const kept = choose(item.mail, gate);
      // Input and decision hashes are for checking a matched comparison only.
      const recorded = { ...item, input: digestState([args.slice(1), p]), kept };
      log.push(recorded);
      if (!kept) return p;
      pending.push(recorded);
      return { ...p, index: item.idx };
    },
  };
  const match = timingMatch(job, actor, {
    issued(w, work) {
      for (const item of pending) {
        assert.equal(w.tick, item.tick);
        for (const { unit, goal } of item.targets) {
          const s = w.mission!.current.groups[unit];
          assert.equal(s.goalX, goal[0]);
          assert.equal(s.goalZ, goal[1]);
          assert(!work.some((a) => a.j === unit));
        }
      }
      pending.length = 0;
    },
    moved() {},
  });
  assert(!pending.length);
  return { match, log };
}
