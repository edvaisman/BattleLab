import type { ArmyId, ScenarioV1, TacticalStance } from '@battlelab/scenario-schema';

/** Strict seed partition for V4 Build III Team 12 (Independent Opposition & Reliability). */
export const V4_S3_T12_SEED_MIN = 104_000_000;
export const V4_S3_T12_DEV_SEED_MAX = 104_849_999;
export const V4_S3_T12_SEALED_SEED_MIN = 104_850_000;
export const V4_S3_T12_SEED_MAX = 104_999_999;

export function assertTeam12Seed(seed: number, split?: 'dev' | 'sealed'): void {
  if (!Number.isSafeInteger(seed) || seed < V4_S3_T12_SEED_MIN || seed > V4_S3_T12_SEED_MAX) {
    throw new RangeError(
      `Seed ${seed} is outside Team 12 partition [${V4_S3_T12_SEED_MIN}, ${V4_S3_T12_SEED_MAX}]`,
    );
  }
  if (split === 'dev' && seed > V4_S3_T12_DEV_SEED_MAX) {
    throw new RangeError(
      `Seed ${seed} is outside Team 12 dev partition [${V4_S3_T12_SEED_MIN}, ${V4_S3_T12_DEV_SEED_MAX}]`,
    );
  }
  if (split === 'sealed' && seed < V4_S3_T12_SEALED_SEED_MIN) {
    throw new RangeError(
      `Seed ${seed} is outside Team 12 sealed partition [${V4_S3_T12_SEALED_SEED_MIN}, ${V4_S3_T12_SEED_MAX}]`,
    );
  }
}

export interface RedTeamProbeResult {
  id: string;
  name: string;
  category:
    | 'command_injection'
    | 'nan_infinity_guard'
    | 'bounds_teleport'
    | 'conservation'
    | 'rng_isolation';
  passed: boolean;
  details: string;
  evidence?: Record<string, number | string | boolean>;
}

export interface ConservationSummary {
  tick: number;
  ok: boolean;
  violations: string[];
  totalInitial: number;
  totalAlive: number;
  totalDeaths: number;
  totalAmmo: number;
  minHp: number;
  maxHpObserved: number;
  nonFiniteHpCount: number;
}

export interface ReliabilityCheckpointEnvelope {
  version: string;
  scenarioId: string;
  seed: number;
  tick: number;
  agentCount: number;
  checksum: string;
  payload: Record<string, unknown>;
}

export type CheckpointDeserializeResult =
  | { ok: true; envelope: ReliabilityCheckpointEnvelope }
  | { ok: false; code: 'INVALID_JSON' | 'BAD_SCHEMA' | 'BAD_VERSION' | 'MISSING_TICK' | 'CHECKSUM_MISMATCH' | 'BAD_TYPED_ARRAYS'; reason: string };

export interface CrashRecoveryProbeReport {
  seed: number;
  crashTick: number;
  totalTicks: number;
  baselineDigest: string;
  baselineHash: string;
  recoveredDigest: string;
  recoveredHash: string;
  exactMatch: boolean;
  corruptionsRejected: {
    truncatedJson: { rejected: boolean; code?: string };
    staleChecksum: { rejected: boolean; code?: string };
    badVersionTag: { rejected: boolean; code?: string };
    missingTickState: { rejected: boolean; code?: string };
  };
  checkpointBytes: number;
}

export interface LoadBenchmarkOptions {
  seed: number;
  ticks: number;
  armySizePerSide?: number;
  dt?: number;
}

export interface LoadBenchmarkResult {
  seed: number;
  agentCount: number;
  formationCount: number;
  ticks: number;
  wallMs: number;
  msPerTick: number;
  heapUsedBeforeBytes: number;
  heapUsedAfterBytes: number;
  heapDeltaBytes: number;
  digest: string;
  stateHash: string;
  allFinite: boolean;
  conservationOk: boolean;
  maxStepDisplacement: number;
  outOfBoundsAgents: number;
}

export type OppositionMode = 'baseline' | 'flanking';

export interface OppositionSideStats {
  armyId: ArmyId;
  initial: number;
  alive: number;
  casualties: number;
  kills: number;
  avgMorale: number;
  avgCohesion: number;
  routingFormations: number;
}

export interface OppositionSeedRun {
  seed: number;
  split: 'dev' | 'sealed';
  mode: OppositionMode;
  ticks: number;
  winnerArmyId: number;
  digest: string;
  side0: OppositionSideStats;
  side1: OppositionSideStats;
  /** Positive favors side 1 (the opposition attacker). */
  side1CasualtyAdvantage: number;
  side1OrdersIssued: number;
  stancesUsed: TacticalStance[];
}

export interface OppositionComparisonReport {
  split: 'dev' | 'sealed';
  seeds: number[];
  ticks: number;
  baseline: OppositionSeedRun[];
  flanking: OppositionSeedRun[];
  summary: {
    pairedCount: number;
    flankingMeanSide1Advantage: number;
    baselineMeanSide1Advantage: number;
    deltaAdvantage: number;
    flankingWinsSide1: number;
    baselineWinsSide1: number;
    meanSide1SurvivorsFlanking: number;
    meanSide1SurvivorsBaseline: number;
    zeroHiddenStateLeakage: true;
  };
}

export interface ScenarioFactoryOptions {
  seed: number;
  id?: string;
}

export type ReliabilityScenarioBuilder = (opts: ScenarioFactoryOptions) => ScenarioV1;
