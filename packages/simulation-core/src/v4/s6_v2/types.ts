export const D79_SEED_MIN = 147_000_000;
export const D79_SEED_MAX = 147_999_999;
export const D79_SEALED_MIN = 147_850_000;

export type D79SeedSplit = 'dev' | 'sealed';

export function classifyD79Seed(seed: number): D79SeedSplit {
  if (!Number.isInteger(seed) || seed < D79_SEED_MIN || seed > D79_SEED_MAX) {
    throw new RangeError(
      `D79 seed ${seed} outside allowed partition [${D79_SEED_MIN}, ${D79_SEED_MAX}]`,
    );
  }
  return seed >= D79_SEALED_MIN ? 'sealed' : 'dev';
}

export function assertD79Seed(seed: number, expected?: D79SeedSplit): void {
  const actual = classifyD79Seed(seed);
  if (expected && actual !== expected) {
    throw new RangeError(`D79 seed ${seed} belongs to '${actual}', expected '${expected}'`);
  }
}

export type D79ControllerMode =
  | 'rules'
  | 'mlp_refusal'
  | 'adaptive_foresight_v1'
  | 'adaptive_foresight_v2'
  | 'combined_v2';

export type D79TheaterId = 'v3_contested_ridge' | 'v3_mixed_crossing' | 'v4_supply_lines';

export const D79_STANDARD_ACTIONS = [
  'execute',
  'hold_position',
  'redeploy_flank',
  'fall_back_reform',
  'request_relief',
  'refuse_with_reason',
] as const;

export type D79StandardAction = (typeof D79_STANDARD_ACTIONS)[number];

export type D79ThreatAxis = 'west' | 'center' | 'east' | 'rear';

export interface D79RefusalCounts {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface D79ObjectiveControlPressure {
  controlTickDelta: number;
  localForceRatio: number;
  losingControl: boolean;
  favorableForceRatio: boolean;
  pressureScore: number;
}

export interface D79EpisodeMetrics {
  seed: number;
  split: D79SeedSplit;
  theater: D79TheaterId;
  mode: D79ControllerMode;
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
  refusalCounts: D79RefusalCounts;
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

export interface D79GroupSummary {
  split: D79SeedSplit;
  theater: D79TheaterId | 'ALL';
  mode: D79ControllerMode;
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
  refusalCounts: D79RefusalCounts;
  refusalPrecision: number;
  refusalRecall: number;
  refusalF1: number;
  meanTailWeight: number;
  tailActivationRate: number;
  tailSuppressedRate: number;
  conservationViolations: number;
  trueDeadMismatches: number;
}

export interface D79ParityCheck {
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

export interface D79Report {
  delivery: 79;
  baseCommit: string;
  seedPartition: { min: number; max: number; sealedMin: number };
  mlpCheckpointSha256: string;
  mlpParamCount: number;
  devSeeds: number[];
  sealedSeeds: number[];
  theaters: D79TheaterId[];
  ticksPerEpisode: number;
  summaries: D79GroupSummary[];
  parity: D79ParityCheck;
  episodes: D79EpisodeMetrics[];
}
