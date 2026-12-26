/**
 * Neon #164 Delivery 55 — Bounded Predictive Search Over Lawful Hypotheses.
 *
 * Infers 1, 4, or 16 plausible future situations STRICTLY from the General's
 * current `BeliefDistribution` and `LawfulReviewObservation`. Never accesses
 * ground truth, enemy formations, or pending reports.
 *
 * Coordinates all 4 commanders (`vanguard`, `left_flank`, `right_flank`, `reserve`)
 * using deterministic plan templates evaluated under measured wall-clock limits.
 */

import { SeededRng } from '../../../rng.js';
import {
  SECTORS,
  THREAT_HYPOTHESES,
  type BeliefDistribution,
  type CandidatePlanScore,
  type CommanderDirective,
  type CommanderPosture,
  type CommanderRole,
  type LawfulReviewObservation,
  type PlanTemplateId,
  type PlausibleSituation,
  type SearchBudget,
  type SectorId,
  type ThreatHypothesisKind,
} from './types.js';

export const PLAN_TEMPLATES: readonly PlanTemplateId[] = [
  'balanced_screen',
  'shift_left_commit',
  'shift_center_commit',
  'shift_right_commit',
  'counter_feint_left_to_right',
  'counter_feint_right_to_left',
  'rear_secure_and_hold',
  'probe_and_hedge',
] as const;

export interface PlanRoleAssignment {
  readonly role: CommanderRole;
  readonly targetSector: SectorId;
  readonly posture: CommanderPosture;
  readonly priority: number;
}

