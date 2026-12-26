/**
 * Neon #164 Delivery 51 — "A thinking opponent"
 * Strictly additive module under v4/ch2/thinkingOpponent.
 * Zero process.env flags, zero Math.random, zero hidden-state access.
 */

export type SectorId = 'left' | 'center' | 'right' | 'rear';

export const SECTORS: readonly SectorId[] = ['left', 'center', 'right', 'rear'] as const;

export type ThinkingAction =
  | 'scout'
  | 'feint'
  | 'probe'
  | 'screen'
  | 'reserve'
  | 'coordinated_attack'
  | 'withdraw';

export const THINKING_ACTIONS: readonly ThinkingAction[] = [
  'scout',
  'feint',
  'probe',
  'screen',
  'reserve',
  'coordinated_attack',
  'withdraw',
] as const;

export type OpponentProfileId =
  | 'cautious_warden'
  | 'bold_opportunist'
  | 'fox_deceiver'
  | 'methodical_scout'
  | 'counterpunch_tactician';

export const OPPONENT_PROFILE_IDS: readonly OpponentProfileId[] = [
  'cautious_warden',
  'bold_opportunist',
  'fox_deceiver',
  'methodical_scout',
  'counterpunch_tactician',
] as const;

export type MovementTrend = 'advancing' | 'holding' | 'retreating' | 'lateral' | 'unknown';

/**
 * Strictly lawful observation delivered through the opponent's own sensing/reporting channel.
 * Contains NO ground-truth enemy identity, NO play/feint/bait labels, NO private plans,
 * and NO future information.
 */
export interface LegalObservation {
  readonly reportId: string;
  readonly sourceId: string;
  readonly observedTick: number;
  readonly receivedTick: number;
  readonly sector: SectorId;
  readonly estimatedStrength: number;
  readonly estimatedSpan: number;
  readonly engaged: boolean;
  readonly confidence: number;
  readonly movementTrend: MovementTrend;
}

/**
 * Lawful snapshot of the opponent's OWN forces and command readiness.
 */
export interface OwnForceState {
  readonly totalStrength: number;
  readonly reserveStrength: number;
  readonly readiness: number; // 0..1
  readonly attritionRatio: number; // 0..1
  readonly sectorGarrisons: Record<SectorId, number>;
  readonly activeScreenSectors: readonly SectorId[];
  readonly lastAction: ThinkingAction | null;
}

/**
 * Pure numeric tuning parameters differentiating opponent profiles under identical rules.
 */
export interface OpponentProfileConfig {
  readonly id: OpponentProfileId;
  readonly label: string;
  readonly actionBias: Record<ThinkingAction, number>;
  /** Half-life (ticks) controlling how fast delivered observations lose weight with age. */
  readonly observationHalfLifeTicks: number;
  /** Minimum decayed confidence before committing a coordinated_attack. */
  readonly attackConfidenceThreshold: number;
  /** Attrition ratio above which withdraw becomes strongly preferred. */
  readonly withdrawAttritionThreshold: number;
  /** Maximum acceptable observation age (ticks) before treating contact as stale. */
  readonly maxFreshAgeTicks: number;
  /** Sensitivity to repeated-play memory priors (0..2). */
  readonly memoryWeight: number;
  /** Sensitivity to bait/feint suspicion when ignoring uncorroborated signals (0..2). */
  readonly deceptionSkepticism: number;
  /** Penalty applied to commitment actions when reports contradict each other (0..2). */
  readonly contradictionPenalty: number;
  /** Small stochastic tie-break temperature (0 = pure argmax). Uses SeededRng only. */
  readonly tieBreakNoise: number;
}

export interface SourceReliability {
  readonly confirmations: number;
  readonly contradictions: number;
}

/**
 * Observed outcome summary of a single game constructed ONLY from the opponent's
 * own delivered observations and own-force engagement telemetry.
 */
export interface ObservableMatchSummary {
  readonly gameIndex: number;
  readonly deliveredObservations: readonly LegalObservation[];
  readonly primaryObservedSector: SectorId | null;
  /** Whether an early unengaged flank report was followed by an engaged push on another sector. */
  readonly observedAxisSwitch: boolean;
  /** Whether a weak isolated report failed to materialize into contact after scouting/probing. */
  readonly observedUnconfirmedBait: boolean;
  /** Sequence signature of delivered sector events, e.g. "left:unengaged->right:engaged". */
  readonly sequenceSignature: string;
  /** Confirmed source IDs whose reports aligned with subsequent contact. */
  readonly confirmedSources: readonly string[];
  /** Source IDs whose reports conflicted with subsequent corroborated contact. */
  readonly contradictedSources: readonly string[];
}

