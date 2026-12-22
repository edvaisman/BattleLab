import { taskNames, type BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';

const METHOD_LABELS: Record<string, string> = {
  anchor: 'Hold near edge',
  push: 'Press ahead',
  brace: 'Shield line',
  paired: 'Alternating pairs',
  screen: 'Screen',
  sweep: 'Sweep',
  cover: 'Cover',
  rest: 'Rebuild',
};

const DUTY_INTENT_LABELS: Record<string, string> = {
  continue: 'Ordered to keep current task',
  deploy: 'Ordered to deploy reserves',
  press: 'Ordered to advance',
  protect: 'Ordered to protect objective',
  reinforce: 'Ordered to reinforce',
  regroup: 'Ordered to regroup',
  search: 'Ordered to search',
};

const PHASE_LABELS: Record<string, string> = {
  withdrawn: 'Withdrawn',
  gate: 'Approaching gate',
  waiting: 'Waiting for space',
  crossing: 'Crossing',
  blocked: 'Blocked',
  fallback: 'Falling back',
  advance: 'Phase: advance',
  wide: 'Phase: wide advance',
  contact: 'In contact',
  regroup: 'Regrouping',
  hold: 'Holding position',
  guard: 'Guarding',
  skirmish: 'Skirmishing',
};

const REVIEW_LABELS: Record<string, string> = {
  waiting: 'Waiting',
  'in-position': 'At local destination',
  moving: 'Tracking movement',
  engaged: 'In action',
  recovering: 'Regaining readiness',
  blocked: 'Passage blocked',
};

export interface ObservedMotion {
  fromTick: number;
  toTick: number;
  lateralMeters: number;
  forwardMeters: number;
  totalMeters: number;
  targetChanged: boolean;
  label: string;
}

export interface ArcherOrderFacts {
  formationId: string;
  side: ArmyId;
  locked: boolean;
  lockLabel: string | null;
  commanderLabel: string;
  orderedTick: number | null;
  orderedSummary: string;
  orderedDetail: string;
  arrowsLeft: number;
  arrowsLabel: string;
  inside: number;
  alive: number;
  insideLabel: string;
  phaseLabel: string;
  reviewLabel: string | null;
  orderDestination: { x: number; z: number } | null;
  legDestination: { x: number; z: number } | null;
  observedMotion: ObservedMotion | null;
}

interface OrderAnchor {
  key: string;
  orderTick: number;
  fromTick: number;
  x: number;
  z: number;
  forwardSign: number;
  lastTick: number;
  lastX: number;
  lastZ: number;
  lastLegX: number | null;
  lastLegZ: number | null;
  targetChanged: boolean;
}

const MAX_TRACKED_GROUPS = 128;

/**
 * Pure read-only UI tracker for observed foot-archer centroid displacement under
 * the current accepted order. Never mutates simulation state, never guesses
 * hidden clamp causes, and clears immediately on rewind, scenario switch, or
 * order-tick change so single-frame views only show supported facts.
 */
export class ArcherOrderTracker {
  private anchors = new Map<string, OrderAnchor>();
  private lastWorldKey = '';
  private lastSeenTick = -1;

  clear(): void {
    this.anchors.clear();
    this.lastWorldKey = '';
    this.lastSeenTick = -1;
  }

  observe(sim: BattleSimulation, index: number): ObservedMotion | null {
    const f = sim.formations[index];
    const m = sim.mission;
    if (!f || !m) return null;
    const g = m.current.groups[index];
    const v = g?.field;
    if (!v || !isFootArcherGroup(sim, index)) return null;

    const worldKey = `${sim.scenario.seed}:${sim.scenario.name}:${m.spec.commandRules ?? ''}:${m.spec.kind}:${sim.formations.length}`;
    if (worldKey !== this.lastWorldKey || sim.tick < this.lastSeenTick) {
      this.anchors.clear();
      this.lastWorldKey = worldKey;
    }
    this.lastSeenTick = sim.tick;

    if (g.lock || !f.aliveCount || f.isRouting || !g.released) {
      this.anchors.delete(f.id);
      return null;
    }

    const order = v.order;
    const key = `${worldKey}:${f.id}:${order.tick}`;
    const legX = v.leg ? Math.round(v.leg.x * 100) / 100 : null;
    const legZ = v.leg ? Math.round(v.leg.z * 100) / 100 : null;

    let anchor = this.anchors.get(f.id);
    if (!anchor || anchor.key !== key || sim.tick < anchor.lastTick) {
      const dzOrder = order.z - f.centroidZ;
      const forwardSign = dzOrder < -0.5 ? -1 : dzOrder > 0.5 ? 1 : f.armyId === 0 ? -1 : 1;
      if (this.anchors.size >= MAX_TRACKED_GROUPS) this.anchors.clear();
      anchor = {
        key,
        orderTick: order.tick,
        fromTick: sim.tick,
        x: f.centroidX,
        z: f.centroidZ,
        forwardSign,
        lastTick: sim.tick,
        lastX: f.centroidX,
        lastZ: f.centroidZ,
        lastLegX: legX,
        lastLegZ: legZ,
        targetChanged: false,
      };
      this.anchors.set(f.id, anchor);
      return null;
    }

    if (sim.tick > anchor.lastTick) {
      if (
        (legX !== null && anchor.lastLegX !== null && Math.abs(legX - anchor.lastLegX) >= 0.05) ||
        (legZ !== null && anchor.lastLegZ !== null && Math.abs(legZ - anchor.lastLegZ) >= 0.05)
      ) {
        anchor.targetChanged = true;
      }
      anchor.lastTick = sim.tick;
      anchor.lastX = f.centroidX;
      anchor.lastZ = f.centroidZ;
      anchor.lastLegX = legX;
      anchor.lastLegZ = legZ;
    }

    if (anchor.lastTick <= anchor.fromTick) return null;

    const dx = anchor.lastX - anchor.x;
    const dz = anchor.lastZ - anchor.z;
    const lateralMeters = Math.abs(dx);
    const forwardMeters = dz * anchor.forwardSign;
    const totalMeters = Math.hypot(dx, dz);

    let label: string;
    if (totalMeters < 0.1) {
      label = anchor.targetChanged
        ? `Ticks ${anchor.fromTick}–${anchor.lastTick}: target shifted, center unchanged`
        : `Ticks ${anchor.fromTick}–${anchor.lastTick}: center unchanged`;
    } else {
      const fwdText =
        Math.abs(forwardMeters) < 0.05
          ? '0.0 m forward'
          : `${forwardMeters >= 0 ? '' : '−'}${Math.abs(forwardMeters).toFixed(1)} m forward`;
      label = `Ticks ${anchor.fromTick}–${anchor.lastTick}: ${lateralMeters.toFixed(1)} m sideways, ${fwdText}`;
    }

    return {
      fromTick: anchor.fromTick,
      toTick: anchor.lastTick,
      lateralMeters,
      forwardMeters,
      totalMeters,
      targetChanged: anchor.targetChanged,
      label,
    };
  }
}

/** True only for foot archer formations (excludes mounted outriders, melee, and legacy rules). */
export function isFootArcherGroup(sim: BattleSimulation, index: number): boolean {
  const g = sim.mission?.current.groups[index];
  return Boolean(g?.field && g.profile.role === 'relay' && g.field.gear.volley === 'bow');
}

function phaseLabelFor(sim: BattleSimulation, index: number): string {
  const f = sim.formations[index];
  const g = sim.mission!.current.groups[index];
  if (!f.aliveCount) return f.movement.withdrawn ? 'Withdrawn' : 'Out of play';
  if (f.isRouting) return 'Routing';
  if (!g.released) return 'In reserve';
  if (g.stuck || f.movement.phase === 'blocked') return 'Blocked';
  return PHASE_LABELS[f.movement.phase] ?? `Phase: ${f.movement.phase}`;
}

/**
 * Derive truthful, read-only order vs execution facts for an eligible foot
 * archer formation. Enforces the caller's side observation limit (`sideLimit`)
 * and never invents unrecorded causes or movement history.
 */
export function readArcherOrderFacts(
  sim: BattleSimulation,
  index: number,
  sideLimit: ArmyId | null,
  sectorLabel: (sim: BattleSimulation, side: ArmyId, slot: number) => string,
  tracker?: ArcherOrderTracker,
): ArcherOrderFacts | null {
  const f = sim.formations[index];
  const s = sim.mission?.current;
  if (!s || !f || (sideLimit !== null && sideLimit !== f.armyId)) return null;
  if (!isFootArcherGroup(sim, index)) return null;

  const g = s.groups[index];
  const v = g.field!;
  const chain = s.generalDecision?.sides[f.armyId].chain;
  if (!chain) return null;

  const o = v.order;
  const issuer = o.issuer;
  const arrowsLeft = g.tokens;
  const arrowsLabel = arrowsLeft === 0 ? 'No arrows left' : `${arrowsLeft} arrows left`;
  const inside = v.inside;
  const alive = f.aliveCount;
  const insideLabel = `${inside}/${alive} inside`;
  const phaseLabel = phaseLabelFor(sim, index);
  const reviewLabel =
    v.movementReview && alive ? (REVIEW_LABELS[v.movementReview.status] ?? v.movementReview.status) : null;
  const observedMotion = tracker ? tracker.observe(sim, index) : null;

  if (g.lock) {
    return {
      formationId: f.id,
      side: f.armyId,
      locked: true,
      lockLabel: `Player control · ${g.lock}`,
      commanderLabel: 'Suspended',
      orderedTick: null,
      orderedSummary: 'Commander orders suspended',
      orderedDetail: `Player · ${g.lock}`,
      arrowsLeft,
      arrowsLabel,
      inside,
      alive,
      insideLabel,
      phaseLabel,
      reviewLabel,
      orderDestination: null,
      legDestination: v.leg ? { x: v.leg.x, z: v.leg.z } : null,
      observedMotion: null,
    };
  }

  const commanderLabel = issuer ? `${sectorLabel(sim, f.armyId, issuer.slot)} commander` : 'None';
  const action = o.method ? (METHOD_LABELS[o.method] ?? o.method) : taskNames[o.task];
  const orderedSummary = issuer
    ? (DUTY_INTENT_LABELS[issuer.duty] ?? `Ordered: ${issuer.duty}`)
    : !g.released
      ? 'In reserve'
      : 'No active commander order';
  const completed = v.pressEntryTick !== undefined && v.pressEntryTick === o.tick;
  const orderedDetail = issuer
    ? `${action} · tick ${o.tick}${completed ? ' · Push completed' : ''}`
    : !f.aliveCount ? 'Out of play' : '';

  return {
    formationId: f.id,
    side: f.armyId,
    locked: false,
    lockLabel: null,
    commanderLabel,
    orderedTick: issuer ? o.tick : null,
    orderedSummary,
    orderedDetail,
    arrowsLeft,
    arrowsLabel,
    inside,
    alive,
    insideLabel,
    phaseLabel,
    reviewLabel,
    orderDestination: issuer ? { x: o.x, z: o.z } : null,
    legDestination: v.leg ? { x: v.leg.x, z: v.leg.z } : null,
    observedMotion,
  };
}

/** Compact one-line summary for the command map (`#live-map-orders`). */
export function formatArcherMapOrder(facts: ArcherOrderFacts, extraStatus = ''): string {
  const insideText = `Inside: ${facts.inside}/${facts.alive}`;
  if (facts.locked) {
    return [facts.lockLabel, `Arrows: ${facts.arrowsLeft}`, insideText, facts.phaseLabel]
      .filter(Boolean)
      .join(' · ');
  }
  const head =
    facts.orderedTick !== null
      ? `${facts.orderedSummary} (${facts.commanderLabel.replace(/ commander$/, '')} · ${facts.orderedDetail})`
      : facts.orderedSummary;
  return [
    head,
    `Arrows: ${facts.arrowsLeft}`,
    insideText,
    facts.phaseLabel,
    facts.observedMotion?.label ?? '',
    extraStatus,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Detailed inspector line for `#m-issuer` keeping intention separate from observed state. */
export function formatArcherInspectorCommand(facts: ArcherOrderFacts, extraStatus = ''): string {
  const insideText = `Inside: ${facts.inside}/${facts.alive}`;
  if (facts.locked) {
    return [
      `${facts.lockLabel} · Commander orders suspended`,
      facts.arrowsLabel,
      insideText,
      facts.phaseLabel,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  const orderPart =
    facts.orderedTick !== null
      ? `${facts.commanderLabel}: ${facts.orderedSummary} (${facts.orderedDetail})`
      : facts.orderedSummary;
  return [
    orderPart,
    facts.arrowsLabel,
    insideText,
    facts.phaseLabel,
    facts.observedMotion?.label ?? '',
    extraStatus,
  ]
    .filter(Boolean)
    .join(' · ');
}
