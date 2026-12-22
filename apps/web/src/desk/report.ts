/** The display may read a fair detached request before committing. No
 * opponent's body, private choice or future outcome is part of the request. */
import type { BattleSimulation } from '@battlelab/simulation-core';
import type { Board } from '../../../../packages/simulation-core/src/v3/chain/types.js';
import { check, type Setup } from './rules.js';
import type { Draft } from './plans.js';

export function picture(b: Board, names: string[]) {
  const v = b.v,
    c = v.contest;
  check(v.vision === 'fair-reports' && b.profile === 'balanced-v1' && c && v.zones.length === 1);
  const { x, z, radius, leader } = v.zones[0];
  const seen = v.groups.filter((u) => u.relation === 'other');
  const report = b.contact;
  check(seen.length === (report ? 1 : 0));
  const own = new Set(b.units.map((f) => f.index));
  if (report)
    check(
      own.has(report.source) &&
        report.observed <= report.received &&
        report.received <= v.tick &&
        v.tick - report.observed < 120 &&
        seen[0].id === 'report-' + report.source + '-' + report.observed,
    );
  return {
    tick: v.tick,
    side: v.side,
    remaining: v.remaining,
    minimum: c.minimum,
    own: c.own,
    other: c.other,
    target: v.requiredTicks,
    inside: v.own.inside,
    present: v.own.present,
    zone: { x, z, radius, leader },
    width: v.board.width,
    depth: v.board.depth,
    contact: report
      ? {
          observed: report.observed,
          received: report.received,
          source: report.source,
          engaged: report.engaged,
          x: seen[0].x,
          z: seen[0].z,
        }
      : null,
    messages: v.dispatches.map((d) => {
      check(own.has(d.source) && d.arrives <= v.tick && d.observed <= v.tick);
      return { source: d.source, observed: d.observed, received: d.arrives, cause: d.cause };
    }),
    units: b.units.map((u) => {
      const name = names[u.index];
      check(name);
      return {
        unit: u.index,
        name,
        x: u.x,
        z: u.z,
        people: u.people,
        initial: u.initial,
        role: u.role,
        method: u.method,
        task: u.assignment,
        stock: u.stock,
        stamina: u.energy,
        stress: u.stress,
        post: u.sector,
        ready: u.available,
        held: u.heldBack,
        recovering: u.retreating,
        inside: u.inside,
        locked: u.locked,
        committed: u.committed,
        since: u.lastAssigned,
        goal: { x: u.goal.x, z: u.goal.z },
      };
    }),
  };
}

export type Picture = ReturnType<typeof picture>;
export type Unit = Picture['units'][number];
export type Movement = {
  unit: number;
  name: string;
  reason: string;
  startX: number;
  startZ: number;
  initial: number;
  people: number;
  destX: number;
  destZ: number;
  distance: number;
  closest: number;
  startDistance: number;
  arrived?: number;
  replaced?: number;
  lost?: number;
  end: number;
  x: number;
  z: number;
  slot: number;
  partner: number;
  method: string;
  inside: number;
};

export function review(w: BattleSimulation, side: Setup['side']) {
  const m = w.mission!.current.generalDecision!.sides[side],
    chain = m.chain;
  check(m.lastReviewTick === w.tick && chain && m.vision === 'fair-reports' && !m.neuralFallback);
  const confirmed = m.recipients.filter((r) => r.accepted);
  check(confirmed.length === m.recipients.length);
  return {
    tick: w.tick,
    id: chain.directive,
    focus: chain.focus,
    teams: chain.commanders.map((c) => ({
      slot: c.slot,
      tactic: c.tactic,
      members: c.members.slice(),
      count: c.accepted,
    })),
    work: confirmed.map((r) => r.groupIndex).sort((a, b) => a - b),
  };
}
export type Receipt = ReturnType<typeof review>;

/** Follow only the actual work sent at the requested review. A replacement
 * ends this record before the new order can claim the previous movement. */
export function accepted(w: BattleSimulation, brief: Picture, orders: Draft, proof: Receipt): Movement[] {
  const s = w.mission!.current;
  const general = orders.army.options[orders.army.index];
  check(general.id === proof.id && proof.focus === general.focus && brief.tick === proof.tick);
  const movements = orders.commanders.flatMap((c) => {
    const plan = c.options[c.index];
    const command = proof.teams[c.slot];
    check(
      command.tactic === plan.id &&
        command.count === plan.orders.length &&
        command.members.join() === c.members.join(),
    );
    return plan.orders.map((a) => {
      const u = brief.units.find((f) => f.unit === a.unit);
      const g = s.groups[a.unit];
      check(
        u && u.ready && !u.locked && g.assignedAt === proof.tick && g.field!.order.issuer?.slot === c.slot,
      );
      const d = Math.hypot(g.goalX - u.x, g.goalZ - u.z);
      return {
        unit: a.unit,
        name: u.name,
        reason: a.reason,
        startX: u.x,
        startZ: u.z,
        x: u.x,
        z: u.z,
        destX: g.goalX,
        destZ: g.goalZ,
        startDistance: d,
        distance: d,
        closest: d,
        initial: u.people,
        people: u.people,
        inside: u.inside,
        slot: c.slot,
        partner: a.partner,
        method: a.method ?? a.task,
        ...(d <= 12 ? { arrived: proof.tick } : {}),
        end: proof.tick,
      };
    });
  });
  check(
    proof.work.join() ===
      movements
        .map((m) => m.unit)
        .sort((a, b) => a - b)
        .join(),
  );
  return movements;
}
export function follow(w: BattleSimulation, movements: Movement[]) {
  for (const row of movements) {
    if (row.replaced || row.lost) continue;
    const f = w.formations[row.unit],
      g = w.mission!.current.groups[row.unit];
    // Mission.prepare refreshes the centroid before dispatch. Include
    // that last sample in the old assignment, then close it immediately.
    if (g.assignedAt === w.tick && row.end < w.tick) row.replaced = w.tick;
    row.end = w.tick;
    row.people = f.aliveCount;
    row.inside = g.field!.inside;
    if (!f.aliveCount || f.isRouting || g.rally?.phase === 'reforming') {
      row.lost = w.tick;
      continue;
    }
    row.x = f.centroidX;
    row.z = f.centroidZ;
    row.distance = Math.hypot(row.x - row.destX, row.z - row.destZ);
    row.closest = Math.min(row.closest, row.distance);
    if (row.distance <= 12 && !row.arrived) row.arrived = w.tick;
  }
}
export type Debrief = {
  tick: number;
  end: number;
  goal: string;
  choice: string;
  focus: number;
  area: Picture['zone'];
  target: number;
  commanderChanges: number;
  automatic: boolean;
  moves: Movement[];
  reviews: Receipt[];
  before: [number, number];
  after: [number, number];
  paths: { unit: number; x: number; z: number; at: number }[][];
};
export function finish(w: BattleSimulation, side: Setup['side']) {
  const score = w.mission!.current.score;
  const pts = score.controlTicks;
  check(w.winnerArmyId >= 0 && score.reason && pts);
  const armies = w.getArmySummaries();
  const losses = armies.map((s) => s.casualties);
  return {
    tick: w.tick,
    reason: score.reason,
    winner: w.winnerArmyId,
    own: pts[side],
    other: pts[1 - side],
    withdrawn: armies[side].withdrawn,
    otherWithdrawn: armies[1 - side].withdrawn,
    losses: losses[side],
    otherLosses: losses[1 - side],
  };
}
export type Ending = ReturnType<typeof finish>;
