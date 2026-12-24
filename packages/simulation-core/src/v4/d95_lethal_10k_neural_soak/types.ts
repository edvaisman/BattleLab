import type { D84Action, D84CommanderMemory, D84Sector } from './vendor/d84/types.js';
import type { D83StandardAction } from './vendor/d83Types.js';

export const D95_SEED_MIN = 163_000_000;
export const D95_SEED_MAX = 163_999_999;
export const D95_DEV_MAX = 163_849_999;
export const D95_SEALED_MIN = 163_850_000;

export const D95_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D95_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D95_THEATERS = [
  'open_plains',
  'river_crossing',
  'hilltop_fortress',
] as const;

export type D95Theater = (typeof D95_THEATERS)[number];
export type D95SeedSplit = 'dev' | 'sealed';

export const D95_NEURAL_OVERHEAD_BUDGET_MS = 0.5;

export interface D95LethalStartProfile {
  /** Initial per-soldier stamina range [min, max]. */
  staminaMin: number;
  staminaMax: number;
  /** Initial formation cohesion override. */
  cohesion: number;
  /** Initial formation morale override (e.g. -8 for exhausted-but-not-yet-routed). */
  morale: number;
  /** Initial recentDeathsEma pressure so morale starts under heavy exchange strain. */
  recentDeathsEmaFactor: number;
  /** Distance (m) to pull back anchorX when a refusal fires to disengage lethal fire. */
  refusalPullbackMeters: number;
  /** Minimum baseline enemyPressure / flankExposure floor under lethal-start contact. */
  crossingPressureBonus: number;
  /** Initial opposing formation xOffset (closer = immediate lethal contact). */
  xOffsetMeters: number;
}

export const D95_DEFAULT_LETHAL_PROFILE: Record<D95Theater, D95LethalStartProfile> = {
  open_plains: {
    staminaMin: 0.14,
    staminaMax: 0.24,
    cohesion: 0.36,
    morale: -8.5,
    recentDeathsEmaFactor: 0.08,
    refusalPullbackMeters: 42,
    crossingPressureBonus: 0.28,
    xOffsetMeters: 22,
  },
  river_crossing: {
    staminaMin: 0.12,
    staminaMax: 0.22,
    cohesion: 0.34,
    morale: -9.0,
    recentDeathsEmaFactor: 0.09,
    refusalPullbackMeters: 46,
    crossingPressureBonus: 0.36,
    xOffsetMeters: 24,
  },
  hilltop_fortress: {
    staminaMin: 0.14,
    staminaMax: 0.24,
    cohesion: 0.35,
    morale: -8.5,
    recentDeathsEmaFactor: 0.085,
    refusalPullbackMeters: 44,
    crossingPressureBonus: 0.32,
    xOffsetMeters: 24,
  },
};

