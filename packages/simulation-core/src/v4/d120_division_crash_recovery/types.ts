import type {
  D112BridgeState,
  D112DayResult,
  D112FriendlyOpsMode,
  D112OpponentMode,
  D112RefusalEvent,
  D112RescueEvent,
  D112RosterLedger,
  D112SeedSchedule,
  D112SupplyLedger,
} from '../d112_stochastic_division_stress/types.js';
import type { D84CommanderMemory, D84Sector } from '../d113_attention_memory_v3/types.js';

export const D120_DELIVERY_ID = 'd120-division-10k-crash-recovery';
export const D120_CHECKPOINT_SCHEMA_VERSION = 1;

export const D120_SEED_MIN = 188_000_000;
export const D120_SEED_MAX = 188_999_999;
export const D120_SEALED_MIN = 188_850_000;
export const D120_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D120_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D120_DEFAULT_SEED = 188_000_001;
export const D120_INITIAL_BLUE_ROSTER = 5_000;
export const D120_INITIAL_ENEMY_PER_DAY = 5_000;
export const D120_TOTAL_DIVISION_SOLDIERS = D120_INITIAL_BLUE_ROSTER + D120_INITIAL_ENEMY_PER_DAY;
export const D120_EXPECTED_ATTENTION_V3_DIGEST = '92ebc3f5edb62f6b';
export const D120_MAX_CHECKPOINT_BYTES = 4_000_000;

export type D120SeedSplit = 'dev' | 'sealed';

export interface D120ControllerSnapshot {
  rngState: number;
  memories: [D84CommanderMemory, D84CommanderMemory];
  lastReportTick: [number, number];
  lastReportedEnemySectorCounts: [
    Record<D84Sector, number>,
    Record<D84Sector, number>,
  ];
}

export interface D120CampaignAccumulators {
  totalTicks: number;
  totalDecisions: number;
  totalRefusals: number;
  totalDowns: number;
  totalRescues: number;
  totalEvacuations: number;
  totalBleedoutKia: number;
  maxRosterDrift: number;
  maxSupplyDrift: number;
  totalSimConservationViolations: number;
  totalTrueDeadViolations: number;
  totalNonFiniteViolations: number;
  totalOutOfBoundsViolations: number;
  totalFogLeakViolations: number;
  totalBridgeDeadlockTicks: number;
  peakTotalSoldiersOnField: number;
}

export interface D120CampaignCheckpointPayload {
  schemaVersion: number;
  delivery: string;
  seed: number;
  completedDay: 1 | 2 | 3;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  initialBlueRoster: number;
  enemyPerDay: number;
  scheduleDigest: string;
  commanderWeightDigest: string;
  refusalGateCheckpointSha256: string;
  roster: D112RosterLedger;
  bridge: D112BridgeState;
  supply: D112SupplyLedger;
  controllerState: D120ControllerSnapshot;
  dayResults: D112DayResult[];
  refusalEventsSample: D112RefusalEvent[];
  rescueEventsSample: D112RescueEvent[];
  accumulators: D120CampaignAccumulators;
}

export interface D120CampaignCheckpoint extends D120CampaignCheckpointPayload {
  checksum: string;
}

export type D120CheckpointErrorCode =
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_JSON'
  | 'INVALID_TYPE'
  | 'PROTO_POLLUTION'
  | 'MISSING_FIELD'
  | 'WRONG_SCHEMA_VERSION'
  | 'WRONG_DELIVERY'
  | 'INVALID_SEED'
  | 'INVALID_COMPLETED_DAY'
  | 'INVALID_MODE'
  | 'INVALID_ENUM'
  | 'INVALID_STRING'
  | 'INVALID_ARRAY_LENGTH'
  | 'NON_FINITE_NUMBER'
  | 'NEGATIVE_COUNT'
  | 'INVALID_RANGE'
  | 'CONSERVATION_VIOLATION'
  | 'WEIGHT_DIGEST_MISMATCH'
  | 'OUT_OF_SYNC_LEDGER'
  | 'CHECKSUM_MISMATCH';

export interface D120CheckpointValidationFailure {
  ok: false;
  code: D120CheckpointErrorCode;
  message: string;
  path?: string;
}

export interface D120CheckpointValidationSuccess {
  ok: true;
  checkpoint: D120CampaignCheckpoint;
}

export type D120CheckpointValidationResult =
  | D120CheckpointValidationSuccess
  | D120CheckpointValidationFailure;

export interface D120ComponentDigests {
  roster: string;
  supply: string;
  bridge: string;
  refusals: string;
  rescues: string;
  campaign: string;
}

export interface D120CampaignConfig {
  seed: number;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  initialBlueRoster?: number;
  enemyPerDay?: number;
  useStructuredCloneHandoff?: boolean;
  stopAfterDay?: 1 | 2 | 3;
  resumeFromCheckpoint?: D120CampaignCheckpoint | string;
}

