import { UNIT_CATALOG } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { ready } from '../../v3/assignment.js';
import { replacementReady } from '../../v3/chain/coordination.js';
import { inZone } from '../../v3/objective.js';
import type { MissionState } from '../../v3/state.js';
import type {
  ReliefCandidate,
  ReliefChoiceContext,
  ReliefDecision,
  ReliefFactorBreakdown,
} from './types.js';

const ZERO_FACTORS: ReliefFactorBreakdown = {
  alreadyInsideScore: 0,
  gapPenalty: 0,
  travelTimePenalty: 0,
  fatigueScore: 0,
  lossesPenalty: 0,
  survivalPenalty: 0,
  roleFitScore: 0,
};

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

/**
 * Estimate whether moving formation `candIdx` off its current post would leave
 * an uncovered gap or drop friendly feet below quorum while enemies threaten it.
 */
export function estimateGapRisk(
  w: BattleSimulation,
  s: MissionState,
  candIdx: number,
  targetPost: number,
): { wouldLeaveGap: boolean; gapPenalty: number } {
  const f = w.formations[candIdx];
  const g = s.groups[candIdx];
  if (!g.released) return { wouldLeaveGap: false, gapPenalty: 0 };

  const currentPost = g.post;
  const zone = s.score.zones[currentPost];
  const samePost = currentPost === targetPost;

  let otherUnitsAtPost = 0;
  let otherFeetAtPost = 0;
  for (const ally of w.formations) {
    if (ally.index === candIdx || ally.armyId !== f.armyId || ally.aliveCount <= 0 || ally.isRouting) continue;
    const ag = s.groups[ally.index];
    if (ag.post !== currentPost || !ag.released) continue;
    otherUnitsAtPost++;
    otherFeetAtPost += ag.field?.inside ?? 0;
  }

  const candFeet = g.field?.inside ?? 0;
  const underPressure = !!g.field?.front && g.field.front.distance < 36;
  const isSoleHolder = candFeet > 0 && otherFeetAtPost < 10;
  const isOnlyLineOnPost = !samePost && otherUnitsAtPost === 0;

  if (isOnlyLineOnPost) {
    return { wouldLeaveGap: true, gapPenalty: underPressure ? -55 : -36 };
  }
  if (!samePost && isSoleHolder) {
    return { wouldLeaveGap: true, gapPenalty: underPressure ? -48 : -28 };
  }
  if (samePost && candFeet > 0 && otherFeetAtPost < 20 && underPressure) {
    // Already holding part of the same contested post: pulling it from its own flank leaves a gap.
    return { wouldLeaveGap: true, gapPenalty: -20 };
  }
  if (zone && inZone(zone, f.centroidX, f.centroidZ) && otherUnitsAtPost <= 1 && underPressure) {
    return { wouldLeaveGap: false, gapPenalty: -10 };
  }
  return { wouldLeaveGap: false, gapPenalty: 0 };
}

/**
 * Compute "what has to survive tomorrow" preservation penalty.
 * Scarce cavalry/riders, stocked ranged relays, and already-depleted formations
 * carry higher preservation cost than fresh, replaceable line infantry.
 */
export function computeTomorrowSurvivalPenalty(
  role: string,
  riding: boolean,
  ranged: boolean,
  stockRatio: number,
  casualtyRatio: number,
  weight: number,
): number {
  let base = 0;
  if (ranged && stockRatio > 0.2) base += 18;
  if (riding && role === 'outrider') base += 14;
  if (riding && role === 'warden') base += 10;
  if (casualtyRatio > 0.45) base += 22;
  else if (casualtyRatio > 0.25) base += 10;
  return -base * weight;
}

/**
 * Build and score all candidate relief actions for an incumbent formation:
 * - Every friendly formation (spears/infantry, cavalry/riders, archers/support, reserve)
 * - Leaving the plan alone (`keep_plan`)
 * - Asking for support (`ask_support`)
 */
