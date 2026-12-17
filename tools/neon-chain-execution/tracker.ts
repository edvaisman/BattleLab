/**
 * Policy-agnostic execution tracker for accepted commander / field orders.
 *
 * Intentionally imports NO general or policy code (neither Fair nor Neural v1),
 * so it can consume current v1 orders as well as future multi-tier commander
 * orders. Reuses BattleLab's official zoneQuorum calculation via injected quorum.
 */

export type Side = 0 | 1;

export interface LegSignature {
  intent: string;
  x: number;
  z: number;
}

export interface AcceptedOrderEvent {
  tick: number;
  side: Side;
  groupIndex: number;
  groupId: string;
  task: string;
  post: number;
  partnerId: string;
  goalX: number;
  goalZ: number;
  /** True if this order counts as a new objective-contest order (secure/relieve when not already inside). */
  isObjectiveOrder: boolean;
  /** Unit-level execution can change even at the same point with the same task. */
  method?: string;
  /** Optional issuer label (e.g. "general", "commander-alpha") for future hierarchy logs. */
  issuer?: string;
}

export interface UnitTickState {
  groupIndex: number;
  groupId: string;
  side: Side;
  aliveCount: number;
  initialCount: number;
  x: number;
  z: number;
  inside: number;
  post: number;
  assignedAt: number;
  locked: boolean;
  routing: boolean;
  rallyPhase: string | null;
  task: string;
  partnerId: string;
  leg: LegSignature | null;
  zoneLeader: number;
}

export type OrderChangeKind =
  | 'initial'
  | 'task-changed'
  | 'partner-changed'
  | 'task-and-partner-changed'
  | 'method-changed'
  | 'target-changed'
  | 'noop-repeat';

export type OrderOutcome =
  | 'sustained-scoring'
  | 'sustained-arrival'
  | 'interrupted-manual-lock'
  | 'interrupted-reroute'
  | 'interrupted-routing-or-rally'
  | 'interrupted-dead'
  | 'moved-away'
  | 'abandoned-at-game-end'
  | 'noop-repeat';

export interface TrackedOrderRecord {
  orderId: number;
  acceptedTick: number;
  side: Side;
  groupIndex: number;
  groupId: string;
  issuer: string;
  method?: string;
  task: string;
  post: number;
  partnerId: string;
  goalX: number;
  goalZ: number;
  isObjectiveOrder: boolean;
  changeKind: OrderChangeKind;
  initialX: number;
  initialZ: number;
  initialDist: number;
  firstChangedLegTick: number | null;
  firstProgressTick: number | null;
  minDist: number;
  finalDist: number;
  netProgressMeters: number;
  maxProgressMeters: number;
  sustainedArrivalTick: number | null;
  sustainedScoringTick: number | null;
  endedTick: number;
  outcome: OrderOutcome;
}

export interface SideExecutionSummary {
  accepted: number;
  objectiveNewOrders: number;
  arrived: number;
  scoring: number;
  withLegChange: number;
  withPhysicalProgress: number;
  byChangeKind: Record<OrderChangeKind, number>;
  byOutcome: Record<OrderOutcome, number>;
}

interface ActiveTrace {
  record: TrackedOrderRecord;
  baselineLegKey: string;
  presentTicks: number;
  leadingTicks: number;
  arrivedCounted: boolean;
  scoringCounted: boolean;
  lastDist: number;
  goalX: number;
  goalZ: number;
  initialDist: number;
  closest: number;
  active: boolean;
}

function legKey(leg: LegSignature | null): string {
  if (!leg) return 'none';
  return `${leg.intent}:${Math.round(leg.x * 10)}:${Math.round(leg.z * 10)}`;
}