export const PLAN_TEMPLATE_ASSIGNMENTS: Record<PlanTemplateId, readonly PlanRoleAssignment[]> = {
  balanced_screen: [
    { role: 'vanguard', targetSector: 'center', posture: 'screen', priority: 0.72 },
    { role: 'left_flank', targetSector: 'left', posture: 'screen', priority: 0.65 },
    { role: 'right_flank', targetSector: 'right', posture: 'screen', priority: 0.65 },
    { role: 'reserve', targetSector: 'center', posture: 'reserve', priority: 0.6 },
  ],
  shift_left_commit: [
    { role: 'vanguard', targetSector: 'left', posture: 'commit', priority: 0.92 },
    { role: 'left_flank', targetSector: 'left', posture: 'commit', priority: 0.9 },
    { role: 'right_flank', targetSector: 'center', posture: 'screen', priority: 0.62 },
    { role: 'reserve', targetSector: 'left', posture: 'reinforce', priority: 0.78 },
  ],
  shift_center_commit: [
    { role: 'vanguard', targetSector: 'center', posture: 'commit', priority: 0.92 },
    { role: 'left_flank', targetSector: 'center', posture: 'reinforce', priority: 0.76 },
    { role: 'right_flank', targetSector: 'center', posture: 'reinforce', priority: 0.76 },
    { role: 'reserve', targetSector: 'center', posture: 'reserve', priority: 0.68 },
  ],
  shift_right_commit: [
    { role: 'vanguard', targetSector: 'right', posture: 'commit', priority: 0.92 },
    { role: 'left_flank', targetSector: 'center', posture: 'screen', priority: 0.62 },
    { role: 'right_flank', targetSector: 'right', posture: 'commit', priority: 0.9 },
    { role: 'reserve', targetSector: 'right', posture: 'reinforce', priority: 0.78 },
  ],
  counter_feint_left_to_right: [
    { role: 'vanguard', targetSector: 'center', posture: 'screen', priority: 0.78 },
    { role: 'left_flank', targetSector: 'left', posture: 'screen', priority: 0.72 },
    { role: 'right_flank', targetSector: 'right', posture: 'commit', priority: 0.9 },
    { role: 'reserve', targetSector: 'right', posture: 'reinforce', priority: 0.85 },
  ],
  counter_feint_right_to_left: [
    { role: 'vanguard', targetSector: 'center', posture: 'screen', priority: 0.78 },
    { role: 'left_flank', targetSector: 'left', posture: 'commit', priority: 0.9 },
    { role: 'right_flank', targetSector: 'right', posture: 'screen', priority: 0.72 },
    { role: 'reserve', targetSector: 'left', posture: 'reinforce', priority: 0.85 },
  ],
  rear_secure_and_hold: [
    { role: 'vanguard', targetSector: 'center', posture: 'hold', priority: 0.72 },
    { role: 'left_flank', targetSector: 'left', posture: 'screen', priority: 0.6 },
    { role: 'right_flank', targetSector: 'right', posture: 'screen', priority: 0.6 },
    { role: 'reserve', targetSector: 'rear', posture: 'reinforce', priority: 0.95 },
  ],
  probe_and_hedge: [
    { role: 'vanguard', targetSector: 'center', posture: 'hold', priority: 0.7 },
    { role: 'left_flank', targetSector: 'left', posture: 'scout', priority: 0.75 },
    { role: 'right_flank', targetSector: 'right', posture: 'scout', priority: 0.75 },
    { role: 'reserve', targetSector: 'rear', posture: 'reserve', priority: 0.68 },
  ],
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hypothesisBaseProfile(h: ThreatHypothesisKind): {
  intensity: Record<SectorId, number>;
  shiftOffset: number;
  decoyRisk: number;
} {
  switch (h) {
    case 'main_effort_left':
      return { intensity: { left: 0.9, center: 0.35, right: 0.18, rear: 0.08 }, shiftOffset: 0, decoyRisk: 0.12 };
    case 'main_effort_center':
      return { intensity: { left: 0.25, center: 0.92, right: 0.25, rear: 0.08 }, shiftOffset: 0, decoyRisk: 0.1 };
    case 'main_effort_right':
      return { intensity: { left: 0.18, center: 0.35, right: 0.9, rear: 0.08 }, shiftOffset: 0, decoyRisk: 0.12 };
    case 'feint_left_push_right':
      return { intensity: { left: 0.42, center: 0.28, right: 0.88, rear: 0.12 }, shiftOffset: 1, decoyRisk: 0.72 };
    case 'feint_right_push_left':
      return { intensity: { left: 0.88, center: 0.28, right: 0.42, rear: 0.12 }, shiftOffset: 1, decoyRisk: 0.72 };
    case 'rear_infiltration':
      return { intensity: { left: 0.22, center: 0.36, right: 0.22, rear: 0.88 }, shiftOffset: 1, decoyRisk: 0.45 };
    case 'hold_attrition':
      return { intensity: { left: 0.35, center: 0.42, right: 0.35, rear: 0.16 }, shiftOffset: 0, decoyRisk: 0.2 };
  }
}

/**
 * Generates `count` (1, 4, or 16) plausible future situations inferred strictly
 * from the current lawful `BeliefDistribution`.
 */
export function samplePlausibleSituations(
  belief: BeliefDistribution,
  obs: LawfulReviewObservation,
  count: 1 | 4 | 16,
  seed: number,
): PlausibleSituation[] {
  const rng = new SeededRng((seed ^ (obs.reviewIndex * 2654435761)) >>> 0);
  const sorted = [...THREAT_HYPOTHESES].sort(
    (a, b) => belief.hypothesisWeights[b] - belief.hypothesisWeights[a],
  );

  const avgUnc =
    (belief.sectorUncertainty.left +
      belief.sectorUncertainty.center +
      belief.sectorUncertainty.right +
      belief.sectorUncertainty.rear) /
    4;

  const situations: PlausibleSituation[] = [];

  if (count === 1) {
    // 1 continuation: strictly modal/MAP hypothesis, no alternative hedging.
    const h = sorted[0];
    const base = hypothesisBaseProfile(h);
    situations.push({
      index: 0,
      hypothesis: h,
      weight: 1,
      sectorIntensity: { ...base.intensity },
      delayedShiftTickOffset: base.shiftOffset,
      decoyRisk: base.decoyRisk,
    });
    return situations;
  }

  for (let i = 0; i < count; i++) {
    // Stratified hypothesis selection: first pass covers top hypotheses deterministically;
    // remaining slots sample proportionally from the lawful hypothesis distribution.
    let h: ThreatHypothesisKind;
    if (i < Math.min(sorted.length, count)) {
      h = sorted[i];
    } else {
      const u = rng.next();
      let acc = 0;
      h = sorted[sorted.length - 1];
      for (const cand of sorted) {
        acc += belief.hypothesisWeights[cand];
        if (u <= acc) {
          h = cand;
          break;
        }
      }
    }

    const base = hypothesisBaseProfile(h);
    const noiseScale = 0.08 + 0.18 * avgUnc + (belief.stalenessWarning ? 0.1 : 0);
    const intensity: Record<SectorId, number> = {
      left: Number(clamp01(base.intensity.left * 0.65 + belief.sectorThreat.left * 0.35 + (rng.next() - 0.5) * noiseScale).toFixed(4)),
      center: Number(clamp01(base.intensity.center * 0.65 + belief.sectorThreat.center * 0.35 + (rng.next() - 0.5) * noiseScale).toFixed(4)),
      right: Number(clamp01(base.intensity.right * 0.65 + belief.sectorThreat.right * 0.35 + (rng.next() - 0.5) * noiseScale).toFixed(4)),
      rear: Number(clamp01(base.intensity.rear * 0.65 + belief.sectorThreat.rear * 0.35 + (rng.next() - 0.5) * noiseScale).toFixed(4)),
    };

    const weight = Math.max(0.02, belief.hypothesisWeights[h]);
    situations.push({
      index: i,
      hypothesis: h,
      weight,
      sectorIntensity: intensity,
      delayedShiftTickOffset: base.shiftOffset + (i >= 8 ? rng.int(0, 2) : 0),
      decoyRisk: Number(clamp01(base.decoyRisk + (rng.next() - 0.5) * 0.12).toFixed(4)),
    });
  }

  // Normalize weights to sum to 1.
  const totalW = situations.reduce((acc, s) => acc + s.weight, 0) || 1;
  return situations.map((s) => ({ ...s, weight: Number((s.weight / totalW).toFixed(6)) }));
}

function postureMultiplier(posture: CommanderPosture): number {
  switch (posture) {
    case 'commit':
      return 1.05;
    case 'reinforce':
      return 0.88;
    case 'screen':
      return 0.72;
    case 'hold':
      return 0.76;
    case 'scout':
      return 0.55;
    case 'reserve':
      return 0.62;
  }
}

export function evaluateTemplateAgainstSituation(
  templateId: PlanTemplateId,
  situation: PlausibleSituation,
  obs: LawfulReviewObservation,
  belief: BeliefDistribution,
  horizonReviews: number,
): number {
  const assignments = PLAN_TEMPLATE_ASSIGNMENTS[templateId];
  const coverage: Record<SectorId, number> = { left: 0, center: 0, right: 0, rear: 0 };
  let commitCount = 0;
  let scoutCount = 0;
  let reserveOnCenterOrRear = 0;

  for (const a of assignments) {
    const cmd = obs.ownCommanders.find((c) => c.role === a.role);
    const strength = cmd ? Math.max(0.25, cmd.strengthRatio * 0.7 + cmd.cohesion * 0.3) : 0.7;
    coverage[a.targetSector] += strength * postureMultiplier(a.posture) * (0.65 + 0.35 * a.priority);
    if (a.posture === 'commit') commitCount++;
    if (a.posture === 'scout') scoutCount++;
    if (a.posture === 'reserve' && (a.targetSector === 'center' || a.targetSector === 'rear')) {
      reserveOnCenterOrRear++;
    }
  }

  // Multi-review bounded rollout over `horizonReviews`.
  let scoreSum = 0;
  const steps = Math.max(1, Math.min(4, horizonReviews));
  for (let h = 0; h < steps; h++) {
    const shiftActive = h >= situation.delayedShiftTickOffset;
    let stepScore = 0;
    for (const s of SECTORS) {
      const pressure = shiftActive ? situation.sectorIntensity[s] : situation.sectorIntensity[s] * 0.82;
      const cov = coverage[s];
      const deficit = Math.max(0, pressure - cov * 0.68);
      const surplus = Math.max(0, cov * 0.68 - pressure);
      // Matching strong threats matters most; over-committing into empty sectors wastes force.
      stepScore += Math.min(pressure, cov * 0.78) * 1.45 - deficit * 1.75 - surplus * 0.22;
    }
    // Information value of scouting when uncertainty or staleness is elevated.
    const avgUnc =
      (belief.sectorUncertainty.left +
        belief.sectorUncertainty.center +
        belief.sectorUncertainty.right +
        belief.sectorUncertainty.rear) /
      4;
    stepScore += scoutCount * (0.28 * avgUnc + (belief.stalenessWarning ? 0.34 : 0.05));
    // Decoy/feint risk penalty for hard-committing too many commanders.
    if (situation.decoyRisk > 0.45 && commitCount >= 2) {
      stepScore -= 0.42 * situation.decoyRisk * (commitCount - 1);
    }
    // Reserve readiness bonus for absorbing unexpected shifts.
    stepScore += reserveOnCenterOrRear * 0.14;
    scoreSum += stepScore;
  }

  return scoreSum / steps;
}

function computeCoordinationMetrics(
  templateId: PlanTemplateId,
  obs: LawfulReviewObservation,
  prevTemplateId: PlanTemplateId | null,
): { coordinationScore: number; churnPenalty: number } {
  const assignments = PLAN_TEMPLATE_ASSIGNMENTS[templateId];
  const uniqueSectors = new Set(assignments.map((a) => a.targetSector)).size;
  // Reward spread coverage (anti-clumping) and clear role separation.
  const coordinationScore = clamp01(uniqueSectors / 4) * 0.35 + 0.12;

  let churnPenalty = 0;
  if (prevTemplateId && prevTemplateId !== templateId) {
    const prevMap = new Map(PLAN_TEMPLATE_ASSIGNMENTS[prevTemplateId].map((a) => [a.role, a.targetSector]));
    let switched = 0;
    for (const a of assignments) {
      if (prevMap.get(a.role) !== a.targetSector) switched++;
    }
    // Mild hysteresis penalty prevents commander thrashing on noisy reports.
    churnPenalty = switched * 0.07;
  } else if (!prevTemplateId) {
    churnPenalty = 0;
  }

  // Slight safety penalty if every commander is freshly reassigned.
  const recentOrders = obs.ownCommanders.filter((c) => c.ticksSinceOrder < 30).length;
  churnPenalty += recentOrders * 0.015;

  return {
    coordinationScore: Number(coordinationScore.toFixed(4)),
    churnPenalty: Number(churnPenalty.toFixed(4)),
  };
}

function computeStalenessPenalty(templateId: PlanTemplateId, belief: BeliefDistribution): number {
  const isHardCommit =
    templateId === 'shift_left_commit' ||
    templateId === 'shift_center_commit' ||
    templateId === 'shift_right_commit';
  if (!isHardCommit) return 0;
  if (belief.stalenessWarning) return 0.68;
  if (belief.staleReportCount > 0 && belief.freshReportCount === 0) return 0.85;
  return 0;
}

export function buildDirectivesFromTemplate(
  templateId: PlanTemplateId,
  obs: LawfulReviewObservation,
  belief: BeliefDistribution,
): CommanderDirective[] {
  const assignments = PLAN_TEMPLATE_ASSIGNMENTS[templateId];
  return assignments.map((a) => {
    const cmd = obs.ownCommanders.find((c) => c.role === a.role);
    return {
      commanderId: cmd?.commanderId ?? `cmd-${obs.side}-${a.role}`,
      role: a.role,
      targetSector: a.targetSector,
      posture: a.posture,
      priority: a.priority,
      rationale: `${templateId}: active=${belief.activeThreatSector} stale=${belief.stalenessWarning}`,
    };
  });
}

export interface BoundedSearchResult {
  readonly chosenTemplate: PlanTemplateId;
  readonly directives: readonly CommanderDirective[];
  readonly candidateScores: readonly CandidatePlanScore[];
  readonly continuationsEvaluated: number;
  readonly elapsedMs: number;
  readonly timedOut: boolean;
  readonly situationsSampled: number;
}

/**
 * Executes bounded predictive search over `PLAN_TEMPLATES` across `1 | 4 | 16`
 * plausible lawful continuations, enforcing `budget.timeLimitMs`.
 */
export function planWithBoundedSearch(
  obs: LawfulReviewObservation,
  belief: BeliefDistribution,
  budget: SearchBudget,
  prevTemplateId: PlanTemplateId | null,
  seed: number,
): BoundedSearchResult {
  const t0 = performance.now();
  const situations = samplePlausibleSituations(belief, obs, budget.maxContinuations, seed);
  const candidateScores: CandidatePlanScore[] = [];

  let continuationsEvaluated = 0;
  let timedOut = false;

  for (const templateId of PLAN_TEMPLATES) {
    if (performance.now() - t0 >= budget.timeLimitMs && candidateScores.length >= 2) {
      timedOut = true;
      break;
    }

    let expected = 0;
    let worst = Infinity;
    let evalCount = 0;

    for (const sit of situations) {
      if (performance.now() - t0 >= budget.timeLimitMs && candidateScores.length >= 1 && evalCount >= 1) {
        timedOut = true;
        break;
      }
      const val = evaluateTemplateAgainstSituation(
        templateId,
        sit,
        obs,
        belief,
        budget.horizonReviews,
      );
      expected += sit.weight * val;
      if (val < worst) worst = val;
      evalCount++;
      continuationsEvaluated++;
    }

    if (evalCount === 0) continue;

    // Risk-averse blend: higher continuation counts allow meaningfully penalizing bad tails.
    const tailWeight = budget.maxContinuations === 1 ? 0 : budget.maxContinuations === 4 ? 0.22 : 0.34;
    const { coordinationScore, churnPenalty } = computeCoordinationMetrics(templateId, obs, prevTemplateId);
    const stalenessPenalty = computeStalenessPenalty(templateId, belief);

    const normExpected =
      evalCount === situations.length
        ? expected
        : expected / Math.max(0.01, situations.slice(0, evalCount).reduce((a, s) => a + s.weight, 0));

    const totalScore =
      normExpected * (1 - tailWeight) +
      worst * tailWeight +
      coordinationScore -
      churnPenalty -
      stalenessPenalty;

    candidateScores.push({
      templateId,
      expectedValue: Number(totalScore.toFixed(6)),
      worstCaseValue: Number((Number.isFinite(worst) ? worst : normExpected).toFixed(6)),
      coordinationScore,
      stalenessPenalty,
      churnPenalty,
      continuationsEvaluated: evalCount,
    });
  }

  candidateScores.sort((a, b) => b.expectedValue - a.expectedValue);
  const best = candidateScores[0]?.templateId ?? 'balanced_screen';
  const elapsedMs = Number((performance.now() - t0).toFixed(4));

  return {
    chosenTemplate: best,
    directives: buildDirectivesFromTemplate(best, obs, belief),
    candidateScores,
    continuationsEvaluated,
    elapsedMs,
    timedOut,
    situationsSampled: situations.length,
  };
}
