import { policyFor } from './chain/controller.js';
import { complete, prepare, scripted } from './chain/review.js';
import { chainMode } from './chain/types.js';
import { choosePlan } from './neural/controller.js';
import { UNIT_CATALOG, isNeonTeam, type ArmyId, type GeneralMode, type Mission } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import { assign, line, ready } from './assignment.js';
import { objectivePlans } from './objectivePlans.js';
import { contestPlans } from './contestPlans.js';
import { revise, routeReserve } from './response.js';
import { note, type Situation, type Task } from './fieldState.js';
import { fairGeneralView, generalView, type GeneralView } from './generalView.js';
import { distance2 } from './numeric.js';
import { plazaX, wardNames } from './objective.js';
import { townMove } from './occupation.js';
import { encounterOrders } from './encounter.js';
import { record, type MissionState } from './state.js';

export const GENERAL_REVIEW_INTERVAL = 100; // 5.0 s
export const GENERAL_INITIAL_REVIEW = 20; // 1.0 s

export interface PlannedAssignment {
  issuer?: import('./chain/types.js').Issuer;
  handoff?: boolean;
  method?: import('./chain/types.js').Method;
  groupIndex: number;
  groupId: string;
  task: Task;
  post: number;
  x: number;
  z: number;
  partner: number;
  releaseReserve: boolean;
  reason: string;
}

export interface CandidatePlan {
  id:
    | 'keep'
    | 'command'
    | 'focus-majority'
    | 'counter-shift'
    | 'reserve-surge'
    | 'search'
    | 'respond'
    | 'ward'
    | 'align'
    | 'concentrate'
    | 'reinforce';
  goal: string;
  score: number;
  expectedClaims: number;
  assignments: PlannedAssignment[];
  response?: Situation;
  workUnits: number;
}

export interface GeneralRecipientRecord {
  groupIndex: number;
  groupId: string;
  name: string;
  task: Task;
  post: number;
  accepted: boolean;
  reason: string;
}

export interface SideGeneralMemory {
  chain?: import('./chain/types.js').CommandState;
  mode: GeneralMode;
  neuralMemory?: number[];
  neuralFingerprint?: string;
  neuralFallback?: boolean;
  neuralProposal?: { count: number; goal: string };
  vision: 'full-board' | 'fair-reports' | 'legacy';
  planId: string;
  goal: string;
  reason: string;
  runnerUp: string;
  chosenScore: number;
  runnerUpScore: number;
  expectedClaims: number;
  lastReviewTick: number;
  lastChangeTick: number;
  reviewCount: number;
  replanCount: number;
  stayedCount: number;
  lastWorkUnits: number;
  changedSummary: string;
  recipients: GeneralRecipientRecord[];
}

export interface GeneralDecisionState {
  sides: [SideGeneralMemory, SideGeneralMemory];
  /** Control flag for paired tests; defaults to true. */
  dispatchEnabled: boolean;
}

export function generalModeFor(m: Mission | undefined, side: ArmyId): GeneralMode {
  return m?.generals?.[side] ?? 'legacy';
}

export function isArmyGeneralActive(m: Mission | undefined, side: ArmyId): boolean {
  const mode = generalModeFor(m, side);
  return chainMode(mode) || mode === 'fair' || mode === 'full-board' || mode === 'neural-v1';
}

export function createSideGeneralMemory(mode: GeneralMode): SideGeneralMemory {
  return {
    mode,
    vision: mode === 'full-board' ? 'full-board' : mode === 'legacy' ? 'legacy' : 'fair-reports',
    planId: 'none',
    goal: mode === 'legacy' ? 'Current commander' : 'Awaiting initial review',
    reason: 'No review yet',
    runnerUp: 'none',
    chosenScore: 0,
    runnerUpScore: 0,
    expectedClaims: 0,
    lastReviewTick: -1,
    lastChangeTick: -1,
    reviewCount: 0,
    replanCount: 0,
    stayedCount: 0,
    lastWorkUnits: 0,
    changedSummary: 'Initial setup',
    recipients: [],
  };
}

export function createGeneralDecisionState(m?: Mission): GeneralDecisionState {
  return {
    sides: [createSideGeneralMemory(generalModeFor(m, 0)), createSideGeneralMemory(generalModeFor(m, 1))],
    dispatchEnabled: true,
  };
}

