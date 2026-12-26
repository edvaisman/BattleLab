import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type { D158RouterV4V3DoctrineId } from '../d158_24seed_router_v4_confirmation/types.js';

export type D167CommanderId = 'theater_meta_router_v4_v3' | 'rules_baseline';
export type D167Winner = D167CommanderId | 'draw';
export type D167Outcome = 'win' | 'draw' | 'loss';

export interface D167ViolationCounts {
  conservation: number;
  trueDead: number;
  fogLeak: number;
  nan: number;
}

export interface D167MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D167CommanderId;
  seat1: D167CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D167MatchResult {
  matchIndex: number;
  seed: number;
  arena: D142TrueSymmetricArenaId;
  logicalTheater: string;
  seat0: D167CommanderId;
  seat1: D167CommanderId;
  symmetricExecution: true;
  winner: D167Winner;
  winnerSide: 0 | 1 | 'draw';
  routerV4V3Seat: 0 | 1;
  routerV4V3Outcome: D167Outcome;
  routerV4V3Score: 0 | 0.5 | 1;
  margin: number;
  routerV4V3Margin: number;
  ticks: number;
  maxTicks: number;
  decisionIntervalTicks: number;
  seat0Score: number;
  seat1Score: number;
  seat0LatencyMeanMs: number;
  seat1LatencyMeanMs: number;
  seat0RoutedCounts: Partial<Record<D158RouterV4V3DoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D158RouterV4V3DoctrineId, number>>;
  violations: D167ViolationCounts;
}

export interface D167ArenaClusterCounts {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  seat0Wins: number;
  seat1Wins: number;
}

export interface D167SeedClusterSummary {
  seed: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  seat0Wins: number;
  seat1Wins: number;
  seat0Bias: number;
  meanRouterV4V3Margin: number;
  byArena: Record<D142TrueSymmetricArenaId, D167ArenaClusterCounts>;
}

export interface D167Ci95 {
  lower: number;
  upper: number;
  mean: number;
  std: number;
}

export interface D167ArenaClusterBootstrap {
  winRateCi95: D167Ci95;
  eloDiffCi95: D167Ci95;
  seat0BiasCi95: D167Ci95;
}

export interface D167ClusterBootstrapResult {
  method: 'pure_24_seed_cluster_bootstrap';
  hybridApproximationUsed: false;
  clusterCount: number;
  replicates: number;
  rngSeed: number;
  overallWinRateCi95: D167Ci95;
  overallEloDiffCi95: D167Ci95;
  overallRules1500EloCi95: D167Ci95;
  overallSeat0BiasCi95: D167Ci95;
  byArena: Record<D142TrueSymmetricArenaId, D167ArenaClusterBootstrap>;
}

export interface D167OverallSummary {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  decisiveWinRate: number;
  wilson95ScoreRate: [number, number];
  exactBinomialP: number;
  eloDiffVsRules: number;
  eloRulesAnchored: number;
  seat0Wins: number;
  seat1Wins: number;
  seat0Bias: number;
  meanRouterV4V3Margin: number;
}

export interface D167ArenaSummary {
  arena: D142TrueSymmetricArenaId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  decisiveWinRate: number;
  wilson95ScoreRate: [number, number];
  exactBinomialP: number;
  eloDiffVsRules: number;
  eloRulesAnchored: number;
  seat0Wins: number;
  seat1Wins: number;
  seat0Bias: number;
  meanRouterV4V3Margin: number;
  clusterBootstrap: D167ArenaClusterBootstrap;
}

export interface D167PromotionGateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D167PromotionGate {
  candidate: 'theater_meta_router_v4_v3';
  baseline: 'rules_baseline';
  verdict: 'PROMOTE' | 'HOLD';
  gatesCleared: number;
  totalAstraGates: 3;
  promotedCommander: 'theater_meta_router_v4_v3' | null;
  checks: D167PromotionGateCheck[];
}

export interface D167PooledCohortCounts {
  seeds: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface D167SecondaryPooled48SeedSummary {
  note: string;
  sourceDeliveries: readonly ['D158', 'D165', 'D167'];
  totalSeeds: number;
  totalH2HMatches: number;
  d158: D167PooledCohortCounts;
  d165: D167PooledCohortCounts;
  d167: D167PooledCohortCounts;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  decisiveWinRate: number;
  wilson95ScoreRate: [number, number];
  exactBinomialP: number;
  eloDiffVsRules: number;
  eloRulesAnchored: number;
}

export interface D167PromotionReport {
  delivery: 'D167';
  title: string;
  seedNamespace: '236000000-236999999';
  seeds: number[];
  arenas: readonly D142TrueSymmetricArenaId[];
  commanders: readonly ['theater_meta_router_v4_v3', 'rules_baseline'];
  routerV4V3Digest: string;
  symmetricExecution: true;
  symmetryFixesActive: {
    d143ChainFix: true;
    d149SupplyNeuralFix: true;
  };
  maxTicks: number;
  decisionIntervalTicks: number;
  matchCount: number;
  overall: D167OverallSummary;
  clusterBootstrap: D167ClusterBootstrapResult;
  byArena: Record<D142TrueSymmetricArenaId, D167ArenaSummary>;
  perSeedSummaries: D167SeedClusterSummary[];
  promotionGate: D167PromotionGate;
  violations: D167ViolationCounts;
  v3Parity: {
    scenario: string;
    seed: number;
    tick: number;
    digest: string;
    expected: string;
    pass: boolean;
  };
  secondaryPooled48Seed: D167SecondaryPooled48SeedSummary;
  matches: D167MatchResult[];
  reportDigest: string;
}
