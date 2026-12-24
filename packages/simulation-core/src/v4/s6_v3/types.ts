export const D81_SEED_MIN = 149_000_000;
export const D81_SEED_MAX = 149_999_999;
export const D81_SEALED_MIN = 149_850_000;

export type D81SeedSplit = 'dev' | 'sealed';

export function classifyD81Seed(seed: number): D81SeedSplit {
  if (!Number.isInteger(seed) || seed < D81_SEED_MIN || seed > D81_SEED_MAX) {
    throw new RangeError(
      `D81 seed ${seed} outside allowed partition [${D81_SEED_MIN}, ${D81_SEED_MAX}]`,
    );
  }
  return seed >= D81_SEALED_MIN ? 'sealed' : 'dev';
}

export function assertD81Seed(seed: number, expected?: D81SeedSplit): void {
  const actual = classifyD81Seed(seed);
  if (expected && actual !== expected) {
    throw new RangeError(`D81 seed ${seed} belongs to '${actual}', expected '${expected}'`);
  }
}

export type D81ControllerMode =
  | 'rules'
  | 'mlp_refusal_v3'
  | 'adaptive_foresight_v2'
  | 'combined_v3';

export type D81TheaterId = 'v3_contested_ridge' | 'v3_mixed_crossing' | 'v4_supply_lines';

export const D81_STANDARD_ACTIONS = [
  'execute',
  'hold_position',
  'redeploy_flank',
  'fall_back_reform',
  'request_relief',
  'refuse_with_reason',
] as const;

export type D81StandardAction = (typeof D81_STANDARD_ACTIONS)[number];

export type D81ThreatAxis = 'west' | 'center' | 'east' | 'rear';

export interface D81RefusalCounts {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface D81ObjectiveControlPressure {
  controlTickDelta: number;
  localForceRatio: number;
  losingControl: boolean;
  favorableForceRatio: boolean;
  pressureScore: number;
}

export interface D81EpisodeMetrics {
  seed: number;
  split: D81SeedSplit;
  theater: D81TheaterId;
  mode: D81ControllerMode;
  ticksRun: number;
  winnerArmyId: number;
  outcome: 'win' | 'loss' | 'draw';
  side0Score: number;
  side1Score: number;
  scoreMargin: number;
  side0Losses: number;
  side1Losses: number;
  side0ControlTicks: number;
  side1ControlTicks: number;
  controlTickDelta: number;
  ordersProposed: number;
  ordersAccepted: number;
  ordersRefused: number;
  refusalCounts: D81RefusalCounts;
  refusalPrecision: number;
  refusalRecall: number;
  refusalF1: number;
  foresightReviews: number;
  meanTailWeight: number;
  tailActivationRate: number;
  tailSuppressedCount: number;
  conservationViolations: number;
  trueDeadMismatches: number;
  finalDigest: string;
  finalHash: string;
}

export interface D81GroupSummary {
  split: D81SeedSplit;
  theater: D81TheaterId | 'ALL';
  mode: D81ControllerMode;
  episodes: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  meanScoreMargin: number;
  meanSide0Losses: number;
  meanSide1Losses: number;
  meanSide0ControlTicks: number;
  meanSide1ControlTicks: number;
  meanControlTickDelta: number;
  ordersAccepted: number;
  ordersRefused: number;
  refusalCounts: D81RefusalCounts;
  refusalPrecision: number;
  refusalRecall: number;
  refusalF1: number;
  meanTailWeight: number;
  tailActivationRate: number;
  tailSuppressedRate: number;
  conservationViolations: number;
  trueDeadMismatches: number;
}

export interface D81ParityCheck {
  contestedRidgeSeed: number;
  tick: number;
  digest: string;
  stateHash: string;
  expectedDigest: string;
  expectedStateHash: string;
  exactMatch: boolean;
  disabledFlagParity: boolean;
  disabledDigestA: string;
  disabledDigestB: string;
}

export interface D81CalibrationStats {
  trainSeed: number;
  valSeed: number;
  epochs: number;
  trainSamples: number;
  valSamples: number;
  crossingShare: number;
  refuseShare: number;
  rawArgmaxValF1: number;
  calibratedThreshold: number;
  calibratedValF1: number;
  calibratedValPrecision: number;
  calibratedValRecall: number;
  valCrossingF1: number;
}

export interface D81Report {
  delivery: 81;
  baseCommit: string;
  seedPartition: { min: number; max: number; sealedMin: number };
  mlpCheckpointSha256: string;
  mlpParamCount: number;
  mlpRefuseThreshold: number;
  calibration: D81CalibrationStats;
  devSeeds: number[];
  sealedSeeds: number[];
  theaters: D81TheaterId[];
  ticksPerEpisode: number;
  summaries: D81GroupSummary[];
  parity: D81ParityCheck;
  episodes: D81EpisodeMetrics[];
}