export function evaluateReliefChoice(
  w: BattleSimulation,
  s: MissionState,
  ctx: ReliefChoiceContext,
): ReliefDecision {
  const incumbent = w.formations[ctx.incumbentIndex];
  const incGroup = s.groups[ctx.incumbentIndex];
  const incField = incGroup.field!;
  const zone = s.score.zones[ctx.incumbentPost];

  const candidates: ReliefCandidate[] = [];
  const arrivalWindow = Math.max(20, ctx.arrivalWindowTicks);

  // 1. Score every friendly formation as a concrete responder.
  for (const f of w.formations) {
    if (f.armyId !== ctx.armyId || f.index === ctx.incumbentIndex) continue;
    const g = s.groups[f.index];
    const v = g.field!;
    const role = g.profile.role;
    const riding = g.riding;
    const ranged = role === 'relay' || role === 'support';
    const alive = f.aliveCount;
    const initial = Math.max(1, f.initialCount);
    const casualtyRatio = Math.max(0, Math.min(1, (initial - alive) / initial));
    const stamina = f.avgStamina;
    const stress = v.stress;
    const feetInsideTargetPost = g.post === ctx.incumbentPost ? v.inside : 0;
    const insideRatio = alive > 0 ? feetInsideTargetPost / alive : 0;
    const inReserve = !g.released;

    const pace = Math.max(1, v.gear.pace * UNIT_CATALOG[f.unitType].speed);
    const distanceToInc = dist(f.centroidX, f.centroidZ, incumbent.centroidX, incumbent.centroidZ);
    const travelTicks = Math.round((distanceToInc / pace) * 20);

    const { wouldLeaveGap, gapPenalty } = estimateGapRisk(w, s, f.index, ctx.incumbentPost);

    // Eligibility gates: must be alive, not routing, not already locked/recovering/leaving.
    let eligible = true;
    let disqualifiedReason: string | undefined;
    if (!inReserve && !ready(f, g)) {
      eligible = false;
      disqualifiedReason = 'not_ready';
    } else if (!inReserve && !replacementReady(w, s, f.index)) {
      eligible = false;
      disqualifiedReason = 'replacement_not_ready';
    } else if (g.lock) {
      eligible = false;
      disqualifiedReason = 'player_locked';
    } else if (stamina < 0.28) {
      eligible = false;
      disqualifiedReason = 'exhausted';
    } else if (casualtyRatio > 0.6) {
      eligible = false;
      disqualifiedReason = 'heavy_losses';
    } else if (travelTicks > arrivalWindow * 0.95) {
      eligible = false;
      disqualifiedReason = 'too_far_for_window';
    }

    // Factor 1: already physically present inside/at the post.
    // Units already at/inside the post save transit risk, BUT a unit already
    // half-inside in the exact same contested zone receives a caution penalty
    // against double-counting if it has fewer than half its soldiers inside.
    let alreadyInsideScore = 0;
    if (feetInsideTargetPost > 0) {
      if (insideRatio >= 0.45) {
        alreadyInsideScore = 16;
      } else {
        // Half-inside edge case: still closer, but avoid assuming full physical takeover.
        alreadyInsideScore = 4;
      }
    } else if (zone && inZone(zone, f.centroidX, f.centroidZ)) {
      alreadyInsideScore = 8;
    }

    // Factor 2: travel time relative to remaining arrival window.
    const travelFraction = Math.min(1.5, travelTicks / arrivalWindow);
    const travelTimePenalty = -Math.round(travelFraction * 34);

    // Factor 3: fatigue relief gain (candidate stamina minus incumbent stamina, minus stress).
    const staminaAdvantage = stamina - incumbent.avgStamina;
    const fatigueScore = Math.round(staminaAdvantage * 36 - stress * 25);

    // Factor 4: losses penalty.
    const lossesPenalty = -Math.round(casualtyRatio * 38);

    // Factor 5: what has to survive tomorrow.
    const stockMax = Math.max(1, v.gear.stock * initial);
    const stockRatio = g.tokens / stockMax;
    const survivalPenalty = Math.round(
      computeTomorrowSurvivalPenalty(role, riding, ranged, stockRatio, casualtyRatio, ctx.tomorrowReserveWeight),
    );

    // Factor 6: role fit (line infantry relieving line infantry scores best).
    let roleFitScore = 0;
    if (!riding && !ranged) roleFitScore = 18;
    else if (riding && role === 'warden') roleFitScore = 4;
    else if (riding && role === 'outrider') roleFitScore = -8;
    else if (ranged) roleFitScore = -16;
    if (inReserve) roleFitScore += 10;

    const factors: ReliefFactorBreakdown = {
      alreadyInsideScore,
      gapPenalty,
      travelTimePenalty,
      fatigueScore,
      lossesPenalty,
      survivalPenalty,
      roleFitScore,
    };

    const totalScore = eligible
      ? alreadyInsideScore +
        gapPenalty +
        travelTimePenalty +
        fatigueScore +
        lossesPenalty +
        survivalPenalty +
        roleFitScore
      : -999;

    candidates.push({
      kind: 'dispatch',
      groupIndex: f.index,
      groupId: f.id,
      role,
      riding,
      ranged,
      feetInsideTargetPost,
      insideRatio: Number(insideRatio.toFixed(3)),
      wouldLeaveGap,
      travelTicks,
      stamina: Number(stamina.toFixed(3)),
      stress: Number(stress.toFixed(3)),
      casualtyRatio: Number(casualtyRatio.toFixed(3)),
      aliveCount: alive,
      inReserve,
      eligible,
      ...(disqualifiedReason ? { disqualifiedReason } : {}),
      factors,
      totalScore,
    });
  }

  // 2. Option: Leave the plan alone (`keep_plan`).
  // Leaving the plan alone avoids creating a new gap or expending a fresh reserve,
  // but pays a steep risk penalty if the incumbent is critically fatigued or losing ground.
  const incExhausted = incumbent.avgStamina < 0.25 || incField.stress > 0.35;
  const incLosses = Math.max(0, (incumbent.initialCount - incumbent.aliveCount) / Math.max(1, incumbent.initialCount));
  const keepPlanScore = Math.round(
    (ctx.incumbentPressured ? -12 : 12) +
      (incExhausted ? -18 : 6) +
      (incLosses > 0.35 ? -10 : 0) +
      (incumbent.avgStamina - 0.35) * 30,
  );
  candidates.push({
    kind: 'keep_plan',
    groupIndex: -1,
    groupId: 'keep_plan',
    role: 'none',
    riding: false,
    ranged: false,
    feetInsideTargetPost: incField.inside,
    insideRatio: incumbent.aliveCount > 0 ? Number((incField.inside / incumbent.aliveCount).toFixed(3)) : 0,
    wouldLeaveGap: false,
    travelTicks: 0,
    stamina: Number(incumbent.avgStamina.toFixed(3)),
    stress: Number(incField.stress.toFixed(3)),
    casualtyRatio: Number(incLosses.toFixed(3)),
    aliveCount: incumbent.aliveCount,
    inReserve: false,
    eligible: true,
    factors: { ...ZERO_FACTORS },
    totalScore: keepPlanScore,
  });

  // 3. Option: Ask for support (`ask_support`).
  // Escalates to higher headquarters / neighboring sector when every local candidate
  // is ineligible, too fatigued, or would leave a fatal gap.
  const hasViableLocal = candidates.some((c) => c.kind === 'dispatch' && c.eligible && !c.wouldLeaveGap && c.totalScore > 10);
  const askSupportScore = Math.round(
    (!hasViableLocal ? 18 : -6) +
      (ctx.incumbentPressured ? 10 : -4) +
      (incExhausted ? 8 : 0),
  );
  candidates.push({
    kind: 'ask_support',
    groupIndex: -1,
    groupId: 'ask_support',
    role: 'none',
    riding: false,
    ranged: false,
    feetInsideTargetPost: 0,
    insideRatio: 0,
    wouldLeaveGap: false,
    travelTicks: Math.round(arrivalWindow * 0.5),
    stamina: 0,
    stress: 0,
    casualtyRatio: 0,
    aliveCount: 0,
    inReserve: false,
    eligible: true,
    factors: { ...ZERO_FACTORS },
    totalScore: askSupportScore,
  });

  // Deterministic ranking: highest totalScore, then lowest travelTicks, then lowest groupIndex.
  candidates.sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      a.travelTicks - b.travelTicks ||
      a.groupIndex - b.groupIndex,
  );

  const selected = ctx.controlNoOp
    ? candidates.find((c) => c.kind === 'keep_plan')!
    : candidates[0];

  const reason = ctx.controlNoOp
    ? `Control no-op: evaluated ${candidates.length} options, left plan unchanged`
    : selected.kind === 'dispatch'
      ? `Dispatch ${selected.groupId} (${selected.role}${selected.riding ? '/mounted' : ''}) score=${selected.totalScore} travel=${selected.travelTicks}t inside=${selected.feetInsideTargetPost}`
      : selected.kind === 'ask_support'
        ? `Ask for support (score=${selected.totalScore}): no safe local relief without fatigue/gap risk`
        : `Keep plan (score=${selected.totalScore}): incumbent holding better than available reliefs`;

  return {
    tick: ctx.tick,
    armyId: ctx.armyId,
    incumbentIndex: ctx.incumbentIndex,
    post: ctx.incumbentPost,
    selected,
    candidates,
    reason,
    isControlNoOp: !!ctx.controlNoOp,
  };
}