export interface D120CampaignResult {
  seed: number;
  split: D120SeedSplit;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  schedule: D112SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  enemyPerDay: number;
  peakTotalSoldiersOnField: number;
  stoppedAfterDay: 1 | 2 | 3 | null;
  resumedFromDay: 1 | 2 | 3 | null;
  checkpoint: D120CampaignCheckpoint | null;
  days: D112DayResult[];
  finalRoster: D112RosterLedger;
  finalBridge: D112BridgeState;
  finalSupply: D112SupplyLedger;
  totalTicks: number;
  totalDecisions: number;
  totalRefusals: number;
  totalDowns: number;
  totalRescues: number;
  totalEvacuations: number;
  totalBleedoutKia: number;
  veteranSurvivalPct: number;
  supplyDeliveryRatio: number;
  maxRosterDrift: number;
  maxSupplyDrift: number;
  totalSimConservationViolations: number;
  totalTrueDeadViolations: number;
  totalNonFiniteViolations: number;
  totalOutOfBoundsViolations: number;
  totalFogLeakViolations: number;
  totalBridgeDeadlockTicks: number;
  bridgeRepairCompleted: boolean;
  elapsedMs: number;
  meanTickMs: number;
  p95TickMs: number;
  maxTickMs: number;
  peakRssBytes: number;
  peakRssMb: number;
  peakHeapUsedBytes: number;
  commanderWeightDigest: string;
  refusalGateCheckpointSha256: string;
  digests: D120ComponentDigests;
  refusalEventsSample: D112RefusalEvent[];
  rescueEventsSample: D112RescueEvent[];
}

export interface D120ParityComparison {
  label: string;
  referenceDigests: D120ComponentDigests;
  candidateDigests: D120ComponentDigests;
  rosterMatch: boolean;
  supplyMatch: boolean;
  bridgeMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
  campaignMatch: boolean;
  bitExactMatch: boolean;
}

export interface D120CheckpointDayAudit extends D120ParityComparison {
  checkpointBytes: number;
  checkpointChecksum: string;
  serializeMs: number;
  deserializeMs: number;
  firstHalfElapsedMs: number;
  resumedElapsedMs: number;
}

export interface D120FuzzCaseResult {
  id: string;
  category: string;
  inputKind: 'json_string' | 'object';
  rejected: boolean;
  errorCode: D120CheckpointErrorCode | null;
  errorMessage: string | null;
  uncaughtCrash: boolean;
}

export interface D120FuzzReport {
  totalCases: number;
  rejectedCount: number;
  silentAcceptCount: number;
  uncaughtCrashCount: number;
  byCategory: Record<string, { total: number; rejected: number }>;
  byErrorCode: Record<string, number>;
  failures: D120FuzzCaseResult[];
}

export interface D120AuditReport {
  delivery: string;
  baseCommit: string;
  seed: number;
  seedPartition: { min: number; max: number; sealedMin: number };
  scale: {
    initialBlueRoster: number;
    enemyPerDay: number;
    totalDivisionSoldiers: number;
    days: number;
    ticksPerDay: number;
    totalTicksPerCampaign: number;
  };
  stack: {
    commander: string;
    commanderWeightDigest: string;
    refusalGateCheckpointSha256: string;
    rescueEnabled: boolean;
    bridgeArbitrationEnabled: boolean;
  };
  uninterrupted: {
    digests: D120ComponentDigests;
    peakTotalSoldiersOnField: number;
    veteranSurvivalPct: number;
    totalRefusals: number;
    totalRescues: number;
    totalBridgeDeadlockTicks: number;
    supplyDeliveryRatio: number;
    elapsedMs: number;
    meanTickMs: number;
    p95TickMs: number;
    maxTickMs: number;
    peakRssMb: number;
    violations: {
      simConservation: number;
      trueDead: number;
      nonFinite: number;
      outOfBounds: number;
      fogLeak: number;
      maxRosterDrift: number;
      maxSupplyDrift: number;
    };
  };
  checkpointParity: {
    afterDay1: D120CheckpointDayAudit;
    afterDay2: D120CheckpointDayAudit;
    afterDay3: D120CheckpointDayAudit;
  };
  structuredCloneParity: D120ParityComparison & {
    directElapsedMs: number;
    clonedElapsedMs: number;
  };
  fuzzing: D120FuzzReport;
  totalViolations: {
    simConservation: number;
    trueDead: number;
    nonFinite: number;
    outOfBounds: number;
    fogLeak: number;
    maxRosterDrift: number;
    maxSupplyDrift: number;
  };
  allChecksPassed: boolean;
  peakRssBytes: number;
  peakRssMb: number;
  totalElapsedMs: number;
}
