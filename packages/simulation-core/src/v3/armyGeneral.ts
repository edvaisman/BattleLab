import { UNIT_CATALOG, type ArmyId, type GeneralMode, type Mission } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import { assign, line, ready } from './assignment.js';
import { note, type Task } from './fieldState.js';
import { fairGeneralView, generalView, type GeneralView } from './generalView.js';
import { distance2 } from './numeric.js';
import { plazaX, wardNames } from './objective.js';
import { townMove } from './occupation.js';
import { encounterOrders } from './encounter.js';
import { record, type MissionState } from './state.js';

export const GENERAL_REVIEW_INTERVAL = 100; // 5.0 s
export const GENERAL_INITIAL_REVIEW = 20; // 1.0 s

export interface PlannedAssignment {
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
  id: 'keep' | 'focus-majority' | 'counter-shift' | 'reserve-surge' | 'search' | 'respond' | 'ward';
  goal: string;
  score: number;
  expectedClaims: number;
  assignments: PlannedAssignment[];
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
  mode: GeneralMode;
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
  return mode === 'full-board' || mode === 'fair';
}

export function createSideGeneralMemory(mode: GeneralMode): SideGeneralMemory {
  return {
    mode,
    vision: mode === 'full-board' ? 'full-board' : mode === 'fair' ? 'fair-reports' : 'legacy',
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
  if (view.kind === 'plazas') {
    const px = plazaX[post] ?? zone.x;
    const spread = ((slotOffset % 3) - 1) * 7;
    const zOff = role === 'support' ? dir * 10 : role === 'wing' ? dir * 5 : 0;
    return { x: px + spread, z: zone.z + zOff };
  }
  const lat =
    role === 'wing'
      ? (slotOffset % 2 === 0 ? 1 : -1) * Math.min(26, zone.radius * 0.72)
      : ((slotOffset % 3) - 1) * Math.min(12, zone.radius * 0.35);
  const zOff =
    role === 'support' ? dir * Math.min(18, zone.radius * 0.65) : dir * Math.min(8, zone.radius * 0.25);
  return { x: zone.x + lat, z: zone.z + zOff };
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

  // Objective threshold bonus (e.g. 3+ plazas or single zone majority)
  const needed = view.kind === 'plazas' ? 3 : 1;
  if (expectedClaims >= needed) zoneScore += 110;
  else if (view.kind === 'plazas' && expectedClaims === 2) zoneScore += 35;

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
  const ownGroups = view.groups.filter((g): g is OwnGroupView => g.relation === 'own');
  const traits = w.scenario.commanders?.sides[side] ?? { aggression: 50, discipline: 50, creativity: 50 };
  const zoneCount = view.zones.length;

  // Map groupId -> formation index
  const idxById = new Map<string, number>();
  for (const f of w.formations) idxById.set(f.id, f.index);

  // Eligible (unlocked, alive, non-routing) own groups
  const movable = ownGroups.filter((og) => {
    const idx = idxById.get(og.id);
    if (idx === undefined) return false;
    return ready(w.formations[idx], s.groups[idx]);
  });

  // Plan 1: KEEP current allocations
  const keepAssignments: PlannedAssignment[] = ownGroups.map((og) => {
    const idx = idxById.get(og.id)!;
    return {
      groupIndex: idx,
      groupId: og.id,
      task: og.assignment,
      post: og.post,
      x: og.goal.x,
      z: og.goal.z,
      partner: og.partner ? (idxById.get(og.partner) ?? -1) : -1,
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
    const movableIds = new Set(groupsToAssign.map((g) => g.id));
    for (const og of ownGroups) {
      if (!movableIds.has(og.id)) {
        const idx = idxById.get(og.id)!;
        result.push({
          groupIndex: idx,
          groupId: og.id,
          task: og.assignment,
          post: og.post,
          x: og.goal.x,
          z: og.goal.z,
          partner: og.partner ? (idxById.get(og.partner) ?? -1) : -1,
          releaseReserve: false,
          reason: 'Keep locked/current state',
        });
      }
    }

    // Sort groups: line infantry first so they become primary leads, then support/riders/reserves
    const ordered = [...groupsToAssign].sort((a, b) => {
      const ia = idxById.get(a.id)!;
      const ib = idxById.get(b.id)!;
      const la = line(s.groups[ia]) ? 0 : 1;
      const lb = line(s.groups[ib]) ? 0 : 1;
      if (la !== lb) return la - lb;
      return ia - ib;
    });

    for (let k = 0; k < ordered.length; k++) {
      const og = ordered[k];
      const idx = idxById.get(og.id)!;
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
        reason: label + (view.kind === 'plazas' ? ' · Plaza ' + 'ABCD'[bestZi] : ''),
      });
    }
    return result;
  }

  // Plan 2: FOCUS MAJORITY (best 3 zones on plazas, or coordinated primary + flank on single-zone)
  const focusZones =
    zoneCount >= 4
      ? [...zoneMetrics]
          .sort((a, b) => a.enemy + a.dist * 0.25 - (b.enemy + b.dist * 0.25))
          .slice(0, 3)
          .map((m) => m.zi)
      : [0];
  const focusAssign = allocateToZones(
    movable,
    focusZones,
    reserves.length > 0 &&
      (view.own.claims < (zoneCount >= 4 ? 3 : 1) || view.remaining < view.requiredTicks * 2.2),
    zoneCount >= 4 ? 'Secure 3-plaza majority' : 'Coordinated objective push',
  );
  const focusEval = scorePlan(w, view, ownGroups, focusAssign, traits, false, isInitialReview);
  plans.push({
    id: 'focus-majority',
    goal:
      zoneCount >= 4
        ? 'Secure 3-plaza majority (' + focusZones.map((z) => 'ABCD'[z]).join(', ') + ')'
        : 'Coordinate main line and support on objective',
    score: focusEval.score,
    expectedClaims: focusEval.expectedClaims,
    assignments: focusAssign,
    workUnits: focusEval.workUnits,
  });

  // Plan 3: COUNTER-SHIFT (prioritize contesting enemy-held or uncontested distant zones)
  const counterZones =
    zoneCount >= 4
      ? [...zoneMetrics]
          .sort((a, b) => {
            const pa = a.leader === 'other' ? -120 : a.leader === 'neither' ? -60 : 40;
            const pb = b.leader === 'other' ? -120 : b.leader === 'neither' ? -60 : 40;
            return pa + a.enemy * 0.6 + a.dist * 0.15 - (pb + b.enemy * 0.6 + b.dist * 0.15);
          })
          .slice(0, 3)
          .map((m) => m.zi)
      : [0];
  const counterAssign = allocateToZones(
    movable,
    counterZones,
    reserves.length > 0,
    zoneCount >= 4 ? 'Counter rival claims' : 'Commit reserves to break stalemate',
  );
  const counterEval = scorePlan(w, view, ownGroups, counterAssign, traits, false, isInitialReview);
  plans.push({
    id: 'counter-shift',
    goal:
      zoneCount >= 4
        ? 'Counter rival positions (' + counterZones.map((z) => 'ABCD'[z]).join(', ') + ')'
        : 'Commit full weight including reserves',
    score: counterEval.score,
    expectedClaims: counterEval.expectedClaims,
    assignments: counterAssign,
    workUnits: counterEval.workUnits,
  });

  // Plan 4: RESERVE-SURGE (only when reserves exist and active groups are already committed)
  if (reserves.length > 0 && activeMovable.length > 0) {
    const surgeZones =
      zoneCount >= 4
        ? [...zoneMetrics]
            .sort(
              (a, b) => (a.leader === 'other' ? -90 : 0) + a.own - ((b.leader === 'other' ? -90 : 0) + b.own),
            )
            .slice(0, 2)
            .map((m) => m.zi)
        : [0];
    const surgeAssign = allocateToZones(reserves, surgeZones, true, 'Release reserve to reinforce');
    const surgeEval = scorePlan(w, view, ownGroups, surgeAssign, traits, false, isInitialReview);
    plans.push({
      id: 'reserve-surge',
      goal: 'Hold front commitments and release reserves',
      score: surgeEval.score,
      expectedClaims: surgeEval.expectedClaims,
      assignments: surgeAssign,
      workUnits: surgeEval.workUnits,
    });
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

  for (const a of plan.assignments) {
    const f = w.formations[a.groupIndex];
    const g = s.groups[a.groupIndex];
    const changed =
      a.releaseReserve ||
      a.post !== g.post ||
      a.task !== g.field!.order.task ||
      a.partner !== g.field!.order.partner ||
      distance2(a.x - g.goalX, a.z - g.goalZ) > (plan.id === 'respond' || plan.id === 'search' ? 0.1 : 14);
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
  const chosenPlans: Array<{
    side: ArmyId;
    chosen: CandidatePlan;
    runnerUp: CandidatePlan;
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

    const plans = buildCandidatePlans(w, s, view, side, mem.reviewCount === 0);
    const totalWork = plans.reduce((acc, p) => acc + p.workUnits, 0);
    const sorted = [...plans].sort((a, b) => b.score - a.score);
    const best = sorted[0];
    const second = sorted[1] ?? sorted[0];
    const keep = plans.find((p) => p.id === 'keep')!;

    const expectationMissed =
      mem.reviewCount > 0 &&
      (view.own.claims < mem.expectedClaims ||
        view.groups.some((g) => g.relation === 'own' && g.stalled && !g.locked));

    const switchMargin = expectationMissed || m.kind === 'deathmatch' ? 4 : 16;
    const shouldSwitch =
      best.id !== 'keep' && (mem.reviewCount === 0 || best.score > keep.score + switchMargin);
    const chosen = shouldSwitch ? best : keep;
    const runnerUp = chosen.id === best.id ? second : best;

    chosenPlans.push({ side, chosen, runnerUp, totalWork, expectationMissed });
  }

  // 3. Dispatch accepted orders for each active side
  for (const { side, chosen, runnerUp, totalWork, expectationMissed } of chosenPlans) {
    const mem = decision.sides[side];
    const recipients = applyPlan(w, s, side, chosen, decision.dispatchEnabled);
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

    if (chosen.id === 'keep') {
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
      mem.changedSummary = acceptedCount + ' of ' + recipients.length + ' orders accepted for ' + chosen.id;
    }
  }
}
