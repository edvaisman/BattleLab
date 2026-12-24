/**
 * Types and seed guardrails for Neon #164 Delivery 53 ("Reliable learning").
 * Strictly additive module: zero process.env flags, zero edits to existing files.
 */

export const SEED_MIN = 121_000_000;
export const SEED_MAX = 121_999_999;
export const SEALED_START = 121_850_000;
export const DEV_SEED_MAX = SEALED_START - 1;

export type SeedPartition = 'dev' | 'sealed' | 'any';

/** Ensures every seed used by D53 stays inside Neon's assigned 121M band. */
export function assertSeedInRange(seed: number, partition: SeedPartition = 'dev'): number {
  if (!Number.isInteger(seed) || seed < SEED_MIN || seed > SEED_MAX) {
    throw new RangeError(
      `Seed ${seed} outside assigned Neon range [${SEED_MIN}, ${SEED_MAX}]`,
    );
  }
  if (partition === 'dev' && seed >= SEALED_START) {
    throw new RangeError(
      `Seed ${seed} falls in SEALED split [${SEALED_START}, ${SEED_MAX}]; dev/selection must stay in [${SEED_MIN}, ${DEV_SEED_MAX}]`,
    );
  }
  if (partition === 'sealed' && seed < SEALED_START) {
    throw new RangeError(
      `Seed ${seed} falls in dev split [${SEED_MIN}, ${DEV_SEED_MAX}]; expected SEALED [${SEALED_START}, ${SEED_MAX}]`,
    );
  }
  return seed;
}

export type DecisionCategory = 'voluntary' | 'forced' | 'rejected' | 'missed';

export type CreditBlockReason =
  | 'none'
  | 'forced_option'
  | 'order_rejected'
  | 'missed_opportunity'
  | 'early_event_before_instruction'
  | 'early_event_before_acceptance'
  | 'early_event_before_movement'
  | 'already_in_place'
  | 'duplicate_team_reward_deduped';

export type CreditAuditMode = 'strict' | 'legacy_timing_bug';

export interface OrderLifecycleRecord {
  readonly recordId: string;
  readonly seed: number;
  readonly side: 0 | 1;
  readonly slot: number;
  readonly unitId: string;
  readonly actionId: string;
  readonly optionCount: number;
  readonly instructionTick: number;
  readonly acceptanceTick: number | null;
  readonly movementStartTick: number | null;
  readonly arrivalTick: number | null;
  readonly outcomeTick: number;
  readonly accepted: boolean;
  readonly alreadyInPlace: boolean;
  readonly missedOpportunity: boolean;
  readonly rawReward: number;
  readonly teamRewardPoolId: string | null;
  readonly teamRewardMagnitude: number;
  readonly rejectionReason?: string;
}

export interface CreditAuditEntry {
  readonly recordId: string;
  readonly seed: number;
  readonly side: 0 | 1;
  readonly slot: number;
  readonly unitId: string;
  readonly actionId: string;
  readonly category: DecisionCategory;
  readonly eligibleForTraining: boolean;
  readonly rawReward: number;
  readonly creditedReward: number;
  readonly teamRewardShare: number;
  readonly leakedCredit: number;
  readonly blockedReasons: CreditBlockReason[];
  readonly causalChainValid: boolean;
  readonly timingMarginTicks: number | null;
}

export interface CategoryCounts {
  voluntary: number;
  forced: number;
  rejected: number;
  missed: number;
}

export interface CreditAuditSummary {
  readonly mode: CreditAuditMode;
  readonly totalRecords: number;
  readonly categories: CategoryCounts;
  readonly trainingEligibleCount: number;
  readonly blockedCounts: {
    earlyEvent: number;
    alreadyInPlace: number;
    duplicateTeamRewardDeduped: number;
    forcedOption: number;
    orderRejected: number;
    missedOpportunity: number;
  };
  readonly totalRawReward: number;
  readonly totalCreditedReward: number;
  readonly totalTeamRewardPoolSum: number;
  readonly totalTeamRewardAssigned: number;
  readonly entries: CreditAuditEntry[];
}

export interface TimingControlComparison {
  readonly seedCount: number;
  readonly strict: CreditAuditSummary;
  readonly legacyControl: CreditAuditSummary;
  readonly leakedCreditTotal: number;
  readonly earlyEventLeakedCredit: number;
  readonly alreadyInPlaceLeakedCredit: number;
  readonly duplicateTeamRewardLeakedCredit: number;
  readonly leakageRate: number;
  readonly earlyEventLeakCount: number;
  readonly alreadyInPlaceLeakCount: number;
  readonly duplicateTeamRewardLeakCount: number;
  readonly controlRestoredBugConfirmed: boolean;
}

export interface MemoryRecoveryCheck {
  readonly seed: number;
  readonly mode: string;
  readonly reviewTickBefore: number;
  readonly reviewTickAfter: number;
  readonly slotsChecked: number;
  readonly generalMemoryWidth: number;
  readonly commanderMemoryWidth: number;
  readonly roundTripStateExact: boolean;
  readonly maxMemoryDiff: number;
  readonly nextDecisionLogitsExact: boolean;
  readonly maxLogitDiff: number;
  readonly nextActionIndexExact: boolean;
  readonly corruptedStateRejected: boolean;
  readonly staleFingerprintRejected: boolean;
  readonly wrongWidthRejected: boolean;
}

export interface ObservationParityCheck {
  readonly seed: number;
  readonly slotsChecked: number;
  readonly contextDim: number;
  readonly groupDim: number;
  readonly planDim: number;
  readonly allFinite: boolean;
  readonly maxFeatureDiff: number;
  readonly maxLogitDiff: number;
  readonly maxMemoryDiff: number;
  readonly actionIndexMatch: boolean;
  readonly observationParityOk: boolean;
  readonly hiddenEnemyLeakFree: boolean;
  readonly forbiddenFieldLeakFree: boolean;
}

export interface TrainingSample {
  readonly sampleId: string;
  readonly seed: number;
  readonly side: 0 | 1;
  readonly slot: number;
  readonly unitId: string;
  readonly actionId: string;
  readonly instructionTick: number;
  readonly acceptanceTick: number;
  readonly movementStartTick: number;
  readonly outcomeTick: number;
  readonly optionCount: number;
  readonly targetReward: number;
  readonly teamRewardShare: number;
  readonly causalChainValid: true;
  readonly category: 'voluntary';
}

export interface TrainingDatasetSample {
  readonly version: 'd53-v1';
  readonly seedPartition: 'dev';
  readonly seedRange: [number, number];
  readonly seeds: number[];
  readonly totalInputRecords: number;
  readonly includedVoluntaryCount: number;
  readonly excludedCounts: {
    forced: number;
    rejected: number;
    missed: number;
    earlyEvent: number;
    alreadyInPlace: number;
  };
  readonly samples: TrainingSample[];
}

export interface ReplayableFailureCase {
  readonly caseId:
    | 'early_event_credit'
    | 'already_in_place_credit'
    | 'duplicated_team_reward'
    | 'memory_state_reset';
  readonly seed: number;
  readonly description: string;
  readonly records?: OrderLifecycleRecord[];
  readonly expectedStrictCredit?: number;
  readonly expectedLegacyCredit?: number;
  readonly expectedLeakage?: number;
  readonly memoryExpectation?: {
    expectedCorruptedRejected: true;
    expectedStaleFingerprintRejected: true;
  };
}
