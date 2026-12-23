import type { ArmyId } from '@battlelab/scenario-schema';
import { sanitizeDeliveredReports } from './reportExtractor.js';
import {
  DEFAULT_ADAPTIVE_OPPONENT_CONFIG,
  SECTORS,
  type AdaptiveOpponentConfig,
  type AdaptiveOpponentSnapshot,
  type DecisionExplanation,
  type DecisionRecord,
  type DeliveredReport,
  type OpponentAction,
  type RematchBeliefState,
  type SectorId,
} from './types.js';

function round6(v: number): number {
  return Number(v.toFixed(6));
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function uniformPriors(): Record<SectorId, number> {
  return { left: 0.25, center: 0.25, right: 0.25, rear: 0.25 };
}

function normalizePriors(raw: Record<SectorId, number>): Record<SectorId, number> {
  let sum = 0;
  for (const s of SECTORS) {
    sum += Math.max(0, raw[s]);
  }
  if (sum <= 0) return uniformPriors();
  const out: Record<SectorId, number> = { left: 0, center: 0, right: 0, rear: 0 };
  for (const s of SECTORS) {
    out[s] = round6(Math.max(0, raw[s]) / sum);
  }
  return out;
}

function actionForSector(sector: SectorId): OpponentAction {
  switch (sector) {
    case 'left':
      return 'commit_left';
    case 'right':
      return 'commit_right';
    case 'rear':
      return 'reinforce_rear';
    case 'center':
    default:
      return 'commit_center';
  }
}

function oppositeSector(sector: SectorId): SectorId {
  if (sector === 'left') return 'right';
  if (sector === 'right') return 'left';
  if (sector === 'rear') return 'center';
  return 'center';
}

export function createInitialBeliefState(side: ArmyId): RematchBeliefState {
  return {
    version: 1,
    side,
    matchIndex: 0,
    sectorPriors: uniformPriors(),
    diversionSuspicion: 0,
    falseAlarmRate: 0,
    observedReports: [],
    matchesCompleted: 0,
    lastUpdatedTick: -1,
  };
}

export function cloneBeliefState(b: RematchBeliefState): RematchBeliefState {
  return {
    version: b.version,
    side: b.side,
    matchIndex: b.matchIndex,
    sectorPriors: {
      left: b.sectorPriors.left,
      center: b.sectorPriors.center,
      right: b.sectorPriors.right,
      rear: b.sectorPriors.rear,
    },
    diversionSuspicion: b.diversionSuspicion,
    falseAlarmRate: b.falseAlarmRate,
    observedReports: b.observedReports.map((r) => ({ ...r })),
    matchesCompleted: b.matchesCompleted,
    lastUpdatedTick: b.lastUpdatedTick,
  };
}

export function serializeBeliefSnapshot(b: RematchBeliefState): AdaptiveOpponentSnapshot {
  return cloneBeliefState(b);
}

export function restoreBeliefSnapshot(snap: AdaptiveOpponentSnapshot): RematchBeliefState {
  if (snap.version !== 1) {
    throw new Error(`Unsupported AdaptiveOpponentSnapshot version: ${String(snap.version)}`);
  }
  return cloneBeliefState({
    ...snap,
    sectorPriors: normalizePriors(snap.sectorPriors),
    diversionSuspicion: round6(clamp01(snap.diversionSuspicion)),
    falseAlarmRate: round6(clamp01(snap.falseAlarmRate)),
    observedReports: sanitizeDeliveredReports(snap.observedReports),
  });
}

/**
 * Incorporates a single legally delivered report into the opponent's belief state.
 * Deduplicates strictly by `reportId` and ignores future-dated reports.
 */
export function updateBeliefFromReport(
  belief: RematchBeliefState,
  report: DeliveredReport,
  currentTick: number,
  cfg: AdaptiveOpponentConfig = DEFAULT_ADAPTIVE_OPPONENT_CONFIG,
): RematchBeliefState {
  const sanitized = sanitizeDeliveredReports([report]);
  if (!sanitized.length) return belief;
  const r = sanitized[0];
  if (r.receivedTick > currentTick) return belief;
  if (belief.observedReports.some((existing) => existing.reportId === r.reportId)) {
    return belief;
  }

  const nextReports = [...belief.observedReports, r];
  if (nextReports.length > cfg.maxBufferedReports) {
    nextReports.splice(0, nextReports.length - cfg.maxBufferedReports);
  }

  return {
    ...belief,
    observedReports: nextReports,
    lastUpdatedTick: Math.max(belief.lastUpdatedTick, currentTick),
  };
}

/**
 * Builds rematch memory STRICTLY from the opponent's own delivered reports
 * observed during the completed match. Zero private logs, zero play labels,
 * zero unplayed outcome scores cross the match boundary.
 *
 * If a match produced zero delivered reports (`never_saw_it`), the priors
 * remain unchanged — mathematically preventing unseen-attack leakage.
 */
export function finalizeMatchIntoRematchMemory(
  belief: RematchBeliefState,
  cfg: AdaptiveOpponentConfig = DEFAULT_ADAPTIVE_OPPONENT_CONFIG,
): RematchBeliefState {
  const reports = belief.observedReports;
  if (!reports.length) {
    return {
      ...cloneBeliefState(belief),
      matchIndex: belief.matchIndex + 1,
      matchesCompleted: belief.matchesCompleted + 1,
      observedReports: [],
      lastUpdatedTick: -1,
    };
  }

  // Accumulate weighted sector evidence purely from delivered reports.
  const counts: Record<SectorId, number> = {
    left: belief.sectorPriors.left * cfg.priorWeight,
    center: belief.sectorPriors.center * cfg.priorWeight,
    right: belief.sectorPriors.right * cfg.priorWeight,
    rear: belief.sectorPriors.rear * cfg.priorWeight,
  };

  let engagedReports = 0;
  let unengagedSmallReports = 0;
  let axisSwitchEvidence = 0;

  for (let i = 0; i < reports.length; i++) {
    const r = reports[i];
    const weight = (r.engaged ? 1.5 : 0.45) * (0.5 + r.confidence);
    counts[r.sector] += weight;
    if (r.engaged) {
      engagedReports++;
    } else if (r.spanEstimate <= 12) {
      unengagedSmallReports++;
    }
    if (i > 0) {
      const prev = reports[i - 1];
      if (!prev.engaged && r.engaged && prev.sector !== r.sector) {
        axisSwitchEvidence += 1;
      }
    }
  }

  // Diversion suspicion increases strictly from observed (unengaged flank -> engaged elsewhere) sequences.
  const diversionSample =
    axisSwitchEvidence > 0
      ? clamp01(0.45 + 0.25 * axisSwitchEvidence)
      : unengagedSmallReports > 0 && engagedReports > 0
        ? 0.35
        : 0.05;
  const nextDiversionSuspicion = round6(
    clamp01(belief.diversionSuspicion * 0.45 + diversionSample * 0.55),
  );

  // False alarm rate increases when reports are unengaged & small with no engaged corroboration.
  const falseAlarmSample =
    reports.length > 0 && engagedReports === 0
      ? clamp01(unengagedSmallReports / reports.length)
      : engagedReports < unengagedSmallReports
        ? 0.35
        : 0.05;
  const nextFalseAlarmRate = round6(
    clamp01(belief.falseAlarmRate * 0.4 + falseAlarmSample * 0.6),
  );

  return {
    version: 1,
    side: belief.side,
    matchIndex: belief.matchIndex + 1,
    sectorPriors: normalizePriors(counts),
    diversionSuspicion: nextDiversionSuspicion,
    falseAlarmRate: nextFalseAlarmRate,
    observedReports: [],
    matchesCompleted: belief.matchesCompleted + 1,
    lastUpdatedTick: -1,
  };
}

/**
 * Cheap deterministic baseline rule: blindly chase the latest delivered report
 * if its observed age is <= 60 ticks; otherwise hold balanced.
 */
export function chooseCheapRuleAction(
  latestReport: DeliveredReport | null,
  currentTick: number,
): OpponentAction {
  if (!latestReport) return 'hold_balanced';
  const age = Math.max(0, currentTick - latestReport.observedTick);
  if (age <= 60) return actionForSector(latestReport.sector);
  return 'hold_balanced';
}

function computePosterior(
  belief: RematchBeliefState,
  currentTick: number,
  cfg: AdaptiveOpponentConfig,
): { posterior: Record<SectorId, number>; effectiveConfidence: number; latest: DeliveredReport | null } {
  const weights: Record<SectorId, number> = {
    left: belief.sectorPriors.left * cfg.priorWeight,
    center: belief.sectorPriors.center * cfg.priorWeight,
    right: belief.sectorPriors.right * cfg.priorWeight,
    rear: belief.sectorPriors.rear * cfg.priorWeight,
  };

  let latest: DeliveredReport | null = null;
  let maxEffectiveConf = 0;

  for (const r of belief.observedReports) {
    if (r.receivedTick > currentTick) continue;
    if (!latest || r.observedTick >= latest.observedTick) latest = r;
    const age = Math.max(0, currentTick - r.observedTick);
    const decay = Math.pow(0.5, age / Math.max(1, cfg.reportDecayHalfLifeTicks));
    const faDamp = r.engaged ? 1 : Math.max(0.15, 1 - belief.falseAlarmRate * cfg.falseAlarmDampening);
    const effConf = r.confidence * decay * faDamp;
    if (effConf > maxEffectiveConf) maxEffectiveConf = effConf;
    weights[r.sector] += effConf * (r.engaged ? 2.2 : 1.0);
  }

  return {
    posterior: normalizePriors(weights),
    effectiveConfidence: round6(clamp01(maxEffectiveConf)),
    latest,
  };
}

/**
 * Selects an adaptive action strictly from `belief` (priors + delivered reports).
 * Deterministic, zero RNG, zero private-state reads.
 */
export function chooseAdaptiveAction(
  belief: RematchBeliefState,
  currentTick: number,
  cfg: AdaptiveOpponentConfig = DEFAULT_ADAPTIVE_OPPONENT_CONFIG,
): DecisionRecord {
  const t0 = performance.now();
  const { posterior, effectiveConfidence, latest } = computePosterior(belief, currentTick, cfg);
  const cheapRuleAction = chooseCheapRuleAction(latest, currentTick);

  let chosenAction: OpponentAction = 'hold_balanced';
  let targetSector: SectorId = 'center';
  let reasonCode: DecisionExplanation['reasonCode'] = 'no_delivered_reports';
  let expectedValue = 0.0;

  if (!latest) {
    // Pick highest prior if rematch memory exists, otherwise balanced hold.
    const bestPrior = SECTORS.reduce((best, s) => (posterior[s] > posterior[best] ? s : best), 'center' as SectorId);
    if (belief.matchesCompleted > 0 && posterior[bestPrior] > 0.34) {
      chosenAction = actionForSector(bestPrior);
      targetSector = bestPrior;
      reasonCode = 'hold_prior_balance';
      expectedValue = round6(0.2 + (posterior[bestPrior] - 0.25) * 0.8);
    } else {
      chosenAction = 'hold_balanced';
      targetSector = 'center';
      reasonCode = 'no_delivered_reports';
      expectedValue = 0.0;
    }
  } else {
    const staleness = Math.max(0, currentTick - latest.observedTick);
    const hasAxisShift =
      belief.observedReports.length >= 2 &&
      latest.engaged &&
      belief.observedReports[belief.observedReports.length - 2].sector !== latest.sector;

    if (staleness > cfg.lateResponseThresholdTicks) {
      // Response would arrive too late: refuse futile chase, hold balanced.
      chosenAction = 'hold_balanced';
      targetSector = 'center';
      reasonCode = 'response_too_late';
      expectedValue = 0.15;
    } else if (
      !latest.engaged &&
      latest.spanEstimate <= 12 &&
      belief.diversionSuspicion >= cfg.diversionThreshold &&
      (latest.sector === 'left' || latest.sector === 'right')
    ) {
      // Rematch memory from prior delivered reports suggests diversion: punish opposite/center!
      targetSector = oppositeSector(latest.sector);
      chosenAction = 'counter_push';
      reasonCode = 'diversion_punished';
      expectedValue = round6(0.62 + belief.diversionSuspicion * 0.35);
    } else if (hasAxisShift) {
      targetSector = latest.sector;
      chosenAction = actionForSector(latest.sector);
      reasonCode = 'counter_response_axis_shift';
      expectedValue = round6(0.55 + effectiveConfidence * 0.4);
    } else if (!latest.engaged && (effectiveConfidence < cfg.minConfidenceForCommit || belief.falseAlarmRate >= 0.45)) {
      targetSector = latest.sector;
      chosenAction = 'scout_confirm';
      reasonCode = 'false_alarm_dampened';
      expectedValue = round6(0.35 + belief.falseAlarmRate * 0.25);
    } else if (effectiveConfidence >= cfg.minConfidenceForCommit) {
      targetSector = latest.sector;
      chosenAction = actionForSector(latest.sector);
      reasonCode = latest.engaged ? 'commit_on_engaged_report' : 'scout_uncertain_report';
      if (!latest.engaged) chosenAction = 'scout_confirm';
      expectedValue = round6(0.45 + effectiveConfidence * 0.5);
    } else {
      targetSector = latest.sector;
      chosenAction = 'scout_confirm';
      reasonCode = 'scout_uncertain_report';
      expectedValue = round6(0.25 + effectiveConfidence * 0.3);
    }
  }

  const thinkTimeUs = Number(((performance.now() - t0) * 1000).toFixed(3));
  const explanation: DecisionExplanation = {
    chosenAction,
    targetSector,
    reasonCode,
    beliefSnapshot: posterior,
    diversionSuspicion: belief.diversionSuspicion,
    falseAlarmRate: belief.falseAlarmRate,
    reportsUsed: belief.observedReports.length,
    latestReportTick: latest ? latest.observedTick : null,
    stalenessTicks: latest ? Math.max(0, currentTick - latest.observedTick) : null,
  };

  return {
    tick: currentTick,
    action: chosenAction,
    targetSector,
    explanation,
    thinkTimeUs,
    expectedValue,
    cheapRuleAction,
  };
}