type OwnGroupView = Extract<GeneralView['groups'][number], { relation: 'own' }>;

function zoneTargetPoint(
  view: GeneralView,
  post: number,
  slotOffset: number,
  role: Task,
  side: ArmyId,
): { x: number; z: number } {
  const zone = view.zones[post] ?? view.zones[0];
  const dir = side === 0 ? 1 : -1;
  const px = plazaX[post] ?? zone.x;
  const spread = ((slotOffset % 3) - 1) * 7;
  const zOff = role === 'support' ? dir * 10 : role === 'wing' ? dir * 5 : 0;
  return { x: px + spread, z: zone.z + zOff };
}

function estimateZoneEnemyStrength(view: GeneralView, zoneIndex: number): number {
  const z = view.zones[zoneIndex];
  if (!z) return 0;
  let strength = z.other;
  for (const g of view.groups) {
    if (g.relation !== 'other' || g.retreating || g.people <= 0) continue;
    const d = distance2(g.x - z.x, g.z - z.z);
    if (d <= z.radius + 12) continue; // already counted in z.other if inside
    // Attribute each enemy group only to its single nearest zone (never clone it across all zones)
    let nearestIdx = zoneIndex;
    let nearestDist = d;
    for (let zi = 0; zi < view.zones.length; zi++) {
      const cand = distance2(g.x - view.zones[zi].x, g.z - view.zones[zi].z);
      if (cand < nearestDist) {
        nearestDist = cand;
        nearestIdx = zi;
      }
    }
    if (nearestIdx === zoneIndex && d < z.radius + 220) {
      strength += g.people * Math.max(0.25, 1 - (d - z.radius) / 260);
    }
  }
  return strength;
}

function scorePlan(
  w: BattleSimulation,
  view: GeneralView,
  ownGroups: OwnGroupView[],
  assignments: PlannedAssignment[],
  traits: { aggression: number; discipline: number; creativity: number },
  isKeep: boolean,
  isInitialReview: boolean,
): { score: number; expectedClaims: number; workUnits: number } {
  const zoneCount = view.zones.length;
  const projOwn = new Float64Array(zoneCount);
  const projEnemy = new Float64Array(zoneCount);
  let workUnits = 0;

  for (let zi = 0; zi < zoneCount; zi++) {
    projEnemy[zi] = estimateZoneEnemyStrength(view, zi);
    workUnits++;
  }

  let switchPenalty = 0;
  let travelPenalty = 0;
  let activeCount = 0;
  let roleDiversityBonus = 0;
  const tasksUsed = new Set<Task>();
  const remainingSec = Math.max(1, view.remaining / 20);

  for (const a of assignments) {
    workUnits++;
    const og = ownGroups.find((g) => g.id === a.groupId);
    if (!og || og.people <= 0 || og.retreating) continue;
    const f = w.formations[a.groupIndex];
    const speed = Math.max(1.5, UNIT_CATALOG[f.unitType].speed * 0.82);
    const dist = distance2(og.x - a.x, og.z - a.z);
    const etaSec = dist / speed;
    const arrivalFactor = etaSec >= remainingSec ? 0.05 : Math.max(0.2, 1 - etaSec / (remainingSec + 18));

    // Congestion penalty if group is currently stalled
    const congestionFactor = og.stalled ? 0.72 : Math.max(0.75, 1 - og.traffic * 0.05);
    const effective = og.people * arrivalFactor * congestionFactor * (a.task === 'support' ? 0.85 : 1.0);

    if (a.post >= 0 && a.post < zoneCount && a.task !== 'reserve') {
      projOwn[a.post] += effective;
    }
    tasksUsed.add(a.task);

    if (!isKeep && !isInitialReview) {
      const changedPost = a.post !== og.post;
      const changedTask = a.task !== og.assignment;
      const goalShift = distance2(a.x - og.goal.x, a.z - og.goal.z);
      if (changedPost || changedTask || goalShift > 14) {
        const recency = view.tick - og.lastAssigned < 160 ? 18 : 6;
        const abandonInside = og.inside > 0 && changedPost ? 28 : 0;
        const disciplineMul = 0.75 + (traits.discipline / 100) * 0.55;
        switchPenalty += (recency + abandonInside + (changedPost ? 10 : 3)) * disciplineMul;
      }
    }
    if (a.task !== 'reserve') activeCount++;
    travelPenalty += etaSec * (a.task === 'reserve' ? 0.05 : 0.55);
  }
  travelPenalty = travelPenalty / Math.max(1, activeCount);

  let zoneScore = 0;
  let expectedClaims = 0;
  for (let zi = 0; zi < zoneCount; zi++) {
    const ownS = projOwn[zi];
    const enemyS = projEnemy[zi];
    const z = view.zones[zi];
    if (ownS > enemyS * 1.1 && ownS >= 5) {
      expectedClaims++;
      zoneScore += 95 + Math.min(45, Math.max(0, ownS - enemyS) * 0.28);
      // Bonus for flipping an enemy-held zone or securing an uncontested one
      if (z.leader === 'other') zoneScore += 22 + traits.aggression * 0.2;
      else if (z.leader === 'neither') zoneScore += 14;
      else zoneScore += 10; // holding own claimed zone
    } else if (ownS > enemyS * 0.7 && ownS >= 5) {
      // Contested zone denies enemy claim
      zoneScore += z.leader === 'other' ? 42 : 28;
    } else if (ownS > 0) {
      zoneScore += Math.min(20, ownS * 0.5);
    }
  }

  if (expectedClaims >= 3) zoneScore += 110;
  else if (expectedClaims === 2) zoneScore += 35;

  if (tasksUsed.size >= 2) roleDiversityBonus = 14 + traits.creativity * 0.1;

  const total = zoneScore + roleDiversityBonus - travelPenalty - switchPenalty;
  return { score: Number(total.toFixed(2)), expectedClaims, workUnits };
}

