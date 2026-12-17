/** Headless observer for the same command path used by the Worker. No runtime imports this file. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState, zoneQuorum } from '@battlelab/simulation-core';
import type { ArmyId, ScenarioV1 } from '@battlelab/scenario-schema';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Board, DirectivePlan } from '../../packages/simulation-core/src/v3/chain/types.js';
import { directivesFor } from '../../packages/simulation-core/src/v3/chain/general.js';
import { arrivalWindow } from '../../packages/simulation-core/src/v3/chain/board.js';
import { travel } from '../../packages/simulation-core/src/v3/chain/staff.js';
import { observeCommand } from '../command-chain/verify.js';
import { TransferLedger } from '../command-chain/transfer.js';

const sides = [0, 1] as const;
const r = (v: number) => Math.round(v * 100) / 100;
const key = (plan: DirectivePlan) => [plan.id, plan.focus, plan.transfers.map((t) => [t.unit, t.to])];
function decision(b: Board) {
  const choices = directivesFor(b);
  return choices[scripted.pick(b, -1, 'continue', b.units, choices, undefined).index];
}

/** Re-score a detached input with only that observation channel withheld.
 * No action is changed. This tests necessity for the selected army plan,
 * separately from the live matched order intervention. */
function observe(b: Board, seen: Map<string, number>) {
  const { v, contact } = b;
  const signal = v.groups.find((g) => g.relation === 'other');
  assert.equal(v.vision, 'fair-reports');
  assert.equal(!!contact, !!signal);
  if (contact)
    assert(signal?.role === 'unknown' && contact.received <= v.tick && v.tick - contact.observed < 120);
  assert(v.dispatches.every((d) => d.arrives <= v.tick && d.observed <= v.tick));
  const selected = decision(b);
  const filtered: Board = {
    ...b,
    contact: undefined,
    v: {
      ...v,
      groups: v.groups.filter((g) => g.relation === 'own'),
      other: { ...v.other, present: 0 },
      zones: v.zones.map((z) => ({ ...z, other: 0 })),
    },
  };
  const noSight = contact ? decision(filtered) : selected;
  const noReports = v.dispatches.length
    ? decision({ ...filtered, v: { ...filtered.v, dispatches: [] } })
    : noSight;
  const noDispatch = v.dispatches.length ? decision({ ...b, v: { ...v, dispatches: [] } }) : selected;
  const eta = selected.transfers.map((t) => {
    const u = b.units.find((a) => a.index === t.unit)!;
    const { ticks, distance } = travel(b, u, t.to);
    return {
      unit: t.unit,
      from: t.from,
      to: t.to,
      eta: ticks,
      distance: r(distance),
      window: arrivalWindow(b),
      pace: r(u.pace),
      energy: r(u.energy),
      cohesion: r(u.cohesion),
      stress: r(u.stress),
    };
  });
  return {
    input: digestState({ ...b, profile: undefined }),
    contact:
      contact && signal
        ? {
            ...contact,
            x: r(signal.x),
            z: r(signal.z),
            role: signal.role,
            // Offline attribution of the flag that started the message. Never passed back.
            flag: seen.get(contact.source + '/' + contact.observed),
          }
        : undefined,
    messages: v.dispatches,
    public: {
      leader: v.leader,
      claims: [v.own.claims, v.other.claims],
      contest: v.contest,
      held: v.heldTicks,
    },
    choice: key(selected),
    noReports: key(noReports),
    noSight: contact ? key(noSight) : undefined,
    noDispatch: v.dispatches.length ? key(noDispatch) : undefined,
    eta,
  };
}
type Sample = ReturnType<typeof observe>;

function reading(w: BattleSimulation, i: number) {
  const f = w.formations[i],
    g = w.mission!.current.groups[i],
    field = g.field!,
    o = field.order;
  return {
    i,
    side: f.armyId,
    role: g.profile.role,
    task: o.task,
    method: o.method,
    slot: o.issuer?.slot,
    order: o.tick,
    mate: o.partner,
    target: [r(o.x), r(o.z)],
    intent: g.intent,
    reason: g.reason,
    leg: field.leg && [field.leg.intent, r(field.leg.x), r(field.leg.z)],
    held: !g.released,
    locked: !!g.lock,
    x: r(f.centroidX),
    z: r(f.centroidZ),
    inside: field.inside,
    people: f.aliveCount,
    kills: f.kills,
    routing: f.isRouting,
    stock: g.tokens,
    fired: g.stats.spent,
    engagement: field.stats.contacts,
    guard: g.stats.guarded,
    deflected: field.stats.deflected,
    charge: field.stats.charges,
    support: field.stats.supported,
    harry: field.stats.harrying,
    recovery: field.stats.recoveries,
    blocked: g.stuck,
    cohesion: r(f.cohesion),
    energy: r(f.avgStamina),
    stress: r(field.stress),
  };
}
function record(w: BattleSimulation, side: ArmyId, input: Sample | undefined) {
  const s = w.mission!.current,
    d = s.generalDecision!.sides[side],
    c = d.chain!;
  if (input) assert.deepEqual(input.choice, [c.directive, c.focus, c.transfers.map((t) => [t.unit, t.to])]);
  else assert.equal(c.choices, 1);
  const orders = d.recipients.map((j) => {
    const i = j.groupIndex,
      g = s.groups[i],
      f = g.field!,
      o = f.order;
    assert(j.accepted && o.tick === w.tick && o.issuer && !g.lock);
    return {
      i,
      role: g.profile.role,
      slot: o.issuer.slot,
      duty: o.issuer.duty,
      tactic: o.issuer.tactic,
      task: o.task,
      method: o.method,
      mate: o.partner,
      target: [o.x, o.z],
      reason: o.reason,
      inside: f.inside,
    };
  });
  return {
    tick: w.tick,
    side,
    input,
    plan: c.directive,
    focus: c.focus,
    goal: c.goal,
    score: c.score,
    alternative: c.alternative,
    runnerUp: c.runnerUp,
    report: c.report,
    transfers: c.transfers,
    reserves: c.reserves,
    unavailable: c.unavailable,
    commanders: c.commanders.map(({ slot, duty, members, tactic, goal, accepted, choices }) => ({
      slot,
      duty,
      members,
      tactic,
      goal,
      accepted,
      choices,
    })),
    orders,
    units: w.formations.filter((f) => f.armyId === side).map((f) => reading(w, f.index)),
  };
}
export type Review = ReturnType<typeof record>;

