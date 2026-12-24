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

export const D118_DELIVERY_ID = 'd118-crash-recovery-audit';
export const D118_CHECKPOINT_SCHEMA_VERSION = 1;

export const D118_SEED_MIN = 186_000_000;
export const D118_SEED_MAX = 186_999_999;
export const D118_SEALED_MIN = 186_850_000;
export const D118_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D118_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D118_DEFAULT_SEED = 186_000_001;
export const D118_INITIAL_BLUE_ROSTER = 1_500;
export const D118_INITIAL_ENEMY_PER_DAY = 1_500;
export const D118_TOTAL_BATTALION_SOLDIERS = D118_INITIAL_BLUE_ROSTER + D118_INITIAL_ENEMY_PER_DAY;
export const D118_EXPECTED_ATTENTION_V3_DIGEST = '92ebc3f5edb62f6b';
export const D118_MAX_CHECKPOINT_BYTES = 2_000_000;

export type D118SeedSplit = 'dev' | 'sealed';

export interface D118ControllerSnapshot {
  rngState: number;
  memories: [D84CommanderMemory, D84CommanderMemory];
  lastReportTick: [number, number];
  lastReportedEnemySectorCounts: [
    Record<D84Sector, number>,
    Record<D84Sector, number>,
  ];
}

export interface D118CampaignAccumulators {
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

export interface D118CampaignCheckpointPayload {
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
  controllerState: D118ControllerSnapshot;
  dayResults: D112DayResult[];
  refusalEventsSample: D112RefusalEvent[];
  rescueEventsSample: D112RescueEvent[];
  accumulators: D118CampaignAccumulators;
}

export interface D118CampaignCheckpoint extends D118CampaignCheckpointPayload {
  checksum: string;
}

export type D118CheckpointErrorCode =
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

export interface D118CheckpointValidationFailure {
  ok: false;
  code: D118CheckpointErrorCode;
  message: string;
  path?: string;
}

export interface D118CheckpointValidationSuccess {
  ok: true;
  checkpoint: D118CampaignCheckpoint;
}

export type D118CheckpointValidationResult =
  | D118CheckpointValidationSuccess
  | D118CheckpointValidationFailure;

export interface D118ComponentDigests {
  roster: string;
  supply: string;
  bridge: string;
  refusals: string;
  rescues: string;
  campaign: string;
}

export interface D118CampaignConfig {
  seed: number;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  initialBlueRoster?: number;
  enemyPerDay?: number;
  useStructuredCloneHandoff?: boolean;
  stopAfterDay?: 1 | 2 | 3;
  resumeFromCheckpoint?: D118CampaignCheckpoint | string;
}

export interface D118CampaignResult {
  seed: number;
  split: D118SeedSplit;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  schedule: D112SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  enemyPerDay: number;
  peakTotalSoldiersOnField: number;
  stoppedAfterDay: 1 | 2 | 3 | null;
  resumedFromDay: 1 | 2 | 3 | null;
  checkpoint: D118CampaignCheckpoint | null;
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
  digests: D118ComponentDigests;
  refusalEventsSample: D112RefusalEvent[];
  rescueEventsSample: D112RescueEvent[];
}

export interface D118ParityComparison {
  label: string;
  referenceDigests: D118ComponentDigests;
  candidateDigests: D118ComponentDigests;
  rosterMatch: boolean;
  supplyMatch: boolean;
  bridgeMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
  campaignMatch: boolean;
  bitExactMatch: boolean;
}

export interface D118FuzzCaseResult {
  id: string;
  category: string;
  inputKind: 'json_string' | 'object';
  rejected: boolean;
  errorCode: D118CheckpointErrorCode | null;
  errorMessage: string | null;
  uncaughtCrash: boolean;
}

export interface D118FuzzReport {
  totalCases: number;
  rejectedCount: number;
  silentAcceptCount: number;
  uncaughtCrashCount: number;
  byCategory: Record<string, { total: number; rejected: number }>;
  byErrorCode: Record<string, number>;
  failures: D118FuzzCaseResult[];
}

export interface D118AuditReport {
  delivery: string;
  baseCommit: string;
  seed: number;
  seedPartition: { min: number; max: number; sealedMin: number };
  scale: {
    initialBlueRoster: number;
    enemyPerDay: number;
    totalBattalionSoldiers: number;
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
    digests: D118ComponentDigests;
    veteranSurvivalPct: number;
    totalRefusals: number;
    totalRescues: number;
    totalBridgeDeadlockTicks: number;
    supplyDeliveryRatio: number;
    elapsedMs: number;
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
    afterDay1: D118ParityComparison & { checkpointBytes: number; checkpointChecksum: string };
    afterDay2: D118ParityComparison & { checkpointBytes: number; checkpointChecksum: string };
    afterDay3: D118ParityComparison & { checkpointBytes: number; checkpointChecksum: string };
  };
  structuredCloneParity: D118ParityComparison & {
    directElapsedMs: number;
    clonedElapsedMs: number;
  };
  fuzzing: D118FuzzReport;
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