/** A last-side match has no zones. A town is scored by established groups,
 * not the headcount near one flag. Use the same legal jobs and public
 * thresholds as the corresponding local coordinators. */
function fieldPlans(w: BattleSimulation, s: MissionState, view: GeneralView, side: ArmyId): CandidatePlan[] {
  const town = view.kind === 'occupation';
  const keep: CandidatePlan = {
    id: 'keep',
    goal: town ? 'Maintain established neighborhoods' : 'Stay on the current search routes',
    score: 0,
    assignments: [],
    expectedClaims: view.own.claims,
    workUnits: view.groups.length,
  };
  if (town) {
    const move = townMove(w, s, side, view);
    if (!move) return [keep];
    const { f, post, partner, reason } = move;
    const zone = view.zones[post];
    const goal = reason + ' · ' + wardNames[post];
    return [
      keep,
      {
        id: 'ward',
        goal,
        score: Math.round(move.score),
        expectedClaims: view.own.claims,
        workUnits: view.groups.length * view.zones.length,
        assignments: [
          {
            groupIndex: f.index,
            groupId: f.id,
            task: partner >= 0 ? 'relieve' : 'secure',
            post,
            x: zone.x,
            z: zone.z + (partner >= 0 ? (side ? -1 : 1) * zone.radius * 0.48 : 0),
            partner,
            releaseReserve: !s.groups[f.index].released,
            reason: goal,
          },
        ],
      },
    ];
  }
  const jobs = encounterOrders(w, s, side, view);
  if (!jobs.length) return [keep];
  const known = view.groups.filter((g) => g.relation === 'other' && !g.retreating && g.people);
  const gain = jobs.reduce((sum, job) => {
    const g = s.groups[job.groupIndex];
    const d = distance2(job.x - g.goalX, job.z - g.goalZ);
    return sum + (job.releaseReserve || g.stuck ? 50 : Math.min(50, d * 0.8));
  }, 0);
  return [
    keep,
    {
      id: known.length ? 'respond' : 'search',
      goal: !known.length
        ? 'Extend the search into unchecked lanes'
        : view.vision === 'full-board'
          ? 'Divide the approaches between available groups'
          : 'Redirect free groups toward the last confirmed sighting',
      score: Math.round(gain),
      expectedClaims: 0,
      assignments: jobs,
      workUnits: view.groups.length * Math.max(1, known.length),
    },
  ];
}

