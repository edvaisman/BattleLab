export const D73_SEED_MIN = 141_000_000;
export const D73_SEED_MAX = 141_999_999;
export const D73_DEV_MAX = 141_849_999;
export const D73_SEALED_MIN = 141_850_000;

export const D73_THEATERS = [
  'open_plains',
  'river_crossing',
  'hilltop_fortress',
] as const;

export type D73Theater = (typeof D73_THEATERS)[number];
export type D73SeedSplit = 'dev' | 'sealed';

export interface D73LatencyStats {
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface D73MemorySample {
  tick: number;
  heapUsedBytes: number;
  rssBytes: number;
  aliveTotal: number;
  deathsTotal: number;
  conservationViolations: number;
  nonFiniteCount: number;
  outOfBoundsCount: number;
}

export interface D73MemoryStats {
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
  samples: D73MemorySample[];
}

export interface D73SoakOptions {
  theater: D73Theater;
  agents: number;
  ticks: number;
  seed: number;
  sampleInterval?: number;
  recordHistory?: boolean;
  dt?: number;
}

export interface D73SoakResult {
  theater: D73Theater;
  agents: number;
  seed: number;
  seedSplit: D73SeedSplit;
  formationCount: number;
  ticksRequested: number;
  ticksCompleted: number;
  wallMs: number;
  msPerTick: number;
  latency: D73LatencyStats;
  memory: D73MemoryStats;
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

export interface D73WorkerFrame {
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
  dropped: number;
  inFlight: number;
}

export interface D73WorkerParityOptions {
  theater: D73Theater;
  agents: number;
  seed: number;
  ticks: number;
  checkpointTick: number;
  maxInFlightFrames?: number;
  digestInterval?: number;
}

export interface D73WorkerParityResult {
  theater: D73Theater;
  agents: number;
  seed: number;
  seedSplit: D73SeedSplit;
  ticks: number;
  checkpointTick: number;
  bitExactDigestMatch: boolean;
  bitExactHashMatch: boolean;
  checkpointRestoreDigestMatch: boolean;
  directFinalDigest: string;
  workerFinalDigest: string;
  directFinalHash: string;
  workerFinalHash: string;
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
