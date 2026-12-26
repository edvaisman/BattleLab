/**
 * Neon #164 Delivery 55 ("Memory and foresight") — Types & Contracts.
 *
 * Strictly additive module under `packages/simulation-core/src/v4/ch3/d55_memory_foresight/`.
 * Zero `process.env` flags. Leaves all V2/V3/existing V4 behavior untouched.
 *
 * Information-boundary invariant:
 *   Every playable General/planner/memory/search function receives ONLY
 *   `LawfulReviewObservation` (own state + legally delivered, aged, noisy reports).
 *   `OfflineDiagnosticGroundTruth` exists strictly for post-hoc evaluation and
 *   can never be passed into any playable actor.
 */

import type { ArmyId } from '@battlelab/scenario-schema';

export const D55_MODULE_VERSION = 'd55-memory-foresight-v1' as const;

/** Canonical seed range assigned to Neon #164 Delivery 55. */
export const D55_SEED_MIN = 123_000_000;
export const D55_DEV_SEED_MAX = 123_849_999;
export const D55_SEALED_SEED_MIN = 123_850_000;
export const D55_SEED_MAX = 123_999_999;

export type SectorId = 'left' | 'center' | 'right' | 'rear';
export const SECTORS: readonly SectorId[] = ['left', 'center', 'right', 'rear'] as const;

export type CommanderRole = 'vanguard' | 'left_flank' | 'right_flank' | 'reserve';
export const COMMANDER_ROLES: readonly CommanderRole[] = [
  'vanguard',
  'left_flank',
  'right_flank',
  'reserve',
] as const;

export type CommanderPosture = 'hold' | 'screen' | 'commit' | 'scout' | 'reinforce' | 'reserve';

export type MemoryModelKind = 'recurrent_gru_lite' | 'attention_window';

export type ThreatHypothesisKind =
  | 'main_effort_left'
  | 'main_effort_center'
  | 'main_effort_right'
  | 'feint_left_push_right'
  | 'feint_right_push_left'
  | 'rear_infiltration'
  | 'hold_attrition';

export const THREAT_HYPOTHESES: readonly ThreatHypothesisKind[] = [
  'main_effort_left',
  'main_effort_center',
  'main_effort_right',
  'feint_left_push_right',
  'feint_right_push_left',
  'rear_infiltration',
  'hold_attrition',
] as const;

export type OpponentArchetype =
  | 'steady_flank_build'
  | 'feint_then_switch'
  | 'center_pressure'
  | 'delayed_probe'
  | 'pincer_stall_rear'; // Unseen held-out opponent archetype

export const DEV_OPPONENT_ARCHETYPES: readonly OpponentArchetype[] = [
  'steady_flank_build',
  'feint_then_switch',
  'center_pressure',
  'delayed_probe',
] as const;

export const UNSEEN_OPPONENT_ARCHETYPES: readonly OpponentArchetype[] = [
  'pincer_stall_rear',
] as const;

/**
 * Strictly public, legally delivered report from an observing friendly unit.
 * Contains ZERO enemy identities, ZERO ground-truth counts, ZERO future plans.
 */
export interface LawfulReport {
  readonly reportId: string;
  readonly observerGroupId: string;
  readonly observedTick: number;
  readonly receivedTick: number;
  readonly ageTicks: number;
  readonly sector: SectorId;
  readonly x: number;
  readonly z: number;
  readonly spanEstimate: number;
  readonly engaged: boolean;
  readonly confidence: number;
  readonly stale: boolean;
}

export interface OwnCommanderStatus {
  readonly commanderId: string;
  readonly role: CommanderRole;
  readonly sector: SectorId;
  readonly strengthRatio: number; // 0..1
  readonly cohesion: number; // 0..1
  readonly posture: CommanderPosture;
  readonly engaged: boolean;
  readonly ticksSinceOrder: number;
}

/**
 * The ONLY input a playable General/planner/memory/search may ever inspect.
 */
export interface LawfulReviewObservation {
  readonly tick: number;
  readonly reviewIndex: number;
  readonly side: ArmyId;
  readonly boardWidth: number;
  readonly boardDepth: number;
  readonly ownScoreProgress: number; // 0..1
  readonly ownCommanders: readonly OwnCommanderStatus[];
  readonly deliveredReports: readonly LawfulReport[];
  readonly objectiveSector: SectorId;
}

export interface CommanderDirective {
  readonly commanderId: string;
  readonly role: CommanderRole;
  readonly targetSector: SectorId;
  readonly posture: CommanderPosture;
  readonly priority: number; // 0..1
  readonly rationale: string;
}

export interface BeliefDistribution {
  readonly sectorThreat: Record<SectorId, number>; // normalized-ish 0..1 per sector
  readonly sectorMomentum: Record<SectorId, number>; // -1..+1 trend
  readonly sectorUncertainty: Record<SectorId, number>; // 0..1
  readonly hypothesisWeights: Record<ThreatHypothesisKind, number>; // sums to 1
  readonly activeThreatSector: SectorId;
  readonly developingThreatScore: number; // 0..1
  readonly staleReportCount: number;
  readonly freshReportCount: number;
  readonly stalenessWarning: boolean;
  readonly latestReportTick: number | null;
  readonly maxReportAgeTicks: number | null;
}