function buildCandidatePlans(
  w: BattleSimulation,
  s: MissionState,
  view: GeneralView,
  side: ArmyId,
  isInitialReview: boolean,
): CandidatePlan[] {
  if (view.kind === 'occupation' || view.kind === 'deathmatch') return fieldPlans(w, s, view, side);
  if (view.kind !== 'plazas') return objectivePlans(w, s, view);
  if (view.contest) return contestPlans(w, s, view);
  const ownGroups = view.groups.filter((g): g is OwnGroupView => g.relation === 'own');
  const traits = w.scenario.commanders?.sides[side] ?? { aggression: 50, discipline: 50, creativity: 50 };
  const movable = ownGroups.filter(({ index }) => ready(w.formations[index], s.groups[index]));

  // Plan 1: KEEP current allocations
  const keepAssignments: PlannedAssignment[] = ownGroups.map((og) => {
    const idx = og.index;
    return {
      groupIndex: idx,
      groupId: og.id,
      task: og.assignment,
      post: og.post,
      x: og.goal.x,
      z: og.goal.z,
      partner: s.groups[idx].field!.order.partner,
      releaseReserve: false,
      reason: 'Keep current allocation',
    };
  });
  const keepEval = scorePlan(w, view, ownGroups, keepAssignments, traits, true, isInitialReview);
  const plans: CandidatePlan[] = [
    {
      id: 'keep',
      goal: 'Maintain current board allocation',
      score: keepEval.score,
      expectedClaims: keepEval.expectedClaims,
      assignments: keepAssignments,
      workUnits: keepEval.workUnits,
    },
  ];

  // Rank zones by opportunity (low enemy strength + close to our average centroid)
  const activeMovable = movable.filter((og) => !og.heldBack);
  const reserves = movable.filter((og) => og.heldBack);
  const avgX = ownGroups.length > 0 ? ownGroups.reduce((sum, g) => sum + g.x, 0) / ownGroups.length : 0;
  const avgZ = ownGroups.length > 0 ? ownGroups.reduce((sum, g) => sum + g.z, 0) / ownGroups.length : 0;

  const zoneMetrics = view.zones.map((z, zi) => ({
    zi,
    enemy: estimateZoneEnemyStrength(view, zi),
    own: z.own,
    dist: distance2(avgX - z.x, avgZ - z.z),
    leader: z.leader,
  }));

  // Helper to assign a list of groups across chosen target zones with distinct roles
  function allocateToZones(
    groupsToAssign: OwnGroupView[],
    targetZones: number[],
    releaseReserves: boolean,
    label: string,
  ): PlannedAssignment[] {
    const result: PlannedAssignment[] = [];
    const primaryLead = new Map<number, number>();
    const zoneLoad = new Map<number, number>();
    for (const zi of targetZones) zoneLoad.set(zi, 0);

    // Keep locked/unready groups unchanged in projection
    const movableIds = new Set(groupsToAssign.map((g) => g.index));
    for (const og of ownGroups) {
      if (!movableIds.has(og.index)) {
        const idx = og.index;
        result.push({
          groupIndex: idx,
          groupId: og.id,
          task: og.assignment,
          post: og.post,
          x: og.goal.x,
          z: og.goal.z,
          partner: s.groups[idx].field!.order.partner,
          releaseReserve: false,
          reason: 'Keep locked/current state',
        });
      }
    }

    // Sort groups: line infantry first so they become primary leads, then support/riders/reserves
    const ordered = [...groupsToAssign].sort((a, b) => {
      const ia = a.index;
      const ib = b.index;
      const la = line(s.groups[ia]) ? 0 : 1;
      const lb = line(s.groups[ib]) ? 0 : 1;
      if (la !== lb) return la - lb;
      return ia - ib;
    });

    for (let k = 0; k < ordered.length; k++) {
      const og = ordered[k];
      const idx = og.index;
      const g = s.groups[idx];
      if (og.heldBack && !releaseReserves) {
        result.push({
          groupIndex: idx,
          groupId: og.id,
          task: 'reserve',
          post: og.post,
          x: og.goal.x,
          z: og.goal.z,
          partner: -1,
          releaseReserve: false,
          reason: 'Hold reserve ready',
        });
        continue;
      }

      // Pick best zone from targetZones balancing load and proximity
      let bestZi = targetZones[0] ?? 0;
      let bestCost = Infinity;
      for (const zi of targetZones) {
        const z = view.zones[zi];
        const load = zoneLoad.get(zi) ?? 0;
        const cost = load * 95 + distance2(og.x - z.x, og.z - z.z);
        if (cost < bestCost) {
          bestCost = cost;
          bestZi = zi;
        }
      }
      const loadNow = zoneLoad.get(bestZi) ?? 0;
      zoneLoad.set(bestZi, loadNow + 1);

      // Assign distinct coordinated roles serving the same goal
      let task: Task = 'secure';
      let partner = -1;
      if (g.profile.rider) {
        task = 'wing';
        partner = primaryLead.get(bestZi) ?? -1;
      } else if (g.profile.stock > 0 && g.tokens > 0 && g.profile.role !== 'team') {
        task = 'support';
        partner = primaryLead.get(bestZi) ?? -1;
      } else if (loadNow > 0 && primaryLead.has(bestZi)) {
        task = og.heldBack ? 'relieve' : 'support';
        partner = primaryLead.get(bestZi)!;
      } else {
        task = 'secure';
        if (!primaryLead.has(bestZi)) primaryLead.set(bestZi, idx);
      }

      const pt = zoneTargetPoint(view, bestZi, loadNow, task, side);
      result.push({
        groupIndex: idx,
        groupId: og.id,
        task,
        post: bestZi,
        x: pt.x,
        z: pt.z,
        partner,
        releaseReserve: og.heldBack && releaseReserves,
        reason: label + ' · Plaza ' + 'ABCD'[bestZi],
      });
    }
    return result;
  }

  function evaluate(id: CandidatePlan['id'], goal: string, assignments: PlannedAssignment[]) {
    plans.push({
      id,
      goal,
      assignments,
      ...scorePlan(w, view, ownGroups, assignments, traits, false, isInitialReview),
    });
  }
  // The remaining goal is a three-of-four majority. Compare a nearby
  // majority, a change of posts and a reinforcement of existing ones.
  const focus = [...zoneMetrics]
    .sort((a, b) => a.enemy + a.dist * 0.25 - (b.enemy + b.dist * 0.25))
    .slice(0, 3)
    .map((m) => m.zi);
  const commit = reserves.length > 0 && (view.own.claims < 3 || view.remaining < view.requiredTicks * 2.2);
  evaluate(
    'focus-majority',
    'Secure 3-plaza majority (' + focus.map((z) => 'ABCD'[z]).join(', ') + ')',
    allocateToZones(movable, focus, commit, 'Secure 3-plaza majority'),
  );

  const priority = (z: (typeof zoneMetrics)[number]) =>
    (z.leader === 'other' ? -120 : z.leader === 'neither' ? -60 : 40) + z.enemy * 0.6 + z.dist * 0.15;
  const counter = [...zoneMetrics]
    .sort((a, b) => priority(a) - priority(b))
    .slice(0, 3)
    .map((m) => m.zi);
  evaluate(
    'counter-shift',
    'Counter rival positions (' + counter.map((z) => 'ABCD'[z]).join(', ') + ')',
    allocateToZones(movable, counter, reserves.length > 0, 'Counter rival claims'),
  );

  if (reserves.length && activeMovable.length) {
    const surge = [...zoneMetrics]
      .sort((a, b) => (a.leader === 'other' ? -90 : 0) + a.own - ((b.leader === 'other' ? -90 : 0) + b.own))
      .slice(0, 2)
      .map((m) => m.zi);
    evaluate(
      'reserve-surge',
      'Hold front commitments and release reserves',
      allocateToZones(reserves, surge, true, 'Release reserve to reinforce'),
    );
  }
  return plans;
}