interface Effect {
  tick: number;
  i: number;
  side: ArmyId;
  inside: number;
  x: number;
  z: number;
  initial: number;
  stock: number;
  kills: number;
  contacts: number;
  end: number;
  stop: string;
  delta: number;
  fired: number;
  gains: number;
  lost: number;
  moved?: number;
  engaged?: number;
  entry?: number;
  arrived?: number;
  led?: number;
}
export type Withhold = { tick: number; side: ArmyId; i: number };
export interface RunOptions {
  start?: ReturnType<BattleSimulation['captureSnapshot']>;
  onView?: (input: Board) => void;
  before?: (w: BattleSimulation) => void;
  after?: (w: BattleSimulation) => void;
  omit?: Withhold;
  limit?: number;
}
export function play(game: ScenarioV1, options: RunOptions = {}) {
  const inputs = new Map<ArmyId, Sample>(),
    seen = new Map<string, number>();
  const reviews: Review[] = [],
    effects: Effect[] = [];
  const active = new Map<number, { e: Effect; inside: number; led: number }>();
  const skipped: Withhold[] = [];
  const council: Council = {
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, choices, memory) {
      const answer = scripted.pick(b, slot, duty, units, choices, memory);
      if (!inputs.has(b.v.side)) {
        options.onView?.(structuredClone(b));
        inputs.set(b.v.side, observe(b, seen));
      }
      const skip = options.omit;
      if (skip && skip.tick === b.v.tick && skip.side === b.v.side && slot >= 0) {
        const choice = choices[answer.index];
        assert('orders' in choice);
        const target = choice.orders.find((o) => o.groupIndex === skip.i);
        if (target) {
          assert(!target.releaseReserve && target.task !== 'relieve' && target.task !== 'rally');
          assert(!choice.orders.some((o) => o.partner === skip.i));
          choice.orders = choice.orders.filter((o) => o !== target);
          skipped.push(skip);
        }
      }
      return answer;
    },
  };
  function review() {
    audit.checkReview();
    for (const side of sides) {
      const rec = record(w, side, inputs.get(side));
      reviews.push(rec);
      for (const o of rec.orders) {
        const i = o.i,
          g = s.groups[i],
          f = w.formations[i],
          field = g.field!;
        const prior = active.get(i);
        if (prior) {
          prior.e.end = w.tick;
          prior.e.stop = 'superseded';
        }
        const e: Effect = {
          tick: w.tick,
          i,
          side,
          inside: field.inside,
          x: f.centroidX,
          z: f.centroidZ,
          initial: f.aliveCount,
          stock: g.tokens,
          kills: f.kills,
          contacts: field.stats.contacts,
          end: w.tick,
          stop: 'finish',
          delta: 0,
          fired: 0,
          gains: 0,
          lost: 0,
        };
        effects.push(e);
        active.set(i, { e, inside: 0, led: 0 });
      }
    }
    inputs.clear();
  }
  const w = new BattleSimulation(structuredClone(game), false, undefined, undefined, council, review);
  if (options.start) w.resumeMission(structuredClone(options.start));
  const m = w.mission!,
    s = m.current,
    score = s.score,
    audit = observeCommand(w);
  const ledgers = sides.map((side) => new TransferLedger(side));
  const groups = w.formations.map((f) => {
    const g = s.groups[f.index];
    return {
      id: f.id,
      i: f.index,
      side: f.armyId,
      role: g.profile.role,
      initial: f.initialCount,
      stock: g.tokens,
      held: !g.released,
      release: g.released ? w.tick : (null as number | null),
      firstEntry: null as number | null,
      firstAction: null as number | null,
      firstSight: null as number | null,
      idle: 0,
      idleEnd: 0,
      blocked: 0,
      retreat: 0,
      retreatEnd: 0,
      peak: 0,
      metres: 0,
      insideTicks: 0,
      leadingTicks: 0,
    };
  });
  const cursors = w.formations.map((f) => ({ x: f.centroidX, z: f.centroidZ, quiet: 0, retreat: 0 }));
  const limit = options.limit ?? m.spec.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    options.before?.(w);
    w.step();
    const t = w.tick;
    audit.step();
    for (const ledger of ledgers) ledger.watch(w);
    for (const f of w.formations) {
      const i = f.index,
        g = s.groups[i],
        field = g.field!,
        row = groups[i],
        c = cursors[i];
      if (g.contact?.seen && g.contact.tick === t) {
        seen.set(i + '/' + t, g.contact.group);
        row.firstSight ??= t;
      }
      if (g.released) row.release ??= t;
      if (field.inside) {
        row.firstEntry ??= t;
        row.insideTicks++;
        if (score.zones[g.post]?.leader === f.armyId) row.leadingTicks++;
      }
      row.peak = Math.max(row.peak, field.inside);
      if (g.stats.spent || field.stats.contacts || f.kills) row.firstAction ??= t;
      if (g.stuck) row.blocked++;
      if (
        !f.isRouting &&
        f.aliveCount > 0 &&
        g.released &&
        !g.lock &&
        (g.intent === 'return' || g.intent === 'leave' || g.intent === 'recover')
      )
        c.retreat++;
      else c.retreat = 0;
      if (c.retreat > row.retreat) {
        row.retreat = c.retreat;
        row.retreatEnd = t;
      }
      if (t % 20 === 0) {
        const d = Math.hypot(f.centroidX - c.x, f.centroidZ - c.z);
        row.metres += d;
        const quiet =
          d < 0.5 &&
          g.released &&
          f.aliveCount &&
          !f.isRouting &&
          !g.lock &&
          !field.inside &&
          !g.contact?.seen &&
          !field.front &&
          g.pressureUntil < t &&
          field.shotsAt < t - 20 &&
          field.lastImpact < t - 20 &&
          Math.hypot(g.goalX - f.centroidX, g.goalZ - f.centroidZ) > 8;
        c.quiet = quiet ? c.quiet + 20 : 0;
        if (c.quiet > row.idle) {
          row.idle = c.quiet;
          row.idleEnd = t;
        }
        c.x = f.centroidX;
        c.z = f.centroidZ;
      }
      const a = active.get(i);
      if (!a) continue;
      const { e } = a;
      e.end = t;
      if (
        g.assignedAt !== e.tick ||
        !g.released ||
        g.lock ||
        f.isRouting ||
        !f.aliveCount ||
        (g.rally && g.rally.phase !== 'none')
      ) {
        e.stop = g.lock
          ? 'locked'
          : !f.aliveCount
            ? 'depleted'
            : f.isRouting
              ? 'routing'
              : !g.released
                ? 'reserve'
                : 'changed';
        active.delete(i);
        continue;
      }
      if (t === e.tick) continue;
      e.fired = e.stock - g.tokens;
      e.gains = f.kills - e.kills;
      e.lost = e.initial - f.aliveCount;
      e.delta = Math.max(e.delta, Math.hypot(f.centroidX - e.x, f.centroidZ - e.z));
      if (e.delta >= 1) e.moved ??= t;
      if (e.fired || e.gains || field.stats.contacts > e.contacts) e.engaged ??= t;
      if (field.inside && !e.inside) e.entry ??= t;
      const here =
        !e.inside && field.inside >= Math.max(1, Math.min(zoneQuorum(score), Math.ceil(f.initialCount / 5)));
      a.inside = here ? a.inside + 1 : 0;
      a.led = here && score.zones[g.post]?.leader === f.armyId ? a.led + 1 : 0;
      if (a.inside >= 20) e.arrived ??= t;
      if (a.led >= 20) e.led ??= t;
    }
    options.after?.(w);
  }
  if (options.omit) assert.deepEqual(skipped, [options.omit]);
  assert(options.limit || (w.winnerArmyId >= 0 && score.reason));
  const { records, ...report } = audit.finish();
  const transfers = ledgers.map((a, side) =>
    a.summary(
      reviews
        .filter((r) => r.side === side)
        .reduce((n, b) => n + b.transfers.filter((t) => t.from >= 0).length, 0),
    ),
  );
  const formations = groups.map((row) => {
    const g = s.groups[row.i],
      field = g.field!;
    return {
      ...row,
      metres: r(row.metres),
      last: reading(w, row.i),
      actions: field.stats,
      guardTravel: g.stats.guardTravel,
      spent: g.stats.spent,
    };
  });
  const summary = {
    id: game.id,
    seed: game.seed,
    modes: game.mission!.generals,
    field: game.mission!.commandRules,
    setup: digestState(game),
    ...report,
    reason: score.reason,
    points: score.controlTicks ? controlPoints(score.controlTicks) : null,
    controlTicks: score.controlTicks,
    held: score.held,
    teams: w.getArmySummaries(),
    skipped,
  };
  return { summary, reviews, effects, formations, records, transfers };
}
export type Trace = ReturnType<typeof play>;
