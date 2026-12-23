import type { ArmyId } from '@battlelab/scenario-schema';

export type SectorId = 'left' | 'center' | 'right' | 'rear';

export const SECTORS: readonly SectorId[] = ['left', 'center', 'right', 'rear'] as const;

export type OpponentAction =
  | 'hold_balanced'
  | 'commit_left'
  | 'commit_center'
  | 'commit_right'
  | 'reinforce_rear'
  | 'scout_confirm'
  | 'counter_push';

export type AdaptiveOutcomeKind =
  | 'diversion_works'
  | 'rational_punishment'
  | 'counter_response'
  | 'false_alarm'
  | 'never_saw_it'
  | 'response_too_late';

/**
 * Strictly public, uncertain report delivered to an army's command channel.
 * Contains ZERO enemy identity, ZERO labelled play names, ZERO private logs,
 * ZERO unplayed outcome scores, and ZERO future instructions.
 */
export interface DeliveredReport {
  readonly reportId: string;
  readonly observerGroupIndex: number;
  readonly observedTick: number;
  readonly receivedTick: number;
  readonly sector: SectorId;
  readonly x: number;
  readonly z: number;
  readonly spanEstimate: number;
  readonly engaged: boolean;
  readonly confidence: number;
}

/**
 * Adversarial private payload used ONLY by the shuffle-invariance audit.
 * The adaptive opponent never reads, hashes, or stores any field of this type.
 */
export interface PrivateContaminationPayload {
  hiddenEnemies: ReadonlyArray<{ id: string; x: number; z: number; strength: number }>;
  privatePlans: ReadonlyArray<string>;
  unseenRoutes: ReadonlyArray<{ id: string; waypoints: ReadonlyArray<readonly [number, number]> }>;
  unusedAlternativeScores: ReadonlyArray<{ action: string; score: number }>;
  futureInstructions: ReadonlyArray<{ tick: number; instruction: string }>;
  labelledPlayName?: string;
  privateGame1Logs?: ReadonlyArray<string>;
  unplayedOutcomeScores?: Record<string, number>;
}

export interface AdaptiveOpponentConfig {
  readonly enabled: boolean;
  /** Smoothing pseudo-count keeping priors away from degenerate 0/1 extremes. */
  readonly priorWeight: number;
  /** Exponential decay half-life (in simulation ticks) for delivered reports. */
  readonly reportDecayHalfLifeTicks: number;
  /** Minimum effective confidence required to commit decisively to a sector. */
  readonly minConfidenceForCommit: number;
  /** Maximum acceptable lag (observed->decision) before a response is classified too late. */
  readonly lateResponseThresholdTicks: number;
  /** Diversion suspicion threshold triggering refusal to chase an isolated low-span flank signal. */
  readonly diversionThreshold: number;
  /** Dampening factor applied to confidence when empirical false alarm rate rises. */
  readonly falseAlarmDampening: number;
  /** Maximum number of delivered reports kept in the bounded current-match buffer. */
  readonly maxBufferedReports: number;
}

export const DEFAULT_ADAPTIVE_OPPONENT_CONFIG: AdaptiveOpponentConfig = {
  enabled: true,
  priorWeight: 1.0,
  reportDecayHalfLifeTicks: 45,
  minConfidenceForCommit: 0.42,
  lateResponseThresholdTicks: 65,
  diversionThreshold: 0.35,
  falseAlarmDampening: 0.65,
  maxBufferedReports: 64,
};

export interface RematchBeliefState {
  readonly version: 1;
  readonly side: ArmyId;
  readonly matchIndex: number;
  readonly sectorPriors: Record<SectorId, number>;
  readonly diversionSuspicion: number;
  readonly falseAlarmRate: number;
  readonly observedReports: DeliveredReport[];
  readonly matchesCompleted: number;
  readonly lastUpdatedTick: number;
}

export interface DecisionExplanation {
  readonly chosenAction: OpponentAction;
  readonly targetSector: SectorId;
  readonly reasonCode:
    | 'no_delivered_reports'
    | 'response_too_late'
    | 'false_alarm_dampened'
    | 'diversion_punished'
    | 'counter_response_axis_shift'
    | 'commit_on_engaged_report'
    | 'scout_uncertain_report'
    | 'hold_prior_balance';
  readonly beliefSnapshot: Record<SectorId, number>;
  readonly diversionSuspicion: number;
  readonly falseAlarmRate: number;
  readonly reportsUsed: number;
  readonly latestReportTick: number | null;
  readonly stalenessTicks: number | null;
}

export interface DecisionRecord {
  readonly tick: number;
  readonly action: OpponentAction;
  readonly targetSector: SectorId;
  readonly explanation: DecisionExplanation;
  readonly thinkTimeUs: number;
  readonly expectedValue: number;
  readonly cheapRuleAction: OpponentAction;
}

export interface AdaptiveOpponentSnapshot {
  readonly version: 1;
  readonly side: ArmyId;
  readonly matchIndex: number;
  readonly sectorPriors: Record<SectorId, number>;
  readonly diversionSuspicion: number;
  readonly falseAlarmRate: number;
  readonly observedReports: DeliveredReport[];
  readonly matchesCompleted: number;
  readonly lastUpdatedTick: number;
}

export interface ScenarioRunSummary {
  readonly scenario: AdaptiveOutcomeKind;
  readonly seed: number;
  readonly simTicks: number;
  readonly deliveredReportCount: number;
  readonly adaptiveAction: OpponentAction;
  readonly cheapRuleAction: OpponentAction;
  readonly reasonCode: DecisionExplanation['reasonCode'];
  readonly adaptiveValue: number;
  readonly cheapRuleValue: number;
  readonly incrementalValue: number;
  readonly avgThinkTimeUs: number;
  readonly finalSimDigest: string;
  readonly planWasWrongAllowed: boolean;
}