function applyPlan(
  w: BattleSimulation,
  s: MissionState,
  side: ArmyId,
  plan: CandidatePlan,
  dispatchEnabled: boolean,
): GeneralRecipientRecord[] {
  const recipients: GeneralRecipientRecord[] = [];
  if (plan.id === 'keep') return recipients;
  if (plan.response) {
    if (!dispatchEnabled) return recipients;
    const prior = s.groups.map((g) => g.reassignments);
    if (revise(w, s, side, plan.response, false)) {
      for (const f of w.formations) {
        const g = s.groups[f.index];
        if (f.armyId !== side || g.reassignments === prior[f.index]) continue;
        const { task, reason } = g.field!.order;
        recipients.push({
          groupIndex: f.index,
          groupId: f.id,
          name: f.name,
          task,
          post: g.post,
          reason,
          accepted: true,
        });
      }
    }
    return recipients;
  }

  for (const a of plan.assignments) {
    const f = w.formations[a.groupIndex];
    const g = s.groups[a.groupIndex];
    const changed =
      (plan.id === 'command' && (a.handoff || a.method !== g.field!.order.method)) ||
      a.releaseReserve ||
      a.post !== g.post ||
      a.task !== g.field!.order.task ||
      a.partner !== g.field!.order.partner ||
      distance2(a.x - g.goalX, a.z - g.goalZ) >
        (plan.id === 'command' ||
        plan.id === 'respond' ||
        plan.id === 'search' ||
        plan.id === 'align' ||
        plan.id === 'concentrate'
          ? 0.1
          : 14);
    if (!changed) continue;

    if (!dispatchEnabled) {
      recipients.push({
        groupIndex: f.index,
        groupId: f.id,
        name: f.name,
        task: a.task,
        post: a.post,
        accepted: false,
        reason: 'Dispatch disabled (control)',
      });
      continue;
    }

    const accepted = assign(w, s, f, {
      ...(a.method && { method: a.method }),
      ...(a.issuer && { issuer: a.issuer }),
      task: a.task,
      partner: a.partner,
      x: a.x,
      z: a.z,
      tick: w.tick,
      reason: a.reason,
    });
    if (accepted) {
      g.post = a.post;
      if (a.releaseReserve && !g.released) {
        g.released = true;
        routeReserve(w, s, f, a.z);
        g.release = {
          tick: w.tick,
          cause: 'scheduled',
          source: -1,
          observed: w.tick,
          received: w.tick,
        };
        s.activated[side]++;
        s.released[side] = f.index;
      }
      s.changed[side] = w.tick;
      s.command!.lastChange[side] = w.tick;
      s.command!.changes[side]++;
      record(s, w.tick, f.index, a.releaseReserve ? 'reserve' : 'order', 'AI general · ' + a.reason);
      note(
        s,
        w.tick,
        f.index,
        'revision',
        'AI general · ' + a.reason,
        undefined,
        a.partner >= 0 ? a.partner : undefined,
      );
    }
    recipients.push({
      groupIndex: f.index,
      groupId: f.id,
      name: f.name,
      task: a.task,
      post: a.post,
      accepted,
      reason: accepted ? a.reason : 'Declined (locked or unavailable)',
    });
  }
  return recipients;
}