export interface RecurrentMemoryState {
  readonly kind: 'recurrent_gru_lite';
  readonly hiddenThreat: Record<SectorId, number>;
  readonly hiddenMomentum: Record<SectorId, number>;
  readonly uncertainty: Record<SectorId, number>;
  readonly lastSeenTick: Record<SectorId, number>;
  readonly totalUpdates: number;
  readonly lastReviewTick: number;
}

export interface AttentionReportToken {
  readonly tokenId: string;
  readonly reviewIndex: number;
  readonly observedTick: number;
  readonly receivedTick: number;
  readonly sector: SectorId;
  readonly spanNorm: number;
  readonly engaged: number;
  readonly confidence: number;
  readonly stale: boolean;
}

export interface AttentionMemoryState {
  readonly kind: 'attention_window';
  readonly windowSize: number;
  readonly tokens: readonly AttentionReportToken[];
  readonly lastAttentionWeights: readonly { tokenId: string; weight: number }[];
  readonly totalUpdates: number;
  readonly lastReviewTick: number;
}

export type MemoryState = RecurrentMemoryState | AttentionMemoryState;

export interface MemoryConfig {
  readonly kind: MemoryModelKind;
  readonly decayHalfLifeTicks: number; // exponential staleness decay
  readonly staleAgeThresholdTicks: number; // age at which report is flagged stale
  readonly attentionWindowSize: number; // W for attention model
  readonly attentionTemperature: number;
  readonly recurrentUpdateRate: number; // base GRU-lite update gate scale
}

export const DEFAULT_MEMORY_CONFIG: MemoryConfig = {
  kind: 'recurrent_gru_lite',
  decayHalfLifeTicks: 90,
  staleAgeThresholdTicks: 100,
  attentionWindowSize: 12,
  attentionTemperature: 0.75,
  recurrentUpdateRate: 0.58,
};

export type PlanTemplateId =
  | 'balanced_screen'
  | 'shift_left_commit'
  | 'shift_center_commit'
  | 'shift_right_commit'
  | 'counter_feint_left_to_right'
  | 'counter_feint_right_to_left'
  | 'rear_secure_and_hold'
  | 'probe_and_hedge';

export interface SearchBudget {
  readonly maxContinuations: 1 | 4 | 16;
  readonly timeLimitMs: number;
  readonly horizonReviews: number;
}

export interface PlausibleSituation {
  readonly index: number;
  readonly hypothesis: ThreatHypothesisKind;
  readonly weight: number;
  readonly sectorIntensity: Record<SectorId, number>;
  readonly delayedShiftTickOffset: number;
  readonly decoyRisk: number;
}

export interface CandidatePlanScore {
  readonly templateId: PlanTemplateId;
  readonly expectedValue: number;
  readonly worstCaseValue: number;
  readonly coordinationScore: number;
  readonly stalenessPenalty: number;
  readonly churnPenalty: number;
  readonly continuationsEvaluated: number;
}

export interface GeneralPlan {
  readonly reviewIndex: number;
  readonly tick: number;
  readonly modelKind: MemoryModelKind;
  readonly templateId: PlanTemplateId;
  readonly directives: readonly CommanderDirective[];
  readonly belief: BeliefDistribution;
  readonly searchBudget: SearchBudget;
  readonly continuationsEvaluated: number;
  readonly searchElapsedMs: number;
  readonly timedOut: boolean;
  readonly candidateScores: readonly CandidatePlanScore[];
  readonly rationale: string;
}

export interface ReviewDecisionRecord {
  readonly plan: GeneralPlan;
  readonly reportIdsUsed: readonly string[];
  readonly freshReports: number;
  readonly staleReports: number;
  readonly attentionWeights?: readonly { tokenId: string; weight: number }[];
}

/**
 * STRICTLY QUARANTINED offline ground-truth structure.
 * Used ONLY by post-hoc benchmark scoring and mistake/improvement diagnostics.
 * NEVER passed to any General, Memory, or Search function.
 */
export interface OfflineDiagnosticGroundTruth {
  readonly tick: number;
  readonly trueSectorPressure: Record<SectorId, number>;
  readonly truePrimarySector: SectorId;
  readonly trueHypothesis: ThreatHypothesisKind;
  readonly isFeintActive: boolean;
  readonly isUnseenOpponent: boolean;
}

export interface EpisodeSummary {
  readonly seed: number;
  readonly split: 'dev' | 'sealed';
  readonly archetype: OpponentArchetype;
  readonly modelKind: MemoryModelKind;
  readonly continuations: 1 | 4 | 16;
  readonly totalScore: number;
  readonly objectiveControlRate: number;
  readonly threatInterceptRate: number;
  readonly mistakeCount: number;
  readonly coordinationChurnRate: number;
  readonly staleOvercommitCount: number;
  readonly meanSearchMs: number;
  readonly p95SearchMs: number;
  readonly maxSearchMs: number;
  readonly timeoutCount: number;
  readonly reviewsCount: number;
  readonly trace: readonly {
    tick: number;
    reviewIndex: number;
    templateId: PlanTemplateId;
    activeThreatBelief: SectorId;
    truePrimarySector: SectorId;
    stepScore: number;
    oracleScore: number;
    regret: number;
    staleReports: number;
    freshReports: number;
    searchElapsedMs: number;
  }[];
}
