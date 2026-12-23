/** V4 Build III · Team 8 — "Why" explanation, timeline jump checkpoint,
 * ordinary legal player override, and counterfactual branch comparison.
 *
 * Security & fairness invariants:
 * - Zero hidden-enemy leakage in explanations or fog checkpoints.
 * - Player override executes strictly through the ordinary legal `sim.mission.queue()` API.
 * - NO private council injection or direct mutation of `generalDecision`.
 */
import type { ArmyId, Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import type { SimSnapshot } from '../../types.js';
import { digestState } from '../../digest.js';
import {
  buildContactMeta,
  buildGuidedMissionSnapshot,
  type GuidedMissionSnapshot,
} from './guidedMission.js';

export interface WhyLastAcceptedOrder {
  readonly source: 'general-review' | 'mission-order' | 'field-order' | 'none';
  readonly tick: number | null;
  readonly orderOrTask: string;
  readonly reason: string;
}

export interface WhyChangedCircumstance {
  readonly kind: 'contact-engaged' | 'contact-aging' | 'contact-lost' | 'unit-stalled' | 'unit-crowded' | 'unit-routing' | 'steady';
  readonly summary: string;
  readonly observedTick: number | null;
}

export interface WhySubordinateResponse {
  readonly groupIndex: number;
  readonly groupId: string;
  readonly currentTask: string | null;
  readonly issuerSlot: number | null;
  readonly lockedByPlayer: boolean;
  readonly heldBackInReserve: boolean;
  readonly stalled: boolean;
  readonly crowded: boolean;
  readonly routing: boolean;
  readonly summary: string;
}

export interface WhyCheckpoint {
  readonly id: string;
  readonly tick: number;
  readonly side: ArmyId;
  readonly groupIndex: number;
  readonly fogSnapshot: GuidedMissionSnapshot;
  readonly simSnapshot: SimSnapshot;
  readonly snapshotDigest: string;
}

export interface WhyExplanation {
  readonly side: ArmyId;
  readonly groupIndex: number;
  readonly groupId: string;
  readonly inspectedTick: number;
  readonly lastAcceptedOrder: WhyLastAcceptedOrder;
  readonly changedCircumstance: WhyChangedCircumstance;
  readonly subordinateResponse: WhySubordinateResponse;
  readonly checkpoint: WhyCheckpoint;
}

export interface LegalOverrideResult {
  readonly accepted: boolean;
  readonly legalOrderOnly: true;
  readonly privateCouncilInjected: false;
  readonly side: ArmyId;
  readonly groupIndex: number;
  readonly groupId: string;
  readonly order: Directive;
  readonly checkpointTick: number;
  readonly reason: string;
}

export interface BranchMetrics {
  readonly tick: number;
  readonly friendlyAlive: number;
  readonly friendlyCasualties: number;
  readonly friendlyRoutingCount: number;
  readonly zoneClaims: number;
  readonly lockedGroups: number;
  readonly contactPresent: boolean;
  readonly contactAgeTicks: number | null;
  readonly digest: string;
}

export interface BranchComparison {
  readonly side: ArmyId;
  readonly checkpointTick: number;
  readonly ticksAfterCheckpoint: number;
  readonly overrideOrder: Directive;
  readonly overrideAccepted: boolean;
  readonly legalOrderOnly: true;
  readonly baseline: BranchMetrics;
  readonly override: BranchMetrics;
  readonly delta: {
    readonly friendlyAlive: number;
    readonly friendlyCasualties: number;
    readonly zoneClaims: number;
    readonly routingGroups: number;
  };
  readonly stateDiverged: boolean;
}

let nextCheckpointSeq = 1;

/** Inspects "Why" for a friendly formation using strictly army-only delivered evidence
 * and captures a deterministic timeline jump checkpoint. */
export function buildWhyExplanation(
  sim: BattleSimulation,
  side: ArmyId,
  groupIndex: number,
  checkpointId?: string,
): WhyExplanation | null {
  const f = sim.formations[groupIndex];
  if (!f || f.armyId !== side) return null;

  const m = sim.mission?.current;
  const g = m?.groups[groupIndex];
  const decision = m?.generalDecision?.sides[side];
  const contacts = buildContactMeta(sim, side);
  const contact = contacts[0] ?? null;

  // 1. Last accepted order (friendly side only).
  let lastAcceptedOrder: WhyLastAcceptedOrder = {
    source: 'none',
    tick: null,
    orderOrTask: 'none',
    reason: 'No accepted order recorded yet.',
  };

  const recentRecipient = decision?.recipients.find(
    (r) => r.groupIndex === groupIndex && r.accepted,
  );
  const missionOrders = sim.mission?.spec.orders ?? [];
  const lastMissionOrder = [...missionOrders]
    .reverse()
    .find((o) => o.group === f.id && o.tick <= sim.tick);

  if (lastMissionOrder && (!decision || lastMissionOrder.tick >= (decision.lastReviewTick ?? 0))) {
    lastAcceptedOrder = {
      source: 'mission-order',
      tick: lastMissionOrder.tick,
      orderOrTask: lastMissionOrder.order,
      reason: 'Queued via ordinary legal player order.',
    };
  } else if (recentRecipient) {
    lastAcceptedOrder = {
      source: 'general-review',
      tick: decision?.lastReviewTick ?? null,
      orderOrTask: recentRecipient.task,
      reason: recentRecipient.reason || 'Accepted at army review.',
    };
  } else if (g?.field?.order) {
    lastAcceptedOrder = {
      source: 'field-order',
      tick: g.field.order.tick,
      orderOrTask: g.field.order.task,
      reason: g.lock ? 'Held by player order lock.' : 'Active field assignment.',
    };
  }

  // 2. Changed circumstance (strictly derived from delivered intel & own-unit status).
  let changedCircumstance: WhyChangedCircumstance;
  if (f.isRouting) {
    changedCircumstance = {
      kind: 'unit-routing',
      summary: `${f.name} is routing under local pressure.`,
      observedTick: sim.tick,
    };
  } else if (g?.stuck) {
    changedCircumstance = {
      kind: 'unit-stalled',
      summary: `${f.name} is stalled and unable to advance smoothly.`,
      observedTick: sim.tick,
    };
  } else if (g?.crowded) {
    changedCircumstance = {
      kind: 'unit-crowded',
      summary: `${f.name} is crowded in local traffic.`,
      observedTick: sim.tick,
    };
  } else if (contact && contact.frontEngaged) {
    changedCircumstance = {
      kind: 'contact-engaged',
      summary: `${contact.sourceName} reported fighting ${(contact.ageTicks / 20).toFixed(2)}s ago (±${contact.uncertaintyRadiusM}m).`,
      observedTick: contact.observedTick,
    };
  } else if (contact && contact.isStale) {
    changedCircumstance = {
      kind: 'contact-aging',
      summary: `Last contact from ${contact.sourceName} is ${contact.staleness} (${(contact.ageTicks / 20).toFixed(2)}s old).`,
      observedTick: contact.observedTick,
    };
  } else if (!contact && decision?.reviewCount) {
    changedCircumstance = {
      kind: 'contact-lost',
      summary: 'No current delivered sighting at headquarters.',
      observedTick: null,
    };
  } else {
    changedCircumstance = {
      kind: 'steady',
      summary: 'No new adverse condition detected in delivered reports.',
      observedTick: sim.tick,
    };
  }

  // 3. Subordinate response.
  const currentTask = g?.field?.order.task ?? null;
  const issuerSlot = g?.field?.order.issuer?.slot ?? null;
  const lockedByPlayer = !!g?.lock;
  const heldBackInReserve = g ? !g.released : false;
  const responseParts: string[] = [];
  if (f.isRouting) responseParts.push('routing');
  else if (lockedByPlayer) responseParts.push('executing player lock');
  else if (heldBackInReserve) responseParts.push('waiting in reserve');
  else if (currentTask) responseParts.push(`executing ${currentTask}`);
  else responseParts.push('standing by');
  if (g?.stuck) responseParts.push('stalled');
  if (g?.crowded) responseParts.push('crowded');

  const subordinateResponse: WhySubordinateResponse = {
    groupIndex: f.index,
    groupId: f.id,
    currentTask,
    issuerSlot,
    lockedByPlayer,
    heldBackInReserve,
    stalled: !!g?.stuck,
    crowded: !!g?.crowded,
    routing: f.isRouting,
    summary: `${f.name}: ${responseParts.join(', ')}.`,
  };

  // 4. Deterministic timeline jump checkpoint (fog-safe snapshot + bit-exact simSnapshot).
  const simSnapshot = sim.captureSnapshot();
  const fogSnapshot = buildGuidedMissionSnapshot(sim, {
    side,
    observerOptIn: false,
    focusedGroupIndex: groupIndex,
  });
  const checkpoint: WhyCheckpoint = {
    id: checkpointId ?? `why-cp-${side}-${groupIndex}-${sim.tick}-${nextCheckpointSeq++}`,
    tick: sim.tick,
    side,
    groupIndex,
    fogSnapshot,
    simSnapshot,
    snapshotDigest: digestState(simSnapshot),
  };

  return {
    side,
    groupIndex: f.index,
    groupId: f.id,
    inspectedTick: sim.tick,
    lastAcceptedOrder,
    changedCircumstance,
    subordinateResponse,
    checkpoint,
  };
}

/** Restores the simulation to the exact state captured when the player tapped "Why". */
export function restoreWhyCheckpoint(sim: BattleSimulation, checkpoint: WhyCheckpoint): void {
  sim.restoreSnapshot(checkpoint.simSnapshot);
}

/** Issues an ordinary legal player override at the checkpoint via `sim.mission.queue()`.
 * Never injects private council state or mutates `generalDecision`. */
export function applyLegalPlayerOverride(
  sim: BattleSimulation,
  checkpoint: WhyCheckpoint,
  side: ArmyId,
  groupIndex: number,
  order: Directive,
): LegalOverrideResult {
  if (checkpoint.side !== side) {
    return {
      accepted: false,
      legalOrderOnly: true,
      privateCouncilInjected: false,
      side,
      groupIndex,
      groupId: sim.formations[groupIndex]?.id ?? 'unknown',
      order,
      checkpointTick: checkpoint.tick,
      reason: 'Checkpoint side mismatch.',
    };
  }

  sim.restoreSnapshot(checkpoint.simSnapshot);
  const f = sim.formations[groupIndex];
  if (!f || f.armyId !== side) {
    return {
      accepted: false,
      legalOrderOnly: true,
      privateCouncilInjected: false,
      side,
      groupIndex,
      groupId: f?.id ?? 'unknown',
      order,
      checkpointTick: checkpoint.tick,
      reason: 'Target formation does not belong to the player side.',
    };
  }
  if (!sim.mission) {
    return {
      accepted: false,
      legalOrderOnly: true,
      privateCouncilInjected: false,
      side,
      groupIndex,
      groupId: f.id,
      order,
      checkpointTick: checkpoint.tick,
      reason: 'Simulation has no active mission controller.',
    };
  }

  const ok = sim.mission.queue(sim, groupIndex, order);
  return {
    accepted: ok,
    legalOrderOnly: true,
    privateCouncilInjected: false,
    side,
    groupIndex: f.index,
    groupId: f.id,
    order,
    checkpointTick: checkpoint.tick,
    reason: ok ? 'Queued through ordinary legal player order API.' : 'Rejected by mission legality rules.',
  };
}

export function measureBranchMetrics(sim: BattleSimulation, side: ArmyId): BranchMetrics {
  const m = sim.mission?.current;
  let friendlyAlive = 0;
  let friendlyInitial = 0;
  let friendlyRoutingCount = 0;
  let lockedGroups = 0;

  for (const f of sim.formations) {
    if (f.armyId !== side) continue;
    friendlyAlive += f.aliveCount;
    friendlyInitial += f.initialCount;
    if (f.isRouting) friendlyRoutingCount++;
    if (m?.groups[f.index]?.lock) lockedGroups++;
  }

  const contacts = buildContactMeta(sim, side);
  const digest = digestState(sim.captureSnapshot());

  return {
    tick: sim.tick,
    friendlyAlive,
    friendlyCasualties: Math.max(0, friendlyInitial - friendlyAlive),
    friendlyRoutingCount,
    zoneClaims: m?.score.claims[side] ?? 0,
    lockedGroups,
    contactPresent: contacts.length > 0,
    contactAgeTicks: contacts[0]?.ageTicks ?? null,
    digest,
  };
}

/** Compares baseline vs. legal-override continuations from the same Why checkpoint. */
export function compareOverrideBranches(
  baselineSim: BattleSimulation,
  overrideSim: BattleSimulation,
  checkpoint: WhyCheckpoint,
  overrideOrder: Directive,
  overrideAccepted: boolean,
): BranchComparison {
  const baseline = measureBranchMetrics(baselineSim, checkpoint.side);
  const override = measureBranchMetrics(overrideSim, checkpoint.side);
  return {
    side: checkpoint.side,
    checkpointTick: checkpoint.tick,
    ticksAfterCheckpoint: Math.max(0, override.tick - checkpoint.tick),
    overrideOrder,
    overrideAccepted,
    legalOrderOnly: true,
    baseline,
    override,
    delta: {
      friendlyAlive: override.friendlyAlive - baseline.friendlyAlive,
      friendlyCasualties: override.friendlyCasualties - baseline.friendlyCasualties,
      zoneClaims: override.zoneClaims - baseline.zoneClaims,
      routingGroups: override.friendlyRoutingCount - baseline.friendlyRoutingCount,
    },
    stateDiverged: baseline.digest !== override.digest,
  };
}
