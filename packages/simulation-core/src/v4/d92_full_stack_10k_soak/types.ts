import type { D84Action, D84CommanderMemory, D84Sector } from './vendor/d84/types.js';
import type { D83StandardAction } from './vendor/d83Types.js';

export const D92_SEED_MIN = 160_000_000;
export const D92_SEED_MAX = 160_999_999;
export const D92_DEV_MAX = 160_849_999;
export const D92_SEALED_MIN = 160_850_000;

export const D92_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D92_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D92_THEATERS = [
  'open_plains',
  'river_crossing',
  'hilltop_fortress',
] as const;

export type D92Theater = (typeof D92_THEATERS)[number];
export type D92SeedSplit = 'dev' | 'sealed';

export const D92_NEURAL_OVERHEAD_BUDGET_MS = 0.5;

export interface D92LatencyStats {
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface D92MemorySample {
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

export interface D92MemoryStats {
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
  samples: D92MemorySample[];
}

export interface D92NeuralDecisionRecord {
  tick: number;
  armyId: 0 | 1;
  neuralAction: D84Action;
  targetSector: D84Sector;
  commitment: number;
  gateAction: D83StandardAction;
  refused: boolean;
  refuseProb: number;
  appliedStance: string;
  neuralMs: number;
  refusalMs: number;
  totalDecisionMs: number;
  fogLeakViolations: number;
}

export interface D92NeuralStats {
  commanderId: 'attention_memory_trained';
  commanderWeightDigest: string;
  commanderParamCount: number;
  refusalGateId: 'mlp_refusal_v4';
  refusalGateCheckpointSha256: string;
  refusalGateThreshold: number;
  refusalGateParamCount: number;
  decisionIntervalTicks: number;
  totalDecisions: number;
  refusalsTriggered: number;
  refusalRate: number;
  fogLeakViolationsTotal: number;
  decisionOverhead: D92LatencyStats;
  neuralLatency: D92LatencyStats;
  refusalLatency: D92LatencyStats;
  actionHistogram: Partial<Record<D84Action, number>>;
  gateActionHistogram: Partial<Record<D83StandardAction, number>>;
}

export interface D92StackState {
  seed: number;
  theater: D92Theater;
  maxTicks: number;
  decisionIntervalTicks: number;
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
}

export interface D92SoakOptions {
  theater: D92Theater;
  agents: number;
  ticks: number;
  seed: number;
  decisionIntervalTicks?: number;
  sampleInterval?: number;
  recordHistory?: boolean;
  dt?: number;
}

export interface D92SoakResult {
  theater: D92Theater;
  agents: number;
  seed: number;
  seedSplit: D92SeedSplit;
  formationCount: number;
  ticksRequested: number;
  ticksCompleted: number;
  wallMs: number;
  msPerTick: number;
  latency: D92LatencyStats;
  memory: D92MemoryStats;
  neural: D92NeuralStats;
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

export interface D92WorkerFrame {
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

export interface D92WorkerParityOptions {
  theater: D92Theater;
  agents: number;
  seed: number;
  ticks: number;
  checkpointTick: number;
  decisionIntervalTicks?: number;
  maxInFlightFrames?: number;
  digestInterval?: number;
}

export interface D92WorkerParityResult {
  theater: D92Theater;
  agents: number;
  seed: number;
  seedSplit: D92SeedSplit;
  ticks: number;
  checkpointTick: number;
  bitExactDigestMatch: boolean;
  bitExactHashMatch: boolean;
  checkpointRestoreDigestMatch: boolean;
  stackDecisionParityMatch: boolean;
  directFinalDigest: string;
  workerFinalDigest: string;
  directFinalHash: string;
  workerFinalHash: string;
  directTotalDecisions: number;
  workerTotalDecisions: number;
  directRefusalsTriggered: number;
  workerRefusalsTriggered: number;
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
