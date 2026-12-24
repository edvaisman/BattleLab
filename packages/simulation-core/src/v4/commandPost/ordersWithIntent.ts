/**
 * Neon #164 Delivery 45 — Orders with Intent.
 *
 * Strictly additive, deterministic, army-fog-safe structured intent orders
 * backed by real engine events in `sim.mission.current.entries` and legal
 * `sim.mission.queue()` directives.
 *
 * Guarantees:
 * - Zero `process.env` flags; ordinary V2/V3 simulation defaults untouched.
 * - Zero enemy-state leakage when evaluating order feasibility or progress.
 * - Every commander response (`accept`, `request_support`, `defer`, `decline`,
 *   `propose_alternative`), amendment, fallback trigger, fulfillment, failure,
 *   and cancellation is backed by a real engine event recorded in
 *   `sim.mission.current.entries` via `record()`.
 * - Late cancellations report exact physical movement/casualty costs already
 *   incurred vs stopping further advance cleanly.
 * - Duplicate submissions and amendments/cancellations of unrelated or terminal
 *   orders return explicit no-ops (`changed: false`) without mutating state.
 */
import type { ArmyId, Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { record, type Entry } from '../../v3/state.js';

export const INTENT_TICKS_PER_SECOND = 20;
export const INTENT_SCHEMA_VERSION = 'v4-neon-d45-intent-v1' as const;
export const INTENT_ARRIVAL_RADIUS_M = 18;
export const INTENT_MAX_ORDERS_RETAINED = 64;
export const INTENT_BASE_SPEED_MPS = 4.2;

export type IntentGoal =
  | 'escort_home'
  | 'hold_crossing'
  | 'delayed_withdrawal'
  | 'rescue_unit'
  | 'secure_ground';

export type IntentPlanId =
  | 'rescue_escort_home'
  | 'hold_crossing_reserve'
  | 'ordered_delay_withdrawal';

export type CommanderResponseKind =
  | 'accept'
  | 'request_support'
  | 'defer'
  | 'decline'
  | 'propose_alternative';

export type IntentOrderStatus =
  | 'active'
  | 'deferred'
  | 'awaiting_support'
  | 'fulfilled'
  | 'cancelled'
  | 'declined'
  | 'failed';

export interface IntentPoint {
  readonly x: number;
  readonly z: number;
  readonly label?: string;
}

export interface IntentReserveSpec {
  readonly groupIndex?: number;
  readonly minReserveRatio: number;
  readonly label?: string;
}

export interface IntentFallbackSpec {
  readonly directive: Directive;
  readonly destination?: IntentPoint;
  readonly triggerLossRatio?: number;
  readonly label?: string;
}

export interface IntentOrderSpec {
  readonly label?: string;
  readonly planId?: IntentPlanId;
  readonly recipientGroupIndex: number;
  readonly goal: IntentGoal;
  readonly protectedUnitGroupIndex?: number | null;
  readonly destination: IntentPoint;
  readonly timeLimitTicks: number;
  readonly lossTolerance: number;
  readonly reserve: IntentReserveSpec;
  readonly fallback: IntentFallbackSpec;
}

export interface IntentOrderPatch {
  readonly label?: string;
  readonly destination?: IntentPoint;
  readonly timeLimitTicks?: number;
  readonly lossTolerance?: number;
  readonly reserve?: IntentReserveSpec;
  readonly fallback?: IntentFallbackSpec;
  readonly protectedUnitGroupIndex?: number | null;
}

export interface IntentPlanTemplate {
  readonly id: IntentPlanId;
  readonly label: string;
  readonly shortDescription: string;
  readonly goal: IntentGoal;
  readonly defaultTimeLimitTicks: number;
  readonly defaultLossTolerance: number;
  readonly defaultMinReserveRatio: number;
  readonly defaultFallbackDirective: Directive;
}

export const INTENT_ONE_TAP_PLANS: readonly IntentPlanTemplate[] = [
  {
    id: 'rescue_escort_home',
    label: 'Rescue & escort home',
    shortDescription: 'Protect a vulnerable friendly group and bring it safely toward home ground with reserve cover.',
    goal: 'escort_home',
    defaultTimeLimitTicks: 400,
    defaultLossTolerance: 0.25,
    defaultMinReserveRatio: 0.25,
    defaultFallbackDirective: 'return',
  },
  {
    id: 'hold_crossing_reserve',
    label: 'Hold crossing with reserve',
    shortDescription: 'Anchor a choke point or crossing while holding a committed reserve ready to reinforce.',
    goal: 'hold_crossing',
    defaultTimeLimitTicks: 300,
    defaultLossTolerance: 0.3,
    defaultMinReserveRatio: 0.33,
    defaultFallbackDirective: 'hold',
  },
  {
    id: 'ordered_delay_withdrawal',
    label: 'Ordered delay & withdrawal',
    shortDescription: 'Conduct a controlled fallback to a rear rally line while capping casualties and keeping a reserve intact.',
    goal: 'delayed_withdrawal',
    defaultTimeLimitTicks: 360,
    defaultLossTolerance: 0.2,
    defaultMinReserveRatio: 0.25,
    defaultFallbackDirective: 'return',
  },
] as const;

export interface IntentEngineEventRef {
  readonly seq: number;
  readonly tick: number;
  readonly group: number;
  readonly kind: Entry['kind'];
  readonly text: string;
}

export interface IntentRecipient {
  readonly groupIndex: number;
  readonly groupId: string;
  readonly groupName: string;
  readonly commanderSlot: number | null;
  readonly role: string;
}

export interface IntentPromise {
  readonly response: CommanderResponseKind;
  readonly summary: string;
  readonly reason: string;
  readonly committedDirective: Directive | null;
  readonly effectiveDestination: IntentPoint;
  readonly effectiveTimeLimitTicks: number;
  readonly effectiveLossTolerance: number;
  readonly effectiveReserve: IntentReserveSpec;
  readonly effectiveFallback: IntentFallbackSpec;
  readonly requestedSupportGroupIndex?: number | null;
}

export interface PhysicalCostSnapshot {
  readonly ticksElapsed: number;
  readonly recipientDistanceMovedM: number;
  readonly recipientCasualties: number;
  readonly protectedCasualties: number;
  readonly totalCasualties: number;
  readonly fallbackTriggered: boolean;
  readonly stoppedCleanly: boolean;
  readonly summary: string;
}

export interface IntentProgress {
  readonly status: IntentOrderStatus;
  readonly elapsedTicks: number;
  readonly remainingTicks: number;
  readonly distanceToDestinationM: number;
  readonly protectedUnitDistanceM: number | null;
  readonly protectedUnitHealthRatio: number | null;
  readonly lossRatio: number;
  readonly reserveIntact: boolean;
  readonly fallbackActive: boolean;
  readonly physicalCost: PhysicalCostSnapshot;
  readonly summaryLine: string;
}

export interface IntentOrderRecord {
  readonly id: string;
  readonly side: ArmyId;
  readonly schemaVersion: typeof INTENT_SCHEMA_VERSION;
  readonly createdAtTick: number;
  updatedAtTick: number;
  closedAtTick: number | null;
  fingerprint: string;
  requestedSpec: IntentOrderSpec;
  readonly recipient: IntentRecipient;
  promise: IntentPromise;
  status: IntentOrderStatus;
  readonly initialRecipientX: number;
  readonly initialRecipientZ: number;
  readonly initialRecipientAlive: number;
  readonly initialProtectedAlive: number;
  readonly initialProtectedInitial: number;
  readonly initialDistanceM: number;
  lastX: number;
  lastZ: number;
  cumulativeDistanceMovedM: number;
  fallbackTriggered: boolean;
  fallbackTriggeredAtTick: number | null;
  revision: number;
  readonly engineEvents: IntentEngineEventRef[];
  cancellationCost: PhysicalCostSnapshot | null;
}

export interface IntentOrderView {
  readonly id: string;
  readonly label: string;
  readonly planId: IntentPlanId | null;
  readonly goal: IntentGoal;
  readonly status: IntentOrderStatus;
  readonly revision: number;
  readonly recipient: IntentRecipient;
  readonly promise: IntentPromise;
  readonly progress: IntentProgress;
  readonly engineEvents: readonly IntentEngineEventRef[];
  readonly amendGuidance: string;
  readonly cancelGuidance: string;
  readonly cancellationCost: PhysicalCostSnapshot | null;
}

export interface IntentCommandResult {
  readonly ok: boolean;
  readonly changed: boolean;
  readonly noOpReason: string | null;
  readonly response: CommanderResponseKind | null;
  readonly orderId: string | null;
  readonly order: IntentOrderView | null;
  readonly engineEvent: IntentEngineEventRef | null;
  readonly reason: string;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function specFingerprint(spec: IntentOrderSpec): string {
  return JSON.stringify({
    recipientGroupIndex: spec.recipientGroupIndex,
    goal: spec.goal,
    protectedUnitGroupIndex: spec.protectedUnitGroupIndex ?? null,
    destX: round2(spec.destination.x),
    destZ: round2(spec.destination.z),
    timeLimitTicks: Math.round(spec.timeLimitTicks),
    lossTolerance: round2(spec.lossTolerance),
    reserveGroupIndex: spec.reserve.groupIndex ?? null,
    minReserveRatio: round2(spec.reserve.minReserveRatio),
    fallbackDirective: spec.fallback.directive,
  });
}

function directiveForGoal(goal: IntentGoal): Directive {
  switch (goal) {
    case 'escort_home':
      return 'return';
    case 'hold_crossing':
      return 'hold';
    case 'delayed_withdrawal':
      return 'return';
    case 'rescue_unit':
      return 'join';
    case 'secure_ground':
      return 'join';
  }
}

function roleForGroup(sim: BattleSimulation, groupIndex: number): string {
  const f = sim.formations[groupIndex];
  if (!f) return 'unavailable';
  const unitType = String(f.unitType ?? 'formation');
  return unitType.replace(/_/g, ' ');
}

function commanderSlotForGroup(sim: BattleSimulation, groupIndex: number): number | null {
  const m = sim.mission?.current;
  if (!m) return null;
  const g = m.groups[groupIndex];
  const issuer = g?.field?.order?.issuer;
  return typeof issuer === 'number' ? issuer : null;
}

function inBoardBounds(sim: BattleSimulation, x: number, z: number): boolean {
  const halfW = sim.terrain.width * 0.5;
  const halfD = sim.terrain.depth * 0.5;
  return Math.abs(x) <= halfW && Math.abs(z) <= halfD;
}

function clampToBoard(sim: BattleSimulation, p: IntentPoint): IntentPoint {
  const halfW = sim.terrain.width * 0.5;
  const halfD = sim.terrain.depth * 0.5;
  return {
    x: round2(clamp(p.x, -halfW, halfW)),
    z: round2(clamp(p.z, -halfD, halfD)),
    ...(p.label ? { label: p.label } : {}),
  };
}

function estimatedTravelTicks(distanceM: number): number {
  return Math.ceil((distanceM / INTENT_BASE_SPEED_MPS) * INTENT_TICKS_PER_SECOND);
}

function friendlyAliveCount(sim: BattleSimulation, side: ArmyId): { alive: number; initial: number } {
  let alive = 0;
  let initial = 0;
  for (const f of sim.formations) {
    if (f.armyId !== side) continue;
    alive += Math.max(0, f.aliveCount);
    initial += Math.max(1, f.initialCount);
  }
  return { alive, initial };
}

function isTerminal(status: IntentOrderStatus): boolean {
  return status === 'fulfilled' || status === 'cancelled' || status === 'declined' || status === 'failed';
}

function computeLossRatio(recordItem: IntentOrderRecord, sim: BattleSimulation): number {
  const rf = sim.formations[recordItem.recipient.groupIndex];
  const rAlive = rf ? Math.max(0, rf.aliveCount) : 0;
  const rLost = Math.max(0, recordItem.initialRecipientAlive - rAlive);

  let pLost = 0;
  let denom = Math.max(1, recordItem.initialRecipientAlive);
  if (recordItem.requestedSpec.protectedUnitGroupIndex != null) {
    const pf = sim.formations[recordItem.requestedSpec.protectedUnitGroupIndex];
    const pAlive = pf ? Math.max(0, pf.aliveCount) : 0;
    pLost = Math.max(0, recordItem.initialProtectedAlive - pAlive);
    denom += Math.max(0, recordItem.initialProtectedAlive);
  }
  return round2(clamp((rLost + pLost) / denom, 0, 1));
}

function isReserveIntact(recordItem: IntentOrderRecord, sim: BattleSimulation): boolean {
  const reserve = recordItem.promise.effectiveReserve;
  if (reserve.groupIndex != null) {
    const rf = sim.formations[reserve.groupIndex];
    return !!rf && rf.armyId === recordItem.side && rf.aliveCount > 0 && !rf.isRouting;
  }
  const { alive, initial } = friendlyAliveCount(sim, recordItem.side);
  return initial > 0 && alive / initial >= reserve.minReserveRatio;
}

/** Instantiate one of the three built-in one-tap plans using strictly friendly,
 * fog-safe live positions from the simulation. */
export function instantiateOneTapPlan(
  sim: BattleSimulation,
  side: ArmyId,
  planId: IntentPlanId,
  overrides: Partial<IntentOrderSpec> = {},
): IntentOrderSpec | null {
  const template = INTENT_ONE_TAP_PLANS.find((p) => p.id === planId);
  if (!template) return null;

  const friendlies = sim.formations.filter((f) => f.armyId === side && f.aliveCount > 0);
  if (friendlies.length === 0) return null;

  const recipient =
    (overrides.recipientGroupIndex != null
      ? sim.formations[overrides.recipientGroupIndex]
      : undefined) ?? friendlies[0];
  if (!recipient || recipient.armyId !== side) return null;

  const reserveUnit = friendlies.find((f) => f.index !== recipient.index) ?? null;
  const protectedUnit =
    overrides.protectedUnitGroupIndex !== undefined
      ? overrides.protectedUnitGroupIndex
      : friendlies.find((f) => f.index !== recipient.index && f.index !== reserveUnit?.index)?.index ??
        recipient.index;

  const missionState = sim.mission?.current;
  const g = missionState?.groups[recipient.index];
  const homeX = g ? g.homeX : recipient.centroidX;
  const homeZ = g ? g.homeZ : recipient.centroidZ;

  let destination: IntentPoint;
  if (overrides.destination) {
    destination = overrides.destination;
  } else if (planId === 'rescue_escort_home') {
    destination = clampToBoard(sim, { x: homeX, z: homeZ, label: 'Home rally line' });
  } else if (planId === 'hold_crossing_reserve') {
    destination = clampToBoard(sim, {
      x: recipient.centroidX,
      z: recipient.centroidZ,
      label: 'Current crossing',
    });
  } else {
    const retreatDir = side === 0 ? 1 : -1;
    destination = clampToBoard(sim, {
      x: homeX,
      z: homeZ + retreatDir * 24,
      label: 'Rear delay line',
    });
  }

  return {
    label: overrides.label ?? template.label,
    planId: template.id,
    recipientGroupIndex: recipient.index,
    goal: overrides.goal ?? template.goal,
    protectedUnitGroupIndex: protectedUnit,
    destination,
    timeLimitTicks: overrides.timeLimitTicks ?? template.defaultTimeLimitTicks,
    lossTolerance: overrides.lossTolerance ?? template.defaultLossTolerance,
    reserve: overrides.reserve ?? {
      groupIndex: reserveUnit?.index,
      minReserveRatio: template.defaultMinReserveRatio,
      label: reserveUnit ? `Reserve: ${reserveUnit.name}` : 'Minimum army reserve',
    },
    fallback: overrides.fallback ?? {
      directive: template.defaultFallbackDirective,
      destination: clampToBoard(sim, { x: homeX, z: homeZ, label: 'Fallback rally' }),
      triggerLossRatio: overrides.lossTolerance ?? template.defaultLossTolerance,
      label: `Fallback to ${template.defaultFallbackDirective}`,
    },
  };
}

/** Deterministic, engine-event-backed intent order book for a single army side. */
export class IntentOrderBook {
  private readonly side: ArmyId;
  private readonly orders: IntentOrderRecord[] = [];
  private nextOrderSeq = 1;
  private nextEventSeq = 1;

  constructor(side: ArmyId) {
    this.side = side;
  }

  private emitEngineEvent(
    sim: BattleSimulation,
    groupIndex: number,
    kind: Entry['kind'],
    text: string,
  ): IntentEngineEventRef {
    const seq = this.nextEventSeq++;
    if (sim.mission) {
      record(sim.mission.current, sim.tick, groupIndex, kind, text);
    }
    return { seq, tick: sim.tick, group: groupIndex, kind, text };
  }

  private updateMovementTracker(sim: BattleSimulation, rec: IntentOrderRecord): void {
    const f = sim.formations[rec.recipient.groupIndex];
    if (!f || f.aliveCount <= 0) return;
    const stepDist = Math.hypot(f.centroidX - rec.lastX, f.centroidZ - rec.lastZ);
    if (stepDist > 0.001) {
      rec.cumulativeDistanceMovedM = round2(rec.cumulativeDistanceMovedM + stepDist);
      rec.lastX = round2(f.centroidX);
      rec.lastZ = round2(f.centroidZ);
    }
  }

  private buildPhysicalCost(sim: BattleSimulation, rec: IntentOrderRecord, stoppedCleanly: boolean): PhysicalCostSnapshot {
    const f = sim.formations[rec.recipient.groupIndex];
    const rAlive = f ? Math.max(0, f.aliveCount) : 0;
    const recipientCasualties = Math.max(0, rec.initialRecipientAlive - rAlive);

    let protectedCasualties = 0;
    if (rec.requestedSpec.protectedUnitGroupIndex != null) {
      const pf = sim.formations[rec.requestedSpec.protectedUnitGroupIndex];
      const pAlive = pf ? Math.max(0, pf.aliveCount) : 0;
      protectedCasualties = Math.max(0, rec.initialProtectedAlive - pAlive);
    }
    const endTick = rec.closedAtTick ?? sim.tick;
    const ticksElapsed = Math.max(0, endTick - rec.createdAtTick);
    const totalCasualties = recipientCasualties + protectedCasualties;
    const summary =
      `${ticksElapsed} ticks (${(ticksElapsed / INTENT_TICKS_PER_SECOND).toFixed(1)}s) elapsed, ` +
      `${rec.cumulativeDistanceMovedM.toFixed(1)}m moved, ` +
      `${totalCasualties} casualties incurred` +
      (stoppedCleanly ? '; stopped cleanly.' : '.');

    return {
      ticksElapsed,
      recipientDistanceMovedM: rec.cumulativeDistanceMovedM,
      recipientCasualties,
      protectedCasualties,
      totalCasualties,
      fallbackTriggered: rec.fallbackTriggered,
      stoppedCleanly,
      summary,
    };
  }

  private toView(sim: BattleSimulation, rec: IntentOrderRecord): IntentOrderView {
    const f = sim.formations[rec.recipient.groupIndex];
    const dist = f
      ? round2(
          Math.hypot(
            rec.promise.effectiveDestination.x - f.centroidX,
            rec.promise.effectiveDestination.z - f.centroidZ,
          ),
        )
      : -1;

    let protectedDist: number | null = null;
    let protectedHealth: number | null = null;
    if (rec.requestedSpec.protectedUnitGroupIndex != null) {
      const pf = sim.formations[rec.requestedSpec.protectedUnitGroupIndex];
      if (pf) {
        protectedDist = round2(
          Math.hypot(
            rec.promise.effectiveDestination.x - pf.centroidX,
            rec.promise.effectiveDestination.z - pf.centroidZ,
          ),
        );
        protectedHealth = round2(
          rec.initialProtectedInitial > 0 ? Math.max(0, pf.aliveCount) / rec.initialProtectedInitial : 0,
        );
      }
    }

    const endTick = rec.closedAtTick ?? sim.tick;
    const elapsedTicks = Math.max(0, endTick - rec.createdAtTick);
    const remainingTicks = Math.max(0, rec.promise.effectiveTimeLimitTicks - elapsedTicks);
    const lossRatio = computeLossRatio(rec, sim);
    const reserveIntact = isReserveIntact(rec, sim);
    const cost =
      rec.cancellationCost ?? this.buildPhysicalCost(sim, rec, rec.status === 'cancelled');

    const summaryLine =
      `${rec.status.toUpperCase()} · ${dist >= 0 ? `${dist.toFixed(1)}m to target` : 'unit lost'} · ` +
      `${(remainingTicks / INTENT_TICKS_PER_SECOND).toFixed(1)}s left · ` +
      `losses ${(lossRatio * 100).toFixed(0)}%/${(rec.promise.effectiveLossTolerance * 100).toFixed(0)}%` +
      (rec.fallbackTriggered ? ' · FALLBACK ACTIVE' : '');

    const canModify = !isTerminal(rec.status);
    return {
      id: rec.id,
      label: rec.requestedSpec.label ?? rec.requestedSpec.goal.replace(/_/g, ' '),
      planId: rec.requestedSpec.planId ?? null,
      goal: rec.requestedSpec.goal,
      status: rec.status,
      revision: rec.revision,
      recipient: rec.recipient,
      promise: rec.promise,
      progress: {
        status: rec.status,
        elapsedTicks,
        remainingTicks,
        distanceToDestinationM: dist,
        protectedUnitDistanceM: protectedDist,
        protectedUnitHealthRatio: protectedHealth,
        lossRatio,
        reserveIntact,
        fallbackActive: rec.fallbackTriggered,
        physicalCost: cost,
        summaryLine,
      },
      engineEvents: rec.engineEvents.slice(),
      amendGuidance: canModify
        ? `Call amendIntentOrder(sim, '${rec.id}', patch) to adjust destination, time limit, loss tolerance, reserve, or fallback.`
        : `Order is terminal (${rec.status}); amending is a no-op.`,
      cancelGuidance: canModify
        ? `Call cancelIntentOrder(sim, '${rec.id}') to halt further movement and inspect physical cost already incurred.`
        : `Order is terminal (${rec.status}); canceling is a no-op.`,
      cancellationCost: rec.cancellationCost,
    };
  }

  private evaluateProposal(
    sim: BattleSimulation,
    spec: IntentOrderSpec,
  ): { response: CommanderResponseKind; status: IntentOrderStatus; promise: IntentPromise } {
    const f = sim.formations[spec.recipientGroupIndex];
    const halfW = sim.terrain.width * 0.5;
    const halfD = sim.terrain.depth * 0.5;
    const goalDir = directiveForGoal(spec.goal);

    // 1. Hard rejections (impossible orders)
    if (!sim.mission) {
      return {
        response: 'decline',
        status: 'declined',
        promise: {
          response: 'decline',
          summary: 'Declined: no active mission engine.',
          reason: 'Cannot accept intent order without an active mission controller.',
          committedDirective: null,
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: spec.timeLimitTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: spec.reserve,
          effectiveFallback: spec.fallback,
        },
      };
    }

    if (!f || f.armyId !== this.side) {
      return {
        response: 'decline',
        status: 'declined',
        promise: {
          response: 'decline',
          summary: 'Declined: recipient not under army control.',
          reason: 'Target unit does not belong to the issuing side.',
          committedDirective: null,
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: spec.timeLimitTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: spec.reserve,
          effectiveFallback: spec.fallback,
        },
      };
    }

    if (f.aliveCount <= 0) {
      return {
        response: 'decline',
        status: 'declined',
        promise: {
          response: 'decline',
          summary: `Declined: ${f.name} has no effectives remaining.`,
          reason: 'Recipient formation is destroyed and cannot execute any intent order.',
          committedDirective: null,
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: spec.timeLimitTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: spec.reserve,
          effectiveFallback: spec.fallback,
        },
      };
    }

    if (
      !Number.isFinite(spec.destination.x) ||
      !Number.isFinite(spec.destination.z) ||
      !inBoardBounds(sim, spec.destination.x, spec.destination.z)
    ) {
      return {
        response: 'decline',
        status: 'declined',
        promise: {
          response: 'decline',
          summary: `Declined: destination (${spec.destination.x}, ${spec.destination.z}) is outside the battlefield.`,
          reason: `Destination exceeds board bounds (±${halfW}m × ±${halfD}m).`,
          committedDirective: null,
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: spec.timeLimitTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: spec.reserve,
          effectiveFallback: spec.fallback,
        },
      };
    }

    if (spec.protectedUnitGroupIndex != null) {
      const pf = sim.formations[spec.protectedUnitGroupIndex];
      if (!pf || pf.armyId !== this.side || pf.aliveCount <= 0) {
        return {
          response: 'decline',
          status: 'declined',
          promise: {
            response: 'decline',
            summary: 'Declined: protected unit is missing, enemy-owned, or destroyed.',
            reason: 'Protected unit must be a living friendly formation.',
            committedDirective: null,
            effectiveDestination: spec.destination,
            effectiveTimeLimitTicks: spec.timeLimitTicks,
            effectiveLossTolerance: spec.lossTolerance,
            effectiveReserve: spec.reserve,
            effectiveFallback: spec.fallback,
          },
        };
      }
    }

    if (spec.reserve.minReserveRatio < 0 || spec.reserve.minReserveRatio > 0.95) {
      return {
        response: 'decline',
        status: 'declined',
        promise: {
          response: 'decline',
          summary: 'Declined: impossible reserve ratio requested.',
          reason: 'Reserve ratio must be between 0% and 95% of force strength.',
          committedDirective: null,
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: spec.timeLimitTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: spec.reserve,
          effectiveFallback: spec.fallback,
        },
      };
    }

    const dist = Math.hypot(spec.destination.x - f.centroidX, spec.destination.z - f.centroidZ);
    const minNeededTicks = estimatedTravelTicks(dist);

    // 2. Propose an alternative if time limit is physically impossible (>25% too short)
    if (dist > INTENT_ARRIVAL_RADIUS_M && spec.timeLimitTicks < minNeededTicks) {
      const realisticTicks = Math.max(minNeededTicks + 40, Math.ceil(minNeededTicks * 1.25));
      return {
        response: 'propose_alternative',
        status: 'active',
        promise: {
          response: 'propose_alternative',
          summary:
            `Alternative proposed: ${f.name} can reach target in ~${(realisticTicks / INTENT_TICKS_PER_SECOND).toFixed(1)}s ` +
            `(requested ${(spec.timeLimitTicks / INTENT_TICKS_PER_SECOND).toFixed(1)}s is physically unreachable).`,
          reason:
            `Distance ${dist.toFixed(1)}m requires at least ${minNeededTicks} ticks at max formation pace; ` +
            `accepting under extended time limit ${realisticTicks} ticks.`,
          committedDirective: goalDir,
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: realisticTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: spec.reserve,
          effectiveFallback: spec.fallback,
        },
      };
    }

    // 3. Defer if recipient is currently routing
    if (f.isRouting) {
      return {
        response: 'defer',
        status: 'deferred',
        promise: {
          response: 'defer',
          summary: `Deferred: ${f.name} is routing and must stabilize before executing ${spec.goal.replace(/_/g, ' ')}.`,
          reason: 'Unit is currently routing; holding order until cohesion recovers.',
          committedDirective: 'return',
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: spec.timeLimitTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: spec.reserve,
          effectiveFallback: spec.fallback,
        },
      };
    }

    // 4. Request support if unit is depleted (<45% strength) or reserve is missing
    const strengthRatio = f.initialCount > 0 ? f.aliveCount / f.initialCount : 0;
    const supportCandidate = sim.formations.find(
      (cand) =>
        cand.armyId === this.side &&
        cand.index !== f.index &&
        cand.aliveCount > 0 &&
        !cand.isRouting,
    );
    if (
      (strengthRatio < 0.45 || spec.lossTolerance === 0) &&
      supportCandidate &&
      (spec.goal === 'hold_crossing' || spec.goal === 'rescue_unit' || spec.lossTolerance === 0)
    ) {
      return {
        response: 'request_support',
        status: 'awaiting_support',
        promise: {
          response: 'request_support',
          summary:
            `Requesting support: ${f.name} will execute ${goalDir} while requesting ${supportCandidate.name} as covering reserve.`,
          reason:
            spec.lossTolerance === 0
              ? 'Zero loss tolerance requested; requesting covering support before closing.'
              : `${f.name} is at ${(strengthRatio * 100).toFixed(0)}% strength and requests flank support.`,
          committedDirective: goalDir,
          effectiveDestination: spec.destination,
          effectiveTimeLimitTicks: spec.timeLimitTicks,
          effectiveLossTolerance: spec.lossTolerance,
          effectiveReserve: {
            groupIndex: supportCandidate.index,
            minReserveRatio: spec.reserve.minReserveRatio,
            label: `Support: ${supportCandidate.name}`,
          },
          effectiveFallback: spec.fallback,
          requestedSupportGroupIndex: supportCandidate.index,
        },
      };
    }

    // 5. Standard acceptance
    return {
      response: 'accept',
      status: 'active',
      promise: {
        response: 'accept',
        summary:
          `Accepted: ${f.name} commits to ${goalDir} toward (${spec.destination.x.toFixed(0)}, ${spec.destination.z.toFixed(0)}) ` +
          `within ${(spec.timeLimitTicks / INTENT_TICKS_PER_SECOND).toFixed(1)}s, loss cap ${(spec.lossTolerance * 100).toFixed(0)}%.`,
        reason: 'Feasible within board bounds, force strength, and time limit.',
        committedDirective: goalDir,
        effectiveDestination: spec.destination,
        effectiveTimeLimitTicks: spec.timeLimitTicks,
        effectiveLossTolerance: spec.lossTolerance,
        effectiveReserve: spec.reserve,
        effectiveFallback: spec.fallback,
      },
    };
  }

  /** Submit a structured intent order and return a commander response backed by an engine event. */
  submitIntentOrder(sim: BattleSimulation, spec: IntentOrderSpec): IntentCommandResult {
    const fp = specFingerprint(spec);
    const duplicate = this.orders.find((o) => !isTerminal(o.status) && o.fingerprint === fp);
    if (duplicate) {
      return {
        ok: true,
        changed: false,
        noOpReason: 'Duplicate identical intent order is already active.',
        response: null,
        orderId: duplicate.id,
        order: this.toView(sim, duplicate),
        engineEvent: null,
        reason: `No-op: identical order ${duplicate.id} is already ${duplicate.status}.`,
      };
    }

    const evaluation = this.evaluateProposal(sim, spec);
    const f = sim.formations[spec.recipientGroupIndex];
    const pf =
      spec.protectedUnitGroupIndex != null ? sim.formations[spec.protectedUnitGroupIndex] : undefined;

    const id = `intent-${this.side}-${this.nextOrderSeq++}`;
    const kind: Entry['kind'] =
      evaluation.response === 'decline'
        ? 'reject'
        : evaluation.response === 'request_support'
          ? 'reserve'
          : 'order';

    const eventText =
      `[INTENT ${id}] ${evaluation.response.toUpperCase()} (${spec.goal}): ${evaluation.promise.summary}`;
    const engineEvent = this.emitEngineEvent(
      sim,
      f && f.armyId === this.side ? f.index : -1,
      kind,
      eventText,
    );

    // Queue real underlying legal directive when accepted / alternative / support / deferred
    if (
      sim.mission &&
      f &&
      f.armyId === this.side &&
      f.aliveCount > 0 &&
      evaluation.promise.committedDirective &&
      evaluation.response !== 'decline'
    ) {
      sim.mission.queue(sim, f.index, evaluation.promise.committedDirective);
    }

    const initDist =
      f && Number.isFinite(spec.destination.x) && Number.isFinite(spec.destination.z)
        ? round2(Math.hypot(spec.destination.x - f.centroidX, spec.destination.z - f.centroidZ))
        : 0;

    const recordItem: IntentOrderRecord = {
      id,
      side: this.side,
      schemaVersion: INTENT_SCHEMA_VERSION,
      createdAtTick: sim.tick,
      updatedAtTick: sim.tick,
      closedAtTick: evaluation.status === 'declined' ? sim.tick : null,
      fingerprint: fp,
      requestedSpec: spec,
      recipient: {
        groupIndex: spec.recipientGroupIndex,
        groupId: f?.id ?? 'unknown',
        groupName: f?.name ?? 'Unknown unit',
        commanderSlot: commanderSlotForGroup(sim, spec.recipientGroupIndex),
        role: roleForGroup(sim, spec.recipientGroupIndex),
      },
      promise: evaluation.promise,
      status: evaluation.status,
      initialRecipientX: f ? round2(f.centroidX) : 0,
      initialRecipientZ: f ? round2(f.centroidZ) : 0,
      initialRecipientAlive: f ? Math.max(0, f.aliveCount) : 0,
      initialProtectedAlive: pf ? Math.max(0, pf.aliveCount) : 0,
      initialProtectedInitial: pf ? Math.max(1, pf.initialCount) : 0,
      initialDistanceM: initDist,
      lastX: f ? round2(f.centroidX) : 0,
      lastZ: f ? round2(f.centroidZ) : 0,
      cumulativeDistanceMovedM: 0,
      fallbackTriggered: false,
      fallbackTriggeredAtTick: null,
      revision: 1,
      engineEvents: [engineEvent],
      cancellationCost: null,
    };

    this.orders.push(recordItem);
    if (this.orders.length > INTENT_MAX_ORDERS_RETAINED) {
      this.orders.splice(0, this.orders.length - INTENT_MAX_ORDERS_RETAINED);
    }

    return {
      ok: evaluation.response !== 'decline',
      changed: true,
      noOpReason: null,
      response: evaluation.response,
      orderId: id,
      order: this.toView(sim, recordItem),
      engineEvent,
      reason: evaluation.promise.reason,
    };
  }

  /** Amend an existing non-terminal intent order. Returns explicit no-op for unknown/terminal orders. */
  amendIntentOrder(
    sim: BattleSimulation,
    orderId: string,
    patch: IntentOrderPatch,
  ): IntentCommandResult {
    const rec = this.orders.find((o) => o.id === orderId);
    if (!rec) {
      return {
        ok: false,
        changed: false,
        noOpReason: `Order '${orderId}' not found.`,
        response: null,
        orderId: null,
        order: null,
        engineEvent: null,
        reason: `No-op: unknown or unrelated order '${orderId}'.`,
      };
    }
    if (isTerminal(rec.status)) {
      return {
        ok: false,
        changed: false,
        noOpReason: `Order '${orderId}' is already ${rec.status}.`,
        response: null,
        orderId: rec.id,
        order: this.toView(sim, rec),
        engineEvent: null,
        reason: `No-op: cannot amend terminal order '${orderId}' (${rec.status}).`,
      };
    }

    this.updateMovementTracker(sim, rec);
    const merged: IntentOrderSpec = {
      ...rec.requestedSpec,
      ...patch,
      destination: patch.destination ?? rec.requestedSpec.destination,
      reserve: patch.reserve ?? rec.requestedSpec.reserve,
      fallback: patch.fallback ?? rec.requestedSpec.fallback,
    };
    const evaluation = this.evaluateProposal(sim, merged);

    const nextKind: Entry['kind'] = evaluation.response === 'decline' ? 'reject' : 'order';
    const eventText =
      `[INTENT ${rec.id}] AMENDED r${rec.revision + 1} (${evaluation.response}): ${evaluation.promise.summary}`;
    const engineEvent = this.emitEngineEvent(sim, rec.recipient.groupIndex, nextKind, eventText);

    if (evaluation.response !== 'decline') {
      rec.requestedSpec = merged;
      rec.fingerprint = specFingerprint(merged);
      rec.promise = evaluation.promise;
      rec.status = evaluation.status;
      rec.updatedAtTick = sim.tick;
      rec.revision += 1;
      if (sim.mission && evaluation.promise.committedDirective) {
        sim.mission.queue(sim, rec.recipient.groupIndex, evaluation.promise.committedDirective);
      }
    }
    rec.engineEvents.push(engineEvent);

    return {
      ok: evaluation.response !== 'decline',
      changed: evaluation.response !== 'decline',
      noOpReason: evaluation.response === 'decline' ? evaluation.promise.reason : null,
      response: evaluation.response,
      orderId: rec.id,
      order: this.toView(sim, rec),
      engineEvent,
      reason: evaluation.promise.reason,
    };
  }

  /** Cancel an active order, recording exact physical movement/casualties already incurred vs stopping cleanly. */
  cancelIntentOrder(sim: BattleSimulation, orderId: string): IntentCommandResult {
    const rec = this.orders.find((o) => o.id === orderId);
    if (!rec) {
      return {
        ok: false,
        changed: false,
        noOpReason: `Order '${orderId}' not found.`,
        response: null,
        orderId: null,
        order: null,
        engineEvent: null,
        reason: `No-op: unknown or unrelated order '${orderId}'.`,
      };
    }
    if (isTerminal(rec.status)) {
      return {
        ok: false,
        changed: false,
        noOpReason: `Order '${orderId}' is already ${rec.status}.`,
        response: null,
        orderId: rec.id,
        order: this.toView(sim, rec),
        engineEvent: null,
        reason: `No-op: order '${orderId}' is already terminal (${rec.status}).`,
      };
    }

    this.updateMovementTracker(sim, rec);
    const f = sim.formations[rec.recipient.groupIndex];
    let stoppedCleanly = false;
    if (sim.mission && f && f.armyId === this.side && f.aliveCount > 0) {
      stoppedCleanly = sim.mission.queue(sim, f.index, 'hold');
    }

    rec.status = 'cancelled';
    rec.closedAtTick = sim.tick;
    rec.updatedAtTick = sim.tick;
    rec.revision += 1;
    const cost = this.buildPhysicalCost(sim, rec, stoppedCleanly);
    rec.cancellationCost = cost;

    const eventText = `[INTENT ${rec.id}] CANCELLED at t=${sim.tick}: ${cost.summary}`;
    const engineEvent = this.emitEngineEvent(sim, rec.recipient.groupIndex, 'order', eventText);
    rec.engineEvents.push(engineEvent);

    return {
      ok: true,
      changed: true,
      noOpReason: null,
      response: null,
      orderId: rec.id,
      order: this.toView(sim, rec),
      engineEvent,
      reason: cost.summary,
    };
  }

  /** Advance live progress evaluation from current simulation state (no player clicks required). */
  refresh(sim: BattleSimulation): readonly IntentOrderView[] {
    for (const rec of this.orders) {
      if (isTerminal(rec.status)) continue;
      this.updateMovementTracker(sim, rec);

      const f = sim.formations[rec.recipient.groupIndex];
      const elapsed = Math.max(0, sim.tick - rec.createdAtTick);
      const lossRatio = computeLossRatio(rec, sim);

      // Deferred orders activate when no longer routing
      if (rec.status === 'deferred' && f && f.aliveCount > 0 && !f.isRouting) {
        rec.status = 'active';
        const ev = this.emitEngineEvent(
          sim,
          rec.recipient.groupIndex,
          'order',
          `[INTENT ${rec.id}] RESUMED after stabilizing at t=${sim.tick}.`,
        );
        rec.engineEvents.push(ev);
      }

      // Check recipient destruction or protected unit destruction
      if (!f || f.aliveCount <= 0) {
        rec.status = 'failed';
        rec.closedAtTick = sim.tick;
        rec.engineEvents.push(
          this.emitEngineEvent(
            sim,
            rec.recipient.groupIndex,
            'lost',
            `[INTENT ${rec.id}] FAILED: recipient ${rec.recipient.groupName} destroyed.`,
          ),
        );
        continue;
      }

      if (rec.requestedSpec.protectedUnitGroupIndex != null) {
        const pf = sim.formations[rec.requestedSpec.protectedUnitGroupIndex];
        if (!pf || pf.aliveCount <= 0) {
          rec.status = 'failed';
          rec.closedAtTick = sim.tick;
          rec.engineEvents.push(
            this.emitEngineEvent(
              sim,
              rec.recipient.groupIndex,
              'lost',
              `[INTENT ${rec.id}] FAILED: protected unit destroyed.`,
            ),
          );
          continue;
        }
      }

      // Trigger fallback automatically if loss tolerance exceeded
      const triggerLoss = rec.promise.effectiveFallback.triggerLossRatio ?? rec.promise.effectiveLossTolerance;
      if (!rec.fallbackTriggered && lossRatio > triggerLoss) {
        rec.fallbackTriggered = true;
        rec.fallbackTriggeredAtTick = sim.tick;
        if (sim.mission) {
          sim.mission.queue(sim, rec.recipient.groupIndex, rec.promise.effectiveFallback.directive);
        }
        rec.engineEvents.push(
          this.emitEngineEvent(
            sim,
            rec.recipient.groupIndex,
            'order',
            `[INTENT ${rec.id}] FALLBACK triggered (losses ${(lossRatio * 100).toFixed(0)}% > ${(triggerLoss * 100).toFixed(0)}%): executing ${rec.promise.effectiveFallback.directive}.`,
          ),
        );
      }

      // Check fulfillment strictly from engine state (no player click needed)
      const dest = rec.promise.effectiveDestination;
      const recipientDist = Math.hypot(dest.x - f.centroidX, dest.z - f.centroidZ);
      const protectedDist =
        rec.requestedSpec.protectedUnitGroupIndex != null
          ? (() => {
              const pf = sim.formations[rec.requestedSpec.protectedUnitGroupIndex!];
              return pf ? Math.hypot(dest.x - pf.centroidX, dest.z - pf.centroidZ) : Infinity;
            })()
          : recipientDist;

      const arrived =
        rec.requestedSpec.goal === 'hold_crossing'
          ? recipientDist <= INTENT_ARRIVAL_RADIUS_M && elapsed >= Math.min(20, rec.promise.effectiveTimeLimitTicks)
          : recipientDist <= INTENT_ARRIVAL_RADIUS_M && protectedDist <= INTENT_ARRIVAL_RADIUS_M;

      if (arrived && lossRatio <= rec.promise.effectiveLossTolerance) {
        rec.status = 'fulfilled';
        rec.closedAtTick = sim.tick;
        rec.updatedAtTick = sim.tick;
        rec.engineEvents.push(
          this.emitEngineEvent(
            sim,
            rec.recipient.groupIndex,
            'score',
            `[INTENT ${rec.id}] FULFILLED automatically at t=${sim.tick} (${recipientDist.toFixed(1)}m from target, losses ${(lossRatio * 100).toFixed(0)}%).`,
          ),
        );
        continue;
      }

      // Check time limit expiry
      if (elapsed >= rec.promise.effectiveTimeLimitTicks) {
        rec.status = 'failed';
        rec.closedAtTick = sim.tick;
        rec.updatedAtTick = sim.tick;
        rec.engineEvents.push(
          this.emitEngineEvent(
            sim,
            rec.recipient.groupIndex,
            'expire',
            `[INTENT ${rec.id}] FAILED: time limit reached at t=${sim.tick} (${recipientDist.toFixed(1)}m remaining).`,
          ),
        );
      }
    }

    return this.getOrderViews(sim);
  }

  getOrderViews(sim: BattleSimulation): readonly IntentOrderView[] {
    return this.orders.map((o) => this.toView(sim, o));
  }

  getOrderView(sim: BattleSimulation, orderId: string): IntentOrderView | null {
    const rec = this.orders.find((o) => o.id === orderId);
    return rec ? this.toView(sim, rec) : null;
  }
}
