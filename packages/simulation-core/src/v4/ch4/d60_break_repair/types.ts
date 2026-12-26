/**
 * Neon #164 Delivery 60 — "Break and repair the integrated game"
 * Strictly additive types and seed-partition guard (128,000,000 - 128,999,999).
 * ZERO process.env flags.
 */

export const D60_BASE_COMMIT = '4597e50fd4ec96760b9542f9d4e8843af0b31740';

export const D60_SEED_MIN = 128_000_000;
export const D60_SEED_DEV_MAX = 128_849_999;
export const D60_SEED_SEALED_MIN = 128_850_000;
export const D60_SEED_MAX = 128_999_999;

export type D60SeedSplit = 'dev' | 'sealed';

export function assertD60Seed(seed: number, split?: D60SeedSplit): void {
  if (!Number.isSafeInteger(seed)) {
    throw new RangeError(`D60 seed must be a safe integer, got ${String(seed)}`);
  }
  if (seed >= 67_000_000 && seed <= 69_999_999) {
    throw new RangeError(`D60 seed ${seed} trespasses Astra reserved range (67M-69.99M)`);
  }
  if (seed < D60_SEED_MIN || seed > D60_SEED_MAX) {
    throw new RangeError(
      `D60 seed ${seed} outside allowed range [${D60_SEED_MIN}, ${D60_SEED_MAX}]`,
    );
  }
  if (split === 'dev' && seed > D60_SEED_DEV_MAX) {
    throw new RangeError(
      `D60 dev seed ${seed} outside dev split [${D60_SEED_MIN}, ${D60_SEED_DEV_MAX}]`,
    );
  }
  if (split === 'sealed' && seed < D60_SEED_SEALED_MIN) {
    throw new RangeError(
      `D60 sealed seed ${seed} outside sealed split [${D60_SEED_SEALED_MIN}, ${D60_SEED_MAX}]`,
    );
  }
}

export type FeaturedEncounterId = 'bridge_relief' | 'ridge_hold' | 'modern_pulse_asymmetry';

export interface FeaturedEncounterResult {
  id: FeaturedEncounterId;
  name: string;
  seed: number;
  agentCount: number;
  ticksRun: number;
  validSchema: boolean;
  launchMs: number;
  simMs: number;
  digest: string;
  stateHash: string;
  allFinite: boolean;
  conservationOk: boolean;
  aliveSide0: number;
  aliveSide1: number;
  notes: string;
}

export interface WorkerParityResult {
  scenarioId: string;
  seed: number;
  splitTick: number;
  totalTicks: number;
  localDigest: string;
  workerDigest: string;
  localHash: string;
  workerHash: string;
  digestMatch: boolean;
  hashMatch: boolean;
  jsonBytes: number;
  serializeMs: number;
  deserializeMs: number;
  structuredCloneMs: number;
}

export interface OldSaveCompatResult {
  rawLegacyRejectedByCore: boolean;
  coreRejectionCode: string;
  coreRejectionReason: string;
  repairedByMigration: boolean;
  migrationNotes: string[];
  restoredTick: number;
  postRestoreDigestMatch: boolean;
  baselineDigest: string;
  repairedDigest: string;
}

export interface CampaignSaveResult {
  operationId: string;
  stagesExecuted: number;
  checkpointBytes: number;
  saveDigest: string;
  reloadedDigest: string;
  roundTripMatch: boolean;
  carryoverAliveRatio: number;
  carryoverAmmoRatio: number;
}

export interface StressRunMetrics {
  label: string;
  seed: number;
  agentCount: number;
  ticks: number;
  launchMs: number;
  totalSimMs: number;
  avgFrameMs: number;
  p50FrameMs: number;
  p95FrameMs: number;
  maxFrameMs: number;
  slowestTick: number;
  slowestDecisionMs: number;
  heapBeforeMB: number;
  heapAfterMB: number;
  heapDeltaMB: number;
  rssMB: number;
  allFinite: boolean;
  conservationOk: boolean;
  outOfBoundsAgents: number;
  maxStepDisplacement: number;
  digest: string;
  stateHash: string;
  failures: string[];
}

export type FailureModeId =
  | 'timeout'
  | 'failed_objective'
  | 'bad_order'
  | 'captured_supplies'
  | 'finite_ammo'
  | 'lost_officer'
  | 'post_abandoned_for_help';

export interface FailureModeProbeResult {
  id: FailureModeId;
  name: string;
  seed: number;
  exercised: boolean;
  failureDetected: boolean;
  handledSafely: boolean;
  repairedOrGuarded: boolean;
  evidence: string;
  durationMs: number;
}

export interface RepairVerificationResult {
  findingId: string;
  title: string;
  severity: 'high' | 'medium' | 'low';
  beforeStatus: 'FAIL' | 'PASS';
  beforeEvidence: string;
  repairHelper: string;
  afterStatus: 'FAIL' | 'PASS';
  afterEvidence: string;
  additiveOnly: true;
}

export interface D60HarnessReport {
  delivery: 'neon-164-d60';
  baseCommit: string;
  timestampIso: string;
  seedRangeUsed: {
    devMin: number;
    devMax: number;
    sealedMin: number;
    sealedMax: number;
    seedsUsed: number[];
  };
  featuredEncounters: FeaturedEncounterResult[];
  campaignSave: CampaignSaveResult;
  workerParity: WorkerParityResult[];
  oldSaveCompat: OldSaveCompatResult;
  stressBenchmarks: StressRunMetrics[];
  failureModes: FailureModeProbeResult[];
  repairs: RepairVerificationResult[];
  untestedCases: string[];
  openGaps: string[];
  overallPassed: boolean;
}
