/** Descriptive tracking and an offline intervention. Never feed a privileged
 * observation to a network. The control is a genuine offered empty plan. */
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';
import { type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { type Fixture, type dispatch } from './field-menu.js';
import { atReview, type Edge } from './arrival-edge.js';
import { teamFor, timingMatch } from './timing-match.js';

type Action = ReturnType<typeof dispatch>['work'][number];
type Tracked = Action & { tick: number; inside: boolean; initial: number; near: number; reached: boolean };
type Intervention = 'none' | 'once' | 'repeat';

export function inspect(
  job: Fixture,
  general: Council,
  commander: Council,
  intervention: Intervention,
  onFirst?: (...args: Parameters<Council['pick']>) => void,
  events?: Edge[],
) {
  const policy = teamFor(job, general, commander);
  const active = new Map<number, Tracked>();
  const tally = {
    startedOutside: 0,
    arrivedLater: 0,
    sameGoal: 0,
    changedGoal: 0,
    interrupted: 0,
    inObjective: 0,
    progressed: 0,
    invalidated: 0,
    replacedAfterArrival: 0,
    offered: 0,
    kept: 0,
    eligible: 0,
    unitsKeepable: 0,
    blocked: 0,
    insideFormationTicks: 0,
    changed: 0,
    proposedOrders: 0,
    interruptedForced: 0,
    priorOrders: 0,
    interruptedPress: 0,
    interruptedProtect: 0,
    interruptedOther: 0,
    reachedAtIssue: 0,
    eligibleUnits: 0,
  };
  const menus = new Map<number, { canKeep: boolean; duty: string }>();
  const first: { tick: number; slot: number; from: string; duty: string; tasks: number[]; input: string }[] =
    [];
  const points = new Map<number, { tick: number; goals: Map<number, [number, number]> }>();
  const trace: {
    tick: number;
    prior: number;
    assignment: string;
    unit: string;
    keepable: boolean;
    inside: boolean;
    progress: number;
    shift: number;
  }[] = [];
  const actor: Council = {
    fingerprint: policy.fingerprint,
    pick(...args) {
      const [b, slot, duty, units, menu, prior] = args;
      const p = policy.pick(...args);
      if (slot < 0 || b.v.side !== job.seat) return p;
      const idx = menu.findIndex((o) => o.id === 'continue' && 'orders' in o && !o.orders.length);
      const action = menu[p.index];
      assert('orders' in action);
      const canKeep = idx >= 0;
      tally.offered += Number(canKeep);
      tally.kept += Number(p.index === idx);
      tally.proposedOrders += action.orders.length;
      const targets = action.orders
        .map((a) => a.groupIndex)
        .filter((j) => active.has(j) && !active.get(j)!.reached);
      if (targets.length && canKeep) {
        tally.eligible++;
        tally.eligibleUnits += targets.length;
        if (!first.length) {
          onFirst?.(...args);
          first.push({
            tick: b.v.tick,
            slot,
            from: action.id,
            duty,
            tasks: targets,
            input: digestState([b.v.tick, units, menu, prior, p, [...active]]),
          });
        }
        if (intervention === 'repeat' || (intervention === 'once' && !tally.changed)) {
          tally.changed++;
          points.set(slot, {
            tick: b.v.tick,
            goals: new Map(
              targets.map((j) => {
                const u = active.get(j)!;
                return [j, [u.x, u.z]];
              }),
            ),
          });
          return { ...p, index: idx };
        }
      }
      for (const unit of action.orders) {
        assert(!menus.has(unit.groupIndex));
        menus.set(unit.groupIndex, { canKeep, duty });
      }
      return p;
    },
  };
  const match = timingMatch(job, actor, {
    issued(w, work) {
      for (const { tick, goals } of points.values()) {
        assert(tick === w.tick);
        for (const [j, [x, z]] of goals) {
          atReview(events, w.tick, w.formations[j], { x, z }, 'kept');
          const state = w.mission!.current.groups[j];
          assert(!work.some((item) => item.j === j) && state.goalX === x && state.goalZ === z);
        }
      }
      points.clear();
      for (const item of work) {
        const j = item.j,
          f = w.formations[j];
        const previous = active.get(j);
        const option = menus.get(j);
        if (previous) {
          tally.priorOrders++;
          if (previous.reached) tally.replacedAfterArrival++;
          else {
            const shift = Math.hypot(item.x - previous.x, item.z - previous.z);
            const progress =
              previous.initial - Math.hypot(f.centroidX - previous.x, f.centroidZ - previous.z);
            atReview(events, w.tick, f, previous, 'replaced');
            tally.interrupted++;
            tally.inObjective += Number(previous.inside);
            tally.progressed += Number(progress > 1);
            if (shift < 1e-6) tally.sameGoal++;
            else tally.changedGoal++;
            if (option?.canKeep) tally.unitsKeepable++;
            else tally.blocked++;
            if (!option) tally.interruptedForced++;
            if (option?.duty === 'protect') tally.interruptedProtect++;
            else if (option?.duty === 'press') tally.interruptedPress++;
            else tally.interruptedOther++;
            trace.push({
              unit: f.id,
              tick: w.tick,
              prior: previous.tick,
              assignment: option?.duty ?? 'forced',
              keepable: !!option?.canKeep,
              inside: previous.inside,
              progress,
              shift,
            });
          }
        }
        const initial = Math.hypot(f.centroidX - item.x, f.centroidZ - item.z);
        if (initial > 12) tally.startedOutside++;
        else tally.reachedAtIssue++;
        active.set(j, {
          ...item,
          tick: w.tick,
          initial,
          near: initial,
          reached: initial <= 12,
          inside: false,
        });
      }
      menus.clear();
    },
    moved(w) {
      const groups = w.mission!.current.groups;
      for (const [j, u] of active) {
        const f = w.formations[j],
          g = groups[j];
        if (g.lock || !g.released || f.isRouting || !f.aliveCount) {
          tally.invalidated += Number(!u.reached);
          active.delete(j);
          continue;
        }
        const inside = g.field!.inside > 0;
        u.inside ||= inside;
        tally.insideFormationTicks += Number(inside);
        u.near = Math.min(u.near, Math.hypot(f.centroidX - u.x, f.centroidZ - u.z));
        if (!u.reached && u.near <= 12) {
          u.reached = true;
          tally.arrivedLater++;
        }
      }
    },
  });
  const pending = [...active.values()].filter((c) => !c.reached).length;
  assert.equal(tally.startedOutside, pending + tally.interrupted + tally.arrivedLater + tally.invalidated);
  assert.equal(match.accepted, tally.startedOutside + tally.reachedAtIssue);
  assert.equal(tally.interrupted, tally.blocked + tally.unitsKeepable);
  assert(tally.eligibleUnits >= tally.unitsKeepable);
  return { match, tally: { ...tally, pending }, first: first[0], trace };
}
