export const D72_SEED_MIN = 140_000_000;
export const D72_SEED_MAX = 140_999_999;
export const D72_SEALED_MIN = 140_850_000;

export type D72SeedSplit = 'dev' | 'sealed';

export function classifyD72Seed(seed: number): D72SeedSplit {
  if (!Number.isInteger(seed) || seed < D72_SEED_MIN || seed > D72_SEED_MAX) {
    throw new RangeError(
      `D72 seed ${seed} outside allowed partition [${D72_SEED_MIN}, ${D72_SEED_MAX}]`,
    );
  }
  return seed >= D72_SEALED_MIN ? 'sealed' : 'dev';
}

export function assertD72Seed(seed: number, expected?: D72SeedSplit): void {
  const actual = classifyD72Seed(seed);
  if (expected && actual !== expected) {
    throw new RangeError(`D72 seed ${seed} belongs to '${actual}', expected '${expected}'`);
  }
}

export type D72ControllerMode = 'rules' | 'mlp_refusal' | 'adaptive_foresight' | 'combined';

export type D72TheaterId = 'v3_contested_ridge' | 'v3_mixed_crossing' | 'v4_supply_lines';

export const D72_STANDARD_ACTIONS = [
  'execute',
  'hold_position',
  'redeploy_flank',
  'fall_back_reform',
  'request_relief',
  'refuse_with_reason',
] as const;

export type D72StandardAction = (typeof D72_STANDARD_ACTIONS)[number];

export type D72ThreatAxis = 'west' | 'center' | 'east' | 'rear';

export interface D72RefusalCounts {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface D72EpisodeMetrics {
  seed: number;
  split: D72SeedSplit;
  theater: D72TheaterId;
  mode: D72ControllerMode;
  ticksRun: number;
  winnerArmyId: number;
  outcome: 'win' | 'loss' | 'draw';
  side0Score: number;
  side1Score: number;
  scoreMargin: number;
  side0Losses: number;
  side1Losses: number;
  ordersProposed: number;
  ordersAccepted: number;
  ordersRefused: number;
  refusalCounts: D72RefusalCounts;
  refusalPrecision: number;
  refusalRecall: number;
  refusalF1: number;
  foresightReviews: number;
  meanTailWeight: number;
  tailActivationRate: number;
  conservationViolations: number;
  trueDeadMismatches: number;
  finalDigest: string;
  finalHash: string;
}

export interface D72GroupSummary {
  split: D72SeedSplit;
  theater: D72TheaterId | 'ALL';
  mode: D72ControllerMode;
  episodes: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  meanScoreMargin: number;
  meanSide0Losses: number;
  meanSide1Losses: number;
  ordersAccepted: number;
  ordersRefused: number;
  refusalCounts: D72RefusalCounts;
  refusalPrecision: number;
  refusalRecall: number;
  refusalF1: number;
  meanTailWeight: number;
  tailActivationRate: number;
  conservationViolations: number;
  trueDeadMismatches: number;
}

export interface D72ParityCheck {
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

export interface D72Report {
  delivery: 72;
  baseCommit: string;
  seedPartition: { min: number; max: number; sealedMin: number };
  mlpCheckpointSha256: string;
  mlpParamCount: number;
  devSeeds: number[];
  sealedSeeds: number[];
  theaters: D72TheaterId[];
  ticksPerEpisode: number;
  summaries: D72GroupSummary[];
  parity: D72ParityCheck;
  episodes: D72EpisodeMetrics[];
}
