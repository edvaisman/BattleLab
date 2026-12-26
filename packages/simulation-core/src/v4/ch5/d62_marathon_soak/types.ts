export const D62_SEED_MIN = 130_000_000;
export const D62_SEED_MAX = 130_999_999;
export const D62_DEV_SEED_MAX = 130_849_999;
export const D62_SEALED_SEED_MIN = 130_850_000;

export function assertD62Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D62_SEED_MIN || seed > D62_SEED_MAX) {
    throw new RangeError(
      `D62 seed ${seed} out of allowed partition [${D62_SEED_MIN}, ${D62_SEED_MAX}]`,
    );
  }
}

export interface TickMemorySample {
  tick: number;
  heapUsedBytes: number;
  rssBytes: number;
  aliveTotal: number;
  casualtiesTotal: number;
  ammoRemaining: number;
  allFinite: boolean;
  outOfBoundsAgents: number;
  conservationOk: boolean;
  conservationViolationCount: number;
  conservationViolations: string[];
  digest: string;
}

export interface SlowestTickRecord {
  tick: number;
  ms: number;
}

export interface FrameLatencyStats {
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  slowestTicks: SlowestTickRecord[];
}

export interface MemoryProfile {
  gcExposed: boolean;
  heapUsedBeforeBytes: number;
  heapUsedMidBytes: number;
  heapUsedAfterBytes: number;
  heapUsedAfterGcBytes: number | null;
  heapDeltaBytes: number;
  heapDeltaAfterGcBytes: number | null;
  rssBeforeBytes: number;
  rssAfterBytes: number;
  rssPeakBytes: number;
  periodicSamples: TickMemorySample[];
}

export interface CombatOutcomeSummary {
  initialByArmy: Record<number, number>;
  aliveByArmy: Record<number, number>;
  casualtiesByArmy: Record<number, number>;
  totalInitial: number;
  totalAlive: number;
  totalCasualties: number;
  ammoInitial: number;
  ammoRemaining: number;
  ammoSpent: number;
  ammoDrainRatio: number;
  winnerArmyId: number;
  completedBeforeCap: boolean;
  completionTick: number | null;
}

export interface MarathonSoakReport {
  label: string;
  seed: number;
  seedTier: 'dev' | 'sealed';
  scenarioId: string;
  agentCount: number;
  formationCount: number;
  requestedTicks: number;
  completedTicks: number;
  wallMs: number;
  msPerTick: number;
  v4MovementEnabled: boolean;
  allFinite: boolean;
  outOfBoundsAgents: number;
  conservationOk: boolean;
  conservationViolationCount: number;
  firstConservationViolations: string[];
  finalDigest: string;
  finalStateHash: string;
  determinismChecked: boolean;
  determinismMatch: boolean | null;
  restoreRoundtripChecked: boolean;
  restoreRoundtripMatch: boolean | null;
  latency: FrameLatencyStats;
  memory: MemoryProfile;
  combat: CombatOutcomeSummary;
}

export interface RunMarathonSoakOptions {
  label: string;
  seed: number;
  ticks: number;
  scenario: import('@battlelab/scenario-schema').ScenarioV1;
  sampleInterval?: number;
  enableV4MovementLayer?: boolean;
  verifyDeterminism?: boolean;
  verifyRestoreRoundtrip?: boolean;
  stopOnWinner?: boolean;
}