/**
 * Uncertain repeated-play memory maintained across games.
 * All distributions remain strictly bounded inside (0, 1) — never degenerate certainty.
 */
export interface OpponentMemory {
  readonly version: 1;
  readonly gamesPlayed: number;
  /** Smoothed Dirichlet-style pseudo-counts per sector. */
  readonly sectorPseudoCounts: Record<SectorId, number>;
  /** Posterior mean probability per sector. */
  readonly sectorBeliefs: Record<SectorId, number>;
  /** Normalized Shannon entropy of sectorBeliefs in [0, 1] (1 = max uncertainty). */
  readonly beliefEntropy: number;
  /** Beta(alpha, beta) parameters for feint probability on isolated flank demonstrations. */
  readonly feintAlpha: number;
  readonly feintBeta: number;
  readonly feintSuspicion: number;
  /** Beta(alpha, beta) parameters for bait/trap probability on weak uncorroborated contacts. */
  readonly baitAlpha: number;
  readonly baitBeta: number;
  readonly baitSuspicion: number;
  /** Bounded frequency table of observed sequence signatures. */
  readonly sequenceCounts: Record<string, number>;
  /** Per-observer reliability beliefs. */
  readonly sourceReliability: Record<string, SourceReliability>;
  /** Exponential forgetting factor applied per completed game (0 < f <= 1). */
  readonly forgettingFactor: number;
}

export interface SectorAssessment {
  readonly sector: SectorId;
  readonly obsCount: number;
  readonly decayedThreat: number;
  readonly effectiveConfidence: number;
  readonly latestObservedTick: number | null;
  readonly minAgeTicks: number | null;
  readonly maxLatencyTicks: number | null;
  readonly hasEngagedContact: boolean;
  readonly hasContradiction: boolean;
  readonly isSmallUnengagedFlank: boolean;
  readonly posteriorBelief: number;
}

export interface ObservationSummary {
  readonly acceptedCount: number;
  readonly droppedFutureCount: number;
  readonly droppedInvalidCount: number;
  readonly hasContradiction: boolean;
  readonly contradictedSectors: readonly SectorId[];
  readonly maxAgeTicks: number | null;
  readonly minAgeTicks: number | null;
  readonly meanConfidence: number;
  readonly sectors: Record<SectorId, SectorAssessment>;
}

export interface DecisionTrace {
  readonly tick: number;
  readonly profileId: OpponentProfileId;
  readonly chosenAction: ThinkingAction;
  readonly targetSector: SectorId;
  readonly reasonCode:
    | 'withdraw_attrition_or_overmatch'
    | 'coordinated_attack_verified_opening'
    | 'ignore_bait_hold_or_counter'
    | 'screen_suspected_feint_or_flank'
    | 'scout_missing_or_stale'
    | 'scout_contradicted_reports'
    | 'probe_uncertain_contact'
    | 'feint_exploit_habit'
    | 'reserve_wait_for_clarity';
  readonly scores: Record<ThinkingAction, number>;
  readonly confidence: number;
  readonly beliefEntropy: number;
  readonly observationsUsed: number;
  readonly latestAgeTicks: number | null;
  readonly contradictionDetected: boolean;
  readonly feintSuspicion: number;
  readonly baitSuspicion: number;
  readonly digest: string;
}

export type CounterfactualKind =
  | 'baseline'
  | 'report_missing'
  | 'report_late'
  | 'report_contradicted'
  | 'changed_hidden_enemy';

/**
 * Hidden-state ground truth kept strictly OUTSIDE the opponent planner.
 * Used only by the simulation harness and lawfulness/counterfactual audits.
 */
export interface HiddenGroundTruth {
  readonly actualEnemyMainSector: SectorId;
  readonly actualEnemyStrength: number;
  readonly actualIsFeint: boolean;
  readonly actualIsBait: boolean;
  readonly privatePlanNote: string;
}

export interface CounterfactualResult {
  readonly kind: CounterfactualKind;
  readonly decision: DecisionTrace;
  readonly groundTruthSector: SectorId;
  readonly matchesBaselineAction: boolean;
  readonly matchesBaselineTarget: boolean;
  readonly matchesBaselineDigest: boolean;
}
