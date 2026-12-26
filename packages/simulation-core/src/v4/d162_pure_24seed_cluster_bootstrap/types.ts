import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type { D158RoutedDoctrineId } from '../d158_24seed_router_v4_confirmation/types.js';

export type D162CommanderId = 'theater_meta_router_v4' | 'rules_baseline';

export type D162Winner = D162CommanderId | 'draw';

export interface D162MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D162CommanderId;
  seat1: D162CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D162ViolationCounts {
  conservation: number;
  trueDead: number;
  fogLeak: number;
  nan: number;
}

export interface D162MatchResult {
  matchIndex: number;
  seed: number;
  arena: D142TrueSymmetricArenaId;
  logicalTheater: string;
  seat0: D162CommanderId;
  seat1: D162CommanderId;
  symmetricExecution: boolean;
  winner: D162Winner;
  winnerSide: 0 | 1 | 'draw';
  routerV4Seat: 0 | 1;
  routerV4Outcome: 'win' | 'draw' | 'loss';
  routerV4Score: 0 | 0.5 | 1;
  margin: number;
  routerV4Margin: number;
  ticks: number;
  maxTicks: number;
  decisionIntervalTicks: number;
  seat0Score: number;
  seat1Score: number;
  seat0LatencyMeanMs: number;
  seat1LatencyMeanMs: number;
  seat0RoutedCounts: Partial<Record<D158RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D158RoutedDoctrineId, number>>;
  violations: D162ViolationCounts;
}

export interface D162SeedClusterSummary {
  seed: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  seat0Wins: number;
  seat1Wins: number;
  seat0Bias: number;
  meanRouterV4Margin: number;
  byArena: Record<
    D142TrueSymmetricArenaId,
    {
      games: number;
      wins: number;
      draws: number;
      losses: number;
      seat0Wins: number;
      seat1Wins: number;
    }
  >;
}

export interface D162Ci95 {
  lower: number;
  upper: number;
  mean: number;
  std: number;
}

export interface D162ClusterBootstrapResult {
  method: 'pure_24_seed_cluster_bootstrap';
  hybridApproximationUsed: false;
  clusterCount: number;
  replicates: number;
  rngSeed: number;
  overallWinRateCi95: D162Ci95;
  overallEloDiffCi95: D162Ci95;
  overallRules1500EloCi95: D162Ci95;
  overallSeat0BiasCi95: D162Ci95;
  byArena: Record<
    D142TrueSymmetricArenaId,
    {
      winRateCi95: D162Ci95;
      eloDiffCi95: D162Ci95;
      seat0BiasCi95: D162Ci95;
    }
  >;
}

export interface D162ArenaSummary {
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
  meanRouterV4Margin: number;
  clusterBootstrap: {
    winRateCi95: D162Ci95;
    eloDiffCi95: D162Ci95;
    seat0BiasCi95: D162Ci95;
  };
}

export interface D162GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D162PromotionGate {
  candidate: D162CommanderId;
  baseline: D162CommanderId;
  verdict: 'PROMOTE' | 'HOLD';
  gatesCleared: number;
  totalAstraGates: number;
  promotedCommander: D162CommanderId | null;
  checks: D162GateCheck[];
}

export interface D162GrandPooled48SeedSummary {
  note: string;
  sourceDeliveries: readonly ['D155', 'D158', 'D162'];
  totalSeeds: number;
  totalH2HMatches: number;
  d155: { seeds: number; games: number; wins: number; draws: number; losses: number };
  d158: { seeds: number; games: number; wins: number; draws: number; losses: number };
  d162: { seeds: number; games: number; wins: number; draws: number; losses: number };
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

export interface D162ReplicationReport {
  delivery: 'D162';
  title: string;
  seedNamespace: string;
  seeds: number[];
  arenas: readonly D142TrueSymmetricArenaId[];
  commanders: readonly ['theater_meta_router_v4', 'rules_baseline'];
  routerV4Digest: string;
  symmetricExecution: true;
  symmetryFixesActive: {
    d143ChainFix: true;
    d149SupplyNeuralFix: true;
  };
  maxTicks: number;
  decisionIntervalTicks: number;
  matchCount: number;
  overall: {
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
    meanRouterV4Margin: number;
  };
  clusterBootstrap: D162ClusterBootstrapResult;
  byArena: Record<D142TrueSymmetricArenaId, D162ArenaSummary>;
  perSeedSummaries: D162SeedClusterSummary[];
  promotionGate: D162PromotionGate;
  violations: D162ViolationCounts;
  v3Parity: {
    scenario: string;
    seed: number;
    tick: number;
    digest: string;
    expected: string;
    pass: boolean;
  };
  secondaryGrandPooled48Seed: D162GrandPooled48SeedSummary;
  matches: D162MatchResult[];
  reportDigest: string;
}