function dist2d(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export class OrderExecutionTracker {
  private nextId = 1;
  private readonly records: TrackedOrderRecord[] = [];
  private readonly activeByGroup = new Map<number, ActiveTrace>();
  private readonly lastOrderByGroup = new Map<
    number,
    { method?: string; task: string; post: number; partnerId: string; goalX: number; goalZ: number }
  >();
  private readonly sideCounts: Record<
    Side,
    { accepted: number; objectiveNewOrders: number; arrived: number; scoring: number }
  > = {
    0: { accepted: 0, objectiveNewOrders: 0, arrived: 0, scoring: 0 },
    1: { accepted: 0, objectiveNewOrders: 0, arrived: 0, scoring: 0 },
  };

  /**
   * Register an accepted order at `event.tick` using the unit's current state
   * at acceptance time.
   */
  recordAccepted(event: AcceptedOrderEvent, unit: UnitTickState): TrackedOrderRecord {
    // If a previous trace is still active for this group, close it as rerouted (unless already arrived).
    const prevActive = this.activeByGroup.get(event.groupIndex);
    if (prevActive && prevActive.active) {
      this.closeTrace(
        prevActive,
        event.tick,
        prevActive.arrivedCounted ? 'sustained-arrival' : 'interrupted-reroute',
        unit,
      );
    }

    const prev = this.lastOrderByGroup.get(event.groupIndex);
    let changeKind: OrderChangeKind;
    if (!prev) {
      changeKind = 'initial';
    } else {
      const taskDiff = prev.task !== event.task;
      const partnerDiff = prev.partnerId !== event.partnerId;
      const targetDiff =
        prev.post !== event.post || Math.hypot(prev.goalX - event.goalX, prev.goalZ - event.goalZ) > 0.1;
      if (taskDiff && partnerDiff) changeKind = 'task-and-partner-changed';
      else if (taskDiff) changeKind = 'task-changed';
      else if (partnerDiff) changeKind = 'partner-changed';
      else if (prev.method !== event.method) changeKind = 'method-changed';
      else if (targetDiff) changeKind = 'target-changed';
      else changeKind = 'noop-repeat';
    }

    this.lastOrderByGroup.set(event.groupIndex, {
      task: event.task,
      method: event.method,
      post: event.post,
      partnerId: event.partnerId,
      goalX: event.goalX,
      goalZ: event.goalZ,
    });

    const initDist = dist2d(unit.x, unit.z, event.goalX, event.goalZ);
    const rec: TrackedOrderRecord = {
      orderId: this.nextId++,
      acceptedTick: event.tick,
      side: event.side,
      groupIndex: event.groupIndex,
      groupId: event.groupId,
      issuer: event.issuer ?? 'general',
      task: event.task,
      method: event.method,
      post: event.post,
      partnerId: event.partnerId,
      goalX: Math.round(event.goalX * 100) / 100,
      goalZ: Math.round(event.goalZ * 100) / 100,
      isObjectiveOrder: event.isObjectiveOrder,
      changeKind,
      initialX: Math.round(unit.x * 100) / 100,
      initialZ: Math.round(unit.z * 100) / 100,
      initialDist: Math.round(initDist * 100) / 100,
      firstChangedLegTick: null,
      firstProgressTick: null,
      minDist: Math.round(initDist * 100) / 100,
      finalDist: Math.round(initDist * 100) / 100,
      netProgressMeters: 0,
      maxProgressMeters: 0,
      sustainedArrivalTick: null,
      sustainedScoringTick: null,
      endedTick: event.tick,
      outcome: changeKind === 'noop-repeat' ? 'noop-repeat' : 'abandoned-at-game-end',
    };

    this.records.push(rec);
    this.sideCounts[event.side].accepted++;
    if (event.isObjectiveOrder) {
      this.sideCounts[event.side].objectiveNewOrders++;
    }

    const trace: ActiveTrace = {
      record: rec,
      baselineLegKey: legKey(unit.leg),
      presentTicks: 0,
      leadingTicks: 0,
      arrivedCounted: false,
      scoringCounted: false,
      lastDist: initDist,
      goalX: event.goalX,
      goalZ: event.goalZ,
      initialDist: initDist,
      closest: initDist,
      active: true,
    };
    this.activeByGroup.set(event.groupIndex, trace);
    return rec;
  }

  /**
   * Advance all active order traces by one simulation tick.
   * `quorum` should come directly from BattleLab's `zoneQuorum(score)`.
   */
  stepTick(tick: number, unitsByIndex: ReadonlyMap<number, UnitTickState>, quorum: number): void {
    for (const [groupIndex, trace] of this.activeByGroup) {
      if (!trace.active) continue;
      const u = unitsByIndex.get(groupIndex);
      if (!u) continue;
      const rec = trace.record;

      // Track leg change & physical distance even on acceptance tick+1 onward.
      const d = dist2d(u.x, u.z, trace.goalX, trace.goalZ);
      if (d < trace.closest) {
        trace.closest = d;
        trace.record.minDist = Math.round(d * 100) / 100;
      }
      if (rec.firstProgressTick === null && trace.initialDist - d >= 0.5) {
        rec.firstProgressTick = tick;
      }
      trace.lastDist = d;

      const curLegKey = legKey(u.leg);
      if (rec.firstChangedLegTick === null && curLegKey !== trace.baselineLegKey) {
        rec.firstChangedLegTick = tick;
      }

      // Interruption checks (exact same invalidation conditions as match.ts).
      if (u.aliveCount <= 0) {
        this.closeTrace(trace, tick, 'interrupted-dead', u);
        continue;
      }
      if (u.locked) {
        this.closeTrace(trace, tick, 'interrupted-manual-lock', u);
        continue;
      }
      if (u.routing || (u.rallyPhase !== null && u.rallyPhase !== 'none')) {
        this.closeTrace(trace, tick, 'interrupted-routing-or-rally', u);
        continue;
      }
      if (u.post !== rec.post || u.assignedAt !== rec.acceptedTick) {
        this.closeTrace(trace, tick, trace.arrivedCounted ? 'sustained-arrival' : 'interrupted-reroute', u);
        continue;
      }

      if (tick === rec.acceptedTick) continue;

      // One-second (20 tick) uninterrupted presence & scoring quorum matching tools/neural/match.ts.
      if (rec.isObjectiveOrder) {
        const required = Math.min(quorum, Math.ceil(u.initialCount / 5));
        const here = u.inside >= required;
        trace.presentTicks = here ? trace.presentTicks + 1 : 0;
        trace.leadingTicks = here && u.zoneLeader === u.side ? trace.leadingTicks + 1 : 0;

        if (!trace.arrivedCounted && trace.presentTicks >= 20) {
          trace.arrivedCounted = true;
          rec.sustainedArrivalTick = tick;
          this.sideCounts[rec.side].arrived++;
        }
        if (!trace.scoringCounted && trace.leadingTicks >= 20) {
          trace.scoringCounted = true;
          rec.sustainedScoringTick = tick;
          this.sideCounts[rec.side].scoring++;
          this.closeTrace(trace, tick, 'sustained-scoring', u);
          continue;
        }
      } else {
        // Non-objective orders (e.g. support/hold/relieve already inside): mark sustained arrival
        // once within 3m of goal for 20 consecutive ticks.
        const near = d <= 3.0;
        trace.presentTicks = near ? trace.presentTicks + 1 : 0;
        if (!trace.arrivedCounted && trace.presentTicks >= 20) {
          trace.arrivedCounted = true;
          rec.sustainedArrivalTick = tick;
        }
      }
    }
  }

  /**
   * Finalize any remaining open orders at game end.
   */
  finish(endTick: number, unitsByIndex: ReadonlyMap<number, UnitTickState>): void {
    for (const [groupIndex, trace] of this.activeByGroup) {
      if (!trace.active) continue;
      const u = unitsByIndex.get(groupIndex);
      if (!u) continue;
      const rec = trace.record;
      let outcome: OrderOutcome;
      if (trace.scoringCounted) {
        outcome = 'sustained-scoring';
      } else if (trace.arrivedCounted) {
        outcome = 'sustained-arrival';
      } else if (
        rec.changeKind === 'noop-repeat' &&
        rec.firstChangedLegTick === null &&
        rec.firstProgressTick === null
      ) {
        outcome = 'noop-repeat';
      } else if (trace.lastDist - trace.initialDist >= 1.5 && rec.firstProgressTick === null) {
        outcome = 'moved-away';
      } else {
        outcome = 'abandoned-at-game-end';
      }
      this.closeTrace(trace, endTick, outcome, u);
    }
  }

  private closeTrace(trace: ActiveTrace, tick: number, outcome: OrderOutcome, u: UnitTickState): void {
    const rec = trace.record;
    const finalDist = dist2d(u.x, u.z, trace.goalX, trace.goalZ);
    rec.finalDist = Math.round(finalDist * 100) / 100;
    rec.netProgressMeters = Math.round((trace.initialDist - finalDist) * 100) / 100;
    rec.maxProgressMeters = Math.round((trace.initialDist - trace.closest) * 100) / 100;
    rec.endedTick = tick;
    if (
      outcome === 'interrupted-reroute' &&
      rec.changeKind === 'noop-repeat' &&
      rec.firstChangedLegTick === null &&
      rec.firstProgressTick === null
    ) {
      rec.outcome = 'noop-repeat';
    } else if (
      outcome === 'interrupted-reroute' &&
      finalDist - trace.initialDist >= 1.5 &&
      rec.firstProgressTick === null
    ) {
      rec.outcome = 'moved-away';
    } else {
      rec.outcome = outcome;
    }
    trace.active = false;
  }

  getRecords(): readonly TrackedOrderRecord[] {
    return this.records;
  }

  getSideSummary(side: Side): SideExecutionSummary {
    const byChangeKind: Record<OrderChangeKind, number> = {
      initial: 0,
      'task-changed': 0,
      'partner-changed': 0,
      'task-and-partner-changed': 0,
      'method-changed': 0,
      'target-changed': 0,
      'noop-repeat': 0,
    };
    const byOutcome: Record<OrderOutcome, number> = {
      'sustained-scoring': 0,
      'sustained-arrival': 0,
      'interrupted-manual-lock': 0,
      'interrupted-reroute': 0,
      'interrupted-routing-or-rally': 0,
      'interrupted-dead': 0,
      'moved-away': 0,
      'abandoned-at-game-end': 0,
      'noop-repeat': 0,
    };
    let withLegChange = 0;
    let withPhysicalProgress = 0;

    for (const r of this.records) {
      if (r.side !== side) continue;
      byChangeKind[r.changeKind]++;
      byOutcome[r.outcome]++;
      if (r.firstChangedLegTick !== null) withLegChange++;
      if (r.firstProgressTick !== null) withPhysicalProgress++;
    }

    const c = this.sideCounts[side];
    return {
      accepted: c.accepted,
      objectiveNewOrders: c.objectiveNewOrders,
      arrived: c.arrived,
      scoring: c.scoring,
      withLegChange,
      withPhysicalProgress,
      byChangeKind,
      byOutcome,
    };
  }
}
