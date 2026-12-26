import { SeededRng, hashSeed } from '../../../rng.js';
import { summarizeObservations } from './observation.js';
import {
  SECTORS,
  THINKING_ACTIONS,
  type DecisionTrace,
  type OpponentMemory,
  type OpponentProfileConfig,
  type OwnForceState,
  type SectorId,
  type ThinkingAction,
} from './types.js';

function round6(v: number): number {
  return Number(v.toFixed(6));
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function oppositeFlank(sector: SectorId): SectorId {
  if (sector === 'left') return 'right';
  if (sector === 'right') return 'left';
  if (sector === 'rear') return 'center';
  return 'right';
}

function computeDecisionDigest(
  tick: number,
  profileId: string,
  action: ThinkingAction,
  targetSector: SectorId,
  reasonCode: string,
  scores: Record<ThinkingAction, number>,
): string {
  const payload = JSON.stringify({
    tick,
    profileId,
    action,
    targetSector,
    reasonCode,
    scores,
  });
  return hashSeed(payload).toString(16).padStart(8, '0');
}

export interface DecisionInput {
  readonly currentTick: number;
  readonly observations: readonly unknown[];
  readonly ownForce: OwnForceState;
  readonly memory: OpponentMemory;
  readonly profile: OpponentProfileConfig;
  readonly seed?: number;
}

/**
 * Pure, lawful, deterministic thinking-opponent planner.
 * Scores all 7 tactical actions (scout, feint, probe, screen, reserve, coordinated_attack, withdraw)
 * using ONLY:
 *   1) sanitized delivered observations and their ages,
 *   2) the opponent's own force state,
 *   3) uncertain repeated-play memory, and
 *   4) the opponent profile parameter record (identical rules for every profile).
 */
export function decideThinkingAction(input: DecisionInput): DecisionTrace {
  const { currentTick, observations, ownForce, memory, profile, seed } = input;
  const summary = summarizeObservations(observations, currentTick, memory, profile);

  // Identify primary observed sector (highest decayed threat) and highest prior sector.
  let topObsSector: SectorId | null = null;
  let maxDecayedThreat = 0;
  let maxEffConf = 0;
  let topPriorSector: SectorId = 'center';
  let maxPrior = -1;

  for (const s of SECTORS) {
    const a = summary.sectors[s];
    if (a.decayedThreat > maxDecayedThreat) {
      maxDecayedThreat = a.decayedThreat;
      topObsSector = s;
    }
    if (a.effectiveConfidence > maxEffConf) {
      maxEffConf = a.effectiveConfidence;
    }
    if (memory.sectorBeliefs[s] > maxPrior) {
      maxPrior = memory.sectorBeliefs[s];
      topPriorSector = s;
    }
  }

  const primarySector: SectorId = topObsSector ?? topPriorSector;
  const primaryAssessment = summary.sectors[primarySector];
  const minAge = summary.minAgeTicks;
  const isMissing = summary.acceptedCount === 0;
  const isStale = minAge !== null && minAge > profile.maxFreshAgeTicks;
  const isContradicted = summary.hasContradiction;
  const hasHighPriorHabit = memory.gamesPlayed >= 2 && memory.sectorBeliefs[topPriorSector] >= 0.36;

  // Estimate local force balance purely from own garrison + reserve vs decayed observed threat.
  const ownAvailable =
    ownForce.sectorGarrisons[primarySector] + ownForce.reserveStrength * 0.65;
  const threatRatio =
    maxDecayedThreat > 0 ? maxDecayedThreat / Math.max(1, ownAvailable) : 0;
  const forceAdvantage =
    ownAvailable > 0 ? (ownAvailable - maxDecayedThreat) / Math.max(1, ownAvailable) : -1;

  // Bait / feint suspicion cues strictly derived from delivered observations + memory.
  const flankSmallUnengaged = primaryAssessment.isSmallUnengagedFlank;
  const baitRisk = clamp01(
    (flankSmallUnengaged ? 0.45 : 0.05) +
      memory.baitSuspicion * 0.55 * profile.deceptionSkepticism * 0.75 +
      (isStale ? 0.25 : 0) +
      (isContradicted ? 0.20 : 0),
  );
  const feintRisk = clamp01(
    (flankSmallUnengaged ? 0.38 : 0.05) +
      memory.feintSuspicion * 0.65 * profile.deceptionSkepticism * 0.75,
  );
  const suspectedBaitOrFeint =
    flankSmallUnengaged && (baitRisk >= 0.52 || feintRisk >= 0.52);

  // Compute raw scores for all 7 actions under identical rules.
  const raw: Record<ThinkingAction, number> = {
    scout: profile.actionBias.scout,
    feint: profile.actionBias.feint,
    probe: profile.actionBias.probe,
    screen: profile.actionBias.screen,
    reserve: profile.actionBias.reserve,
    coordinated_attack: profile.actionBias.coordinated_attack,
    withdraw: profile.actionBias.withdraw,
  };

  // 1) SCOUT: favored by missing, stale, contradicted, or low-confidence reports.
  if (isMissing) raw.scout += 1.15;
  if (isStale) raw.scout += 0.95;
  if (isContradicted) raw.scout += 0.85 * profile.contradictionPenalty;
  if (maxEffConf < 0.45) raw.scout += 0.45;
  raw.scout += memory.beliefEntropy * 0.35;

  // 2) RESERVE: favored when keeping flexibility against uncertainty, suspected bait, or strong habit anticipation.
  if (isMissing) raw.reserve += 0.65;
  if (isStale) raw.reserve += 0.50;
  if (isContradicted) raw.reserve += 0.55 * profile.contradictionPenalty;
  if (suspectedBaitOrFeint) raw.reserve += 0.95;
  if (ownForce.reserveStrength / Math.max(1, ownForce.totalStrength) >= 0.28) {
    raw.reserve += 0.30;
  }
  if (hasHighPriorHabit && isMissing) {
    raw.reserve += 0.40 * profile.memoryWeight;
  }

  // 3) SCREEN: favored when facing advancing threat on flank, habit anticipation, or suspected feint.
  if (primaryAssessment.obsCount > 0 && !isStale) raw.screen += 0.45;
  if (suspectedBaitOrFeint) raw.screen += 0.80;
  if (hasHighPriorHabit) raw.screen += 0.65 * profile.memoryWeight * memory.sectorBeliefs[topPriorSector];
  if (threatRatio >= 0.85 && threatRatio <= 1.5) raw.screen += 0.45;
  if (primarySector === 'rear' && primaryAssessment.obsCount > 0) raw.screen += 0.40;

  // 4) PROBE: favored on moderate-confidence unengaged contact to test resistance safely.
  if (primaryAssessment.obsCount > 0 && !primaryAssessment.hasEngagedContact && !isStale) {
    raw.probe += 0.95 + (1 - Math.abs(maxEffConf - 0.55)) * 0.50;
  }
  if (isContradicted) raw.probe += 0.25;
  if (suspectedBaitOrFeint) raw.probe -= 0.45 * profile.deceptionSkepticism;
  if (ownForce.readiness >= 0.55) raw.probe += 0.25;

  // 5) FEINT: favored when opponent has a learned habit we can draw off, and readiness is solid.
  if (hasHighPriorHabit && ownForce.readiness >= 0.60 && !isContradicted) {
    raw.feint += 0.70 * profile.memoryWeight;
  }
  if (primaryAssessment.obsCount > 0 && maxEffConf >= 0.35 && maxEffConf <= 0.78 && !isStale) {
    raw.feint += 0.35;
  }
  if (ownForce.attritionRatio > 0.45) raw.feint -= 0.55;

  // 6) COORDINATED_ATTACK: requires fresh, high-confidence, uncontradicted opening & readiness.
  if (!isMissing && !isStale && maxEffConf >= profile.attackConfidenceThreshold) {
    raw.coordinated_attack += 1.05 + (maxEffConf - profile.attackConfidenceThreshold) * 1.4;
    if (primaryAssessment.hasEngagedContact) raw.coordinated_attack += 0.40;
    if (forceAdvantage > 0) raw.coordinated_attack += 0.35 * Math.min(1, forceAdvantage);
  } else {
    raw.coordinated_attack -= 0.55;
  }
  if (isStale) raw.coordinated_attack -= 0.85;
  if (isContradicted) raw.coordinated_attack -= 0.90 * profile.contradictionPenalty;
  if (suspectedBaitOrFeint) raw.coordinated_attack -= 1.15 * profile.deceptionSkepticism;
  if (ownForce.readiness < 0.55) raw.coordinated_attack -= 0.65;
  if (ownForce.attritionRatio >= profile.withdrawAttritionThreshold) {
    raw.coordinated_attack -= 0.70;
  }

  // 7) WITHDRAW: favored when own attrition exceeds threshold or observed threat strongly overmatches.
  if (ownForce.attritionRatio >= profile.withdrawAttritionThreshold) {
    raw.withdraw += 1.35 + (ownForce.attritionRatio - profile.withdrawAttritionThreshold) * 2.4;
  }
  if (!isStale && threatRatio >= 1.35 && maxEffConf >= 0.45) {
    raw.withdraw += 0.75 + Math.min(0.8, (threatRatio - 1.35) * 0.65);
  }
  if (ownForce.readiness < 0.35) raw.withdraw += 0.55;
  if (isMissing && ownForce.attritionRatio < 0.25) raw.withdraw -= 0.45;

  // Deterministic optional tie-break jitter via SeededRng (never Math.random).
  if (profile.tieBreakNoise > 0 && seed !== undefined) {
    const rng = new SeededRng(seed ^ (currentTick * 2654435761));
    for (const act of THINKING_ACTIONS) {
      raw[act] += (rng.next() - 0.5) * profile.tieBreakNoise;
    }
  }

  const scores = {} as Record<ThinkingAction, number>;
  let chosenAction: ThinkingAction = 'reserve';
  let bestScore = -Infinity;
  for (const act of THINKING_ACTIONS) {
    const rounded = round6(raw[act]);
    scores[act] = rounded;
    if (rounded > bestScore) {
      bestScore = rounded;
      chosenAction = act;
    }
  }

  // Determine lawful target sector + transparent reason code.
  let targetSector: SectorId = primarySector;
  let reasonCode: DecisionTrace['reasonCode'] = 'reserve_wait_for_clarity';

  if (chosenAction === 'withdraw') {
    targetSector = 'rear';
    reasonCode = 'withdraw_attrition_or_overmatch';
  } else if (chosenAction === 'feint') {
    targetSector = hasHighPriorHabit ? oppositeFlank(topPriorSector) : oppositeFlank(primarySector);
    reasonCode = 'feint_exploit_habit';
  } else if (suspectedBaitOrFeint && (chosenAction === 'reserve' || chosenAction === 'screen')) {
    targetSector = hasHighPriorHabit ? topPriorSector : oppositeFlank(primarySector);
    reasonCode = 'ignore_bait_hold_or_counter';
  } else if (chosenAction === 'screen') {
    targetSector = hasHighPriorHabit && isMissing ? topPriorSector : primarySector;
    reasonCode = suspectedBaitOrFeint ? 'screen_suspected_feint_or_flank' : 'ignore_bait_hold_or_counter';
  } else if (chosenAction === 'scout') {
    targetSector = isContradicted
      ? (summary.contradictedSectors[0] ?? primarySector)
      : primarySector;
    reasonCode = isContradicted ? 'scout_contradicted_reports' : 'scout_missing_or_stale';
  } else if (chosenAction === 'coordinated_attack') {
    targetSector = primarySector;
    reasonCode = 'coordinated_attack_verified_opening';
  } else if (chosenAction === 'probe') {
    targetSector = primarySector;
    reasonCode = 'probe_uncertain_contact';
  } else {
    targetSector = hasHighPriorHabit ? topPriorSector : primarySector;
    reasonCode = suspectedBaitOrFeint ? 'ignore_bait_hold_or_counter' : 'reserve_wait_for_clarity';
  }

  const confidence = round6(
    clamp01(
      isMissing
        ? Math.max(0.15, memory.sectorBeliefs[targetSector] * 0.6)
        : maxEffConf * (isContradicted ? 0.6 : 1.0),
    ),
  );

  const digest = computeDecisionDigest(
    currentTick,
    profile.id,
    chosenAction,
    targetSector,
    reasonCode,
    scores,
  );

  return {
    tick: currentTick,
    profileId: profile.id,
    chosenAction,
    targetSector,
    reasonCode,
    scores,
    confidence,
    beliefEntropy: memory.beliefEntropy,
    observationsUsed: summary.acceptedCount,
    latestAgeTicks: minAge,
    contradictionDetected: isContradicted,
    feintSuspicion: memory.feintSuspicion,
    baitSuspicion: memory.baitSuspicion,
    digest,
  };
}