/** Step active AI generals for both sides. Captures both sides' detached views
 * strictly BEFORE either side dispatches orders. */
export function stepArmyGenerals(w: BattleSimulation, s: MissionState, m: Mission): void {
  const active0 = isArmyGeneralActive(m, 0);
  const active1 = isArmyGeneralActive(m, 1);
  if (!active0 && !active1) return;
  if (
    w.tick !== GENERAL_INITIAL_REVIEW &&
    (w.tick < GENERAL_INITIAL_REVIEW || (w.tick - GENERAL_INITIAL_REVIEW) % GENERAL_REVIEW_INTERVAL !== 0)
  )
    return;

  if (!s.generalDecision) s.generalDecision = createGeneralDecisionState(m);
  const decision = s.generalDecision;

  // 1. Capture BOTH views before any mutation occurs
  const views: [GeneralView | null, GeneralView | null] = [
    active0 ? (generalModeFor(m, 0) === 'full-board' ? generalView(w, 0) : fairGeneralView(w, 0)) : null,
    active1 ? (generalModeFor(m, 1) === 'full-board' ? generalView(w, 1) : fairGeneralView(w, 1)) : null,
  ];

  // 2. Plan both sides from their captured snapshots
  const hierarchy: Array<{ side: ArmyId; result: ReturnType<typeof prepare> }> = [];
  const chosenPlans: Array<{
    side: ArmyId;
    candidates: CandidatePlan[];
    keep: CandidatePlan;
    alternative: CandidatePlan;
    totalWork: number;
    expectationMissed: boolean;
  }> = [];

  for (const side of [0, 1] as const) {
    const view = views[side];
    if (!view) continue;
    const mem = decision.sides[side];
    const mode = generalModeFor(m, side);
    mem.mode = mode;
    mem.vision = view.vision;

    if (chainMode(mode)) {
      const policy = w.commandPolicy ?? policyFor(mode);
      if (mode === 'neural-v2' || isNeonTeam(mode)) mem.neuralFallback = policy === scripted;
      hierarchy.push({ side, result: prepare(w, s, view, mem, policy) });
      continue;
    }
    const plans = buildCandidatePlans(w, s, view, side, mem.reviewCount === 0);
    const totalWork = plans.reduce((acc, p) => acc + p.workUnits, 0);
    const sorted = [...plans].sort((a, b) => b.score - a.score);
    const best = sorted[0];
    const keep = plans.find((p) => p.id === 'keep')!;

    const expectationMissed =
      mem.reviewCount > 0 &&
      (view.own.claims < mem.expectedClaims ||
        view.groups.some((g) => g.relation === 'own' && g.stalled && !g.locked));

    if (mode === 'neural-v1') {
      const result = choosePlan(w, s, view, mem, plans, expectationMissed);
      mem.neuralFallback = !result;
      if (result) {
        const { choice, alternative, work } = result;
        chosenPlans.push({
          side,
          candidates: choice === keep ? [] : [choice],
          keep,
          alternative,
          totalWork: totalWork + work,
          expectationMissed,
        });
        continue;
      }
    }
    const switchMargin = expectationMissed || m.kind === 'deathmatch' ? 4 : 16;
    const candidates = sorted.filter(
      (p) => p !== keep && p.score > keep.score + (mem.reviewCount === 0 ? 0 : switchMargin),
    );
    chosenPlans.push({
      side,
      candidates,
      keep,
      alternative: best === keep ? (sorted[1] ?? keep) : best,
      totalWork,
      expectationMissed,
    });
  }

  // 3. Dispatch accepted orders for each active side
  for (const { side, result } of hierarchy) {
    const recipients = applyPlan(w, s, side, result.plan, decision.dispatchEnabled);
    complete(s, decision.sides[side], side, w.tick, result, recipients, decision.dispatchEnabled);
  }
  for (const { side, candidates, keep, alternative, totalWork, expectationMissed } of chosenPlans) {
    const mem = decision.sides[side];
    let chosen = keep,
      runnerUp = alternative;
    let recipients: GeneralRecipientRecord[] = [];
    for (const [i, proposal] of candidates.entries()) {
      recipients = applyPlan(w, s, side, proposal, decision.dispatchEnabled);
      // A high-priority dispatch may concern a locked or committed group.
      // It must not starve a feasible lower-priority change on this review.
      if (recipients.some((r) => r.accepted)) {
        chosen = proposal;
        runnerUp =
          mem.mode === 'neural-v1' && !mem.neuralFallback ? alternative : (candidates[i + 1] ?? keep);
        break;
      }
      if (!decision.dispatchEnabled || !proposal.response) break;
    }
    const acceptedCount = recipients.filter((r) => r.accepted).length;

    mem.reviewCount++;
    mem.lastReviewTick = w.tick;
    mem.lastWorkUnits = totalWork;
    mem.planId = chosen.id;
    mem.goal = chosen.goal;
    mem.runnerUp = runnerUp.goal;
    mem.chosenScore = chosen.score;
    mem.runnerUpScore = runnerUp.score;
    mem.expectedClaims = chosen.expectedClaims;
    mem.recipients = recipients;

    if (candidates.length && acceptedCount === 0) {
      // A proposal is not an order. A stale or unavailable recipient must
      // not be counted as a successful replan in the replay or the debrief.
      mem.stayedCount++;
      mem.reason = decision.dispatchEnabled
        ? 'No eligible change for this review'
        : 'Dispatch disabled for comparison';
      mem.changedSummary = 'No orders changed';
    } else if (chosen.id === 'keep') {
      mem.stayedCount++;
      mem.reason =
        runnerUp === chosen
          ? 'No unassigned work this review'
          : 'Stayed committed (' +
            chosen.score.toFixed(1) +
            ' vs ' +
            runnerUp.id +
            ' ' +
            runnerUp.score.toFixed(1) +
            ')';
      mem.changedSummary = 'Kept existing plan';
    } else {
      mem.replanCount++;
      mem.lastChangeTick = w.tick;
      mem.reason =
        (expectationMissed ? 'Expectation missed · ' : '') +
        chosen.id +
        ' (' +
        chosen.score.toFixed(1) +
        ') beat ' +
        runnerUp.id +
        ' (' +
        runnerUp.score.toFixed(1) +
        ')';
      mem.changedSummary =
        chosen.response && recipients.length
          ? recipients.map((r) => r.name + ' · ' + r.reason).join(' / ')
          : acceptedCount + ' of ' + recipients.length + ' orders accepted for ' + chosen.id;
    }
  }
  w.afterCommandReview?.();
}
