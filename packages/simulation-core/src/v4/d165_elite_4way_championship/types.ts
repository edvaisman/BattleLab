import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type { D158RoutedDoctrineId } from '../d158_24seed_router_v4_confirmation/types.js';

export type D165CommanderId =
  | 'theater_meta_router_v4'
  | 'theater_meta_router_v4_v3'
  | 'attention_memory_v3'
  | 'rules_baseline';

export type D165Winner = D165CommanderId | 'draw';

export interface D165MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D165CommanderId;
  seat1: D165CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D165ViolationCounts {
  conservation: number;
  trueDead: number;
  fogLeak: number;
  nan: number;
}

export interface D165MatchResult {
  matchIndex: number;
  seed: number;
  arena: D142TrueSymmetricArenaId;
  logicalTheater: string;
  seat0: D165CommanderId;
  seat1: D165CommanderId;
  symmetricExecution: true;
  ticks: number;
  maxTicks: number;
  decisionIntervalTicks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D165Winner;
  controlTicks: [number, number];
  casualties: [number, number];
  scoreMarginSeat0MinusSeat1: number;
  seat0LatencyMeanMs: number;
  seat1LatencyMeanMs: number;
  seat0LatencyP95Ms: number;
  seat1LatencyP95Ms: number;
  seat0RoutedCounts: Partial<Record<D158RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D158RoutedDoctrineId, number>>;
  violations: D165ViolationCounts;
}

export interface D165Ci95 {
  lower: number;
  upper: number;
  mean: number;
  std: number;
}

export interface D165CommanderStanding {
  commander: D165CommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  decisiveWinRate: number;
  wilson95ScoreRate: [number, number];
  eloRules1500: number;
  eloRules1500Ci95: D165Ci95;
  eloMean1500: number;
  eloMean1500Ci95: D165Ci95;
  overallWinRateCi95: D165Ci95;
  seat0Games: number;
  seat0Wins: number;
  seat1Games: number;
  seat1Wins: number;
  seat0Bias: number;
  meanMargin: number;
  meanLatencyMs: number;
  p95LatencyMs: number;
}

export interface D165ArenaCommanderSummary {
  arena: D142TrueSymmetricArenaId;
  commander: D165CommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  scoreRate: number;
  winRateCi95: D165Ci95;
  decisiveWinRate: number;
  seat0Games: number;
  seat0Wins: number;
  seat1Games: number;
  seat1Wins: number;
  seat0Bias: number;
  meanMargin: number;
}

export interface D165ArenaSeatBias {
  arena: D142TrueSymmetricArenaId;
  games: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
  seat0BiasCi95: D165Ci95;
}

export interface D165HeadToHeadSummary {
  commanderA: D165CommanderId;
  commanderB: D165CommanderId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  decisiveWinRateA: number;
  wilson95ScoreRateA: [number, number];
  winRateACi95: D165Ci95;
  eloDiffAminusB: number;
  eloDiffAminusBCi95: D165Ci95;
  exactBinomialP: number;
  seat0Wins: number;
  seat1Wins: number;
  seat0Bias: number;
  byArena: Record<
    D142TrueSymmetricArenaId,
    {
      games: number;
      winsA: number;
      draws: number;
      winsB: number;
      scoreRateA: number;
      exactBinomialP: number;
      eloDiffAminusB: number;
    }
  >;
}

export interface D165GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D165PromotionGate {
  candidate: D165CommanderId;
  baseline: D165CommanderId;
  verdict: 'PROMOTE' | 'HOLD';
  gatesCleared: number;
  totalAstraGates: number;
  checks: D165GateCheck[];
}

export interface D165ClusterBootstrapResult {
  method: 'pure_12_seed_cluster_bootstrap';
  hybridApproximationUsed: false;
  clusterCount: number;
  replicates: number;
  rngSeed: number;
  overallSeat0BiasCi95: D165Ci95;
  standings: Record<
    D165CommanderId,
    {
      winRateCi95: D165Ci95;
      eloRules1500Ci95: D165Ci95;
      eloMean1500Ci95: D165Ci95;
      byArenaWinRateCi95: Record<D142TrueSymmetricArenaId, D165Ci95>;
    }
  >;
  byArenaSeat0BiasCi95: Record<D142TrueSymmetricArenaId, D165Ci95>;
  h2h: Record<
    string,
    {
      winRateACi95: D165Ci95;
      eloDiffAminusBCi95: D165Ci95;
    }
  >;
}

export interface D165GrandPooled60SeedSummary {
  note: string;
  sourceDeliveries: readonly ['D155', 'D158', 'D162', 'D165'];
  commanderA: 'theater_meta_router_v4';
  commanderB: 'rules_baseline';
  totalSeeds: number;
  totalH2HMatches: number;
  d155: { seeds: number; games: number; wins: number; draws: number; losses: number };
  d158: { seeds: number; games: number; wins: number; draws: number; losses: number };
  d162: { seeds: number; games: number; wins: number; draws: number; losses: number };
  d165: { seeds: number; games: number; wins: number; draws: number; losses: number };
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

export interface D165EliteChampionshipReport {
  delivery: 'D165';
  title: string;
  seedNamespace: string;
  seeds: number[];
  arenas: readonly D142TrueSymmetricArenaId[];
  commanders: readonly D165CommanderId[];
  routerDigests: {
    theater_meta_router_v4: string;
    theater_meta_router_v4_v3: string;
  };
  symmetricExecution: true;
  symmetryFixesActive: {
    d143ChainFix: true;
    d149SupplyNeuralFix: true;
  };
  maxTicks: number;
  decisionIntervalTicks: number;
  matchCount: number;
  overallSeatBias: {
    games: number;
    seat0Wins: number;
    draws: number;
    seat1Wins: number;
    seat0Bias: number;
    seat0BiasCi95: D165Ci95;
  };
  standings: D165CommanderStanding[];
  byArena: Record<D142TrueSymmetricArenaId, D165ArenaCommanderSummary[]>;
  arenaSeatBias: Record<D142TrueSymmetricArenaId, D165ArenaSeatBias>;
  headToHead: D165HeadToHeadSummary[];
  promotionGatesVsRules: {
    theater_meta_router_v4: D165PromotionGate;
    theater_meta_router_v4_v3: D165PromotionGate;
  };
  clusterBootstrap: D165ClusterBootstrapResult;
  violations: D165ViolationCounts;
  v3Parity: {
    scenario: string;
    seed: number;
    tick: number;
    digest: string;
    expected: string;
    pass: boolean;
  };
  secondaryGrandPooled60Seed: D165GrandPooled60SeedSummary;
  matches: D165MatchResult[];
  reportDigest: string;
}
