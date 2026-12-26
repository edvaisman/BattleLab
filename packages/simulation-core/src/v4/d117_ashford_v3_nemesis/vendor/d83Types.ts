export const D83_SEED_MIN = 151_000_000;
export const D83_SEED_MAX = 151_999_999;
export const D83_SEALED_MIN = 151_850_000;

export type D83SeedSplit = 'dev' | 'sealed';

export function classifyD83Seed(seed: number): D83SeedSplit {
  if (!Number.isInteger(seed) || seed < D83_SEED_MIN || seed > D83_SEED_MAX) {
    throw new RangeError(
      `D83 seed ${seed} outside allowed partition [${D83_SEED_MIN}, ${D83_SEED_MAX}]`,
    );
  }
  return seed >= D83_SEALED_MIN ? 'sealed' : 'dev';
}

export function assertD83Seed(seed: number, expected?: D83SeedSplit): void {
  const actual = classifyD83Seed(seed);
  if (expected && actual !== expected) {
    throw new RangeError(`D83 seed ${seed} belongs to '${actual}', expected '${expected}'`);
  }
}

export type D83ControllerMode =
  | 'rules'
  | 'mlp_refusal_v4'
  | 'adaptive_foresight_v2'
  | 'combined_v4';

export type D83TheaterId = 'v3_contested_ridge' | 'v3_mixed_crossing' | 'v4_supply_lines';

export const D83_STANDARD_ACTIONS = [
  'execute',
  'hold_position',
  'redeploy_flank',
  'fall_back_reform',
  'request_relief',
  'refuse_with_reason',
] as const;

export type D83StandardAction = (typeof D83_STANDARD_ACTIONS)[number];

export type D83ThreatAxis = 'west' | 'center' | 'east' | 'rear';

export interface D83RefusalCounts {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface D83ObjectiveControlPressure {
  controlTickDelta: number;
  localForceRatio: number;
  losingControl: boolean;
  favorableForceRatio: boolean;
  pressureScore: number;
}

export interface D83EpisodeMetrics {
  seed: number;
  split: D83SeedSplit;
  theater: D83TheaterId;
  mode: D83ControllerMode;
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
  refusalCounts: D83RefusalCounts;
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

export interface D83GroupSummary {
  split: D83SeedSplit;
  theater: D83TheaterId | 'ALL';
  mode: D83ControllerMode;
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
  refusalCounts: D83RefusalCounts;
  refusalPrecision: number;
  refusalRecall: number;
  refusalF1: number;
  meanTailWeight: number;
  tailActivationRate: number;
  tailSuppressedRate: number;
  conservationViolations: number;
  trueDeadMismatches: number;
}

export interface D83ParityCheck {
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

export interface D83CalibrationStats {
  trainSeed: number;
  valSeed: number;
  epochs: number;
  trainSamples: number;
  valSamples: number;
  ridgeShare: number;
  crossingShare: number;
  supplyShare: number;
  refuseShare: number;
  rawArgmaxValF1: number;
  calibratedThreshold: number;
  calibratedValF1: number;
  calibratedValPrecision: number;
  calibratedValRecall: number;
  valRidgeF1: number;
  valCrossingF1: number;
  valSupplyF1: number;
  macroTheaterValF1: number;
}

export interface D83Report {
  delivery: 83;
  baseCommit: string;
  seedPartition: { min: number; max: number; sealedMin: number };
  mlpCheckpointSha256: string;
  mlpParamCount: number;
  mlpRefuseThreshold: number;
  calibration: D83CalibrationStats;
  devSeeds: number[];
  sealedSeeds: number[];
  theaters: D83TheaterId[];
  ticksPerEpisode: number;
  summaries: D83GroupSummary[];
  parity: D83ParityCheck;
  episodes: D83EpisodeMetrics[];
}