export interface D95LatencyStats {
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface D95MemorySample {
  tick: number;
  heapUsedBytes: number;
  rssBytes: number;
  aliveTotal: number;
  deathsTotal: number;
  conservationViolations: number;
  nonFiniteCount: number;
  outOfBoundsCount: number;
  fogLeakViolations: number;
}

export interface D95MemoryStats {
  gcExposed: boolean;
  heapUsedBeforeBytes: number;
  heapUsedAfterBytes: number;
  heapUsedAfterGcBytes: number | null;
  heapDeltaBytes: number;
  heapDeltaAfterGcBytes: number | null;
  heapGrowthSlopeMbPer100Ticks: number;
  rssBeforeBytes: number;
  rssAfterBytes: number;
  rssPeakBytes: number;
  rssGrowthSlopeMbPer100Ticks: number;
  samples: D95MemorySample[];
}

export interface D95RefusalEventRecord {
  tick: number;
  armyId: 0 | 1;
  neuralAction: D84Action;
  gateAction: D83StandardAction;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D95NeuralDecisionRecord {
  tick: number;
  armyId: 0 | 1;
  neuralAction: D84Action;
  targetSector: D84Sector;
  commitment: number;
  gateAction: D83StandardAction;
  refused: boolean;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
  neuralMs: number;
  refusalMs: number;
  totalDecisionMs: number;
  fogLeakViolations: number;
}

export interface D95NeuralStats {
  commanderId: 'attention_memory_trained';
  commanderWeightDigest: string;
  commanderParamCount: number;
  refusalGateId: 'mlp_refusal_v4';
  refusalGateCheckpointSha256: string;
  refusalGateThreshold: number;
  refusalGateParamCount: number;
  gateEnabled: boolean;
  decisionIntervalTicks: number;
  totalDecisions: number;
  refusalsTriggered: number;
  refusalRate: number;
  fogLeakViolationsTotal: number;
  decisionOverhead: D95LatencyStats;
  neuralLatency: D95LatencyStats;
  refusalLatency: D95LatencyStats;
  actionHistogram: Partial<Record<D84Action, number>>;
  gateActionHistogram: Partial<Record<D83StandardAction, number>>;
  refusalEvents: D95RefusalEventRecord[];
}

export interface D95StackState {
  seed: number;
  theater: D95Theater;
  maxTicks: number;
  decisionIntervalTicks: number;
  gateEnabled: boolean;
  refusalPullbackMeters: number;
  rngState: number;
  memories: [D84CommanderMemory, D84CommanderMemory];
  totalDecisions: number;
  refusalsTriggered: number;
  fogLeakViolationsTotal: number;
  lastReportTick: [number, number];
  lastReportedEnemySectorCounts: [
    Record<D84Sector, number>,
    Record<D84Sector, number>,
  ];
  actionHistogram: Partial<Record<D84Action, number>>;
  gateActionHistogram: Partial<Record<D83StandardAction, number>>;
  refusalEvents: D95RefusalEventRecord[];
}

export interface D95SoakOptions {
  theater: D95Theater;
  agents: number;
  ticks: number;
  seed: number;
  decisionIntervalTicks?: number;
  sampleInterval?: number;
  recordHistory?: boolean;
  dt?: number;
  /** Whether to run the matched un-gated control simulation for casualty delta. Defaults to true. */
  runControl?: boolean;
  /** Optional custom lethal-start profile override. */
  lethalProfile?: D95LethalStartProfile;
}

export interface D95SoakResult {
  theater: D95Theater;
  agents: number;
  seed: number;
  seedSplit: D95SeedSplit;
  formationCount: number;
  ticksRequested: number;
  ticksCompleted: number;
  wallMs: number;
  msPerTick: number;
  latency: D95LatencyStats;
  memory: D95MemoryStats;
  neural: D95NeuralStats;
  control: {
    executed: boolean;
    finalAlive: number;
    finalDeaths: number;
    finalDigest: string;
    soldiersSavedByRefusal: number;
    casualtyReductionPct: number;
  };
  conservation: {
    ok: boolean;
    totalViolationTicks: number;
    totalViolations: number;
    trueDeadMismatchTicks: number;
    finalAlive: number;
    finalDeaths: number;
    finalInitial: number;
    sampleViolations: string[];
  };
  spatial: {
    nonFiniteTotal: number;
    outOfBoundsTotal: number;
    halfW: number;
    halfD: number;
  };
  finalDigest: string;
  finalStateHash: string;
}

export interface D95WorkerFrame {
  serial: number;
  tick: number;
  agentCount: number;
  buffer: ArrayBuffer;
  bytes: number;
  digest: string;
  stateHash: string;
  aliveTotal: number;
  deathsTotal: number;
  winnerArmyId: number;
  totalDecisions: number;
  refusalsTriggered: number;
  fogLeakViolations: number;
  dropped: number;
  inFlight: number;
}

export interface D95WorkerParityOptions {
  theater: D95Theater;
  agents: number;
  seed: number;
  ticks: number;
  checkpointTick: number;
  decisionIntervalTicks?: number;
  maxInFlightFrames?: number;
  digestInterval?: number;
  lethalProfile?: D95LethalStartProfile;
}

export interface D95WorkerParityResult {
  theater: D95Theater;
  agents: number;
  seed: number;
  seedSplit: D95SeedSplit;
  ticks: number;
  checkpointTick: number;
  bitExactDigestMatch: boolean;
  bitExactHashMatch: boolean;
  checkpointRestoreDigestMatch: boolean;
  stackDecisionParityMatch: boolean;
  refusalEventParityMatch: boolean;
  directFinalDigest: string;
  workerFinalDigest: string;
  directFinalHash: string;
  workerFinalHash: string;
  directTotalDecisions: number;
  workerTotalDecisions: number;
  directRefusalsTriggered: number;
  workerRefusalsTriggered: number;
  directRefusalEventsCount: number;
  workerRefusalEventsCount: number;
  fogLeakViolationsTotal: number;
  perIntervalDigestsChecked: number;
  perIntervalMismatches: number;
  transferStats: {
    maxInFlightConfigured: number;
    maxInFlightObserved: number;
    framesSent: number;
    framesRecycled: number;
    framesDroppedBackpressure: number;
    maxFrameBytes: number;
    meanFrameBytes: number;
    totalBytesTransferred: number;
    snapshotCloneBytes: number;
    snapshotCloneMs: number;
    backpressureBounded: boolean;
  };
}
