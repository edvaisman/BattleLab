import type {
  D113CommanderId,
  D113DecisionLatencyStats,
  D113EloConfidenceInterval,
  D113MatchOutcome,
  D113RecordWDL,
  D113SideSwapFairnessSummary,
  D84Action,
  D84CommanderDecision,
  D84CommanderMemory,
  D84LawfulObservation,
  D84TheaterId,
  D97TheaterId,
} from '../d113_attention_memory_v3/index.js';

export type D123CommanderId =
  | 'theater_meta_router_v1'
  | 'attention_memory_trained'
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'rules_baseline';

export type D123RoutedDoctrineId = Exclude<D123CommanderId, 'theater_meta_router_v1'>;

export interface D123RouterPolicy {
  routerId: 'theater_meta_router_v1';
  version: '1.0.0';
  routingTable: Readonly<Record<D97TheaterId, D123RoutedDoctrineId>>;
  d84RoutingTable: Readonly<Record<D84TheaterId, D123RoutedDoctrineId>>;
  fallbackCommander: D123RoutedDoctrineId;
  routerDigest: string;
}

export interface D123RouteResolution {
  selectedCommander: D123RoutedDoctrineId;
  usedFallback: boolean;
  theaterKey: string;
  routerDigest: string;
}

export interface D123CommanderProfile {
  id: D123CommanderId;
  label: string;
  lineage: string;
  paramCount: number;
  budgetMsPerDecision: number;
  isNeuralTrained: boolean;
  decide(
    obs: D84LawfulObservation,
    memory: D84CommanderMemory,
    rng: () => number,
  ): D84CommanderDecision;
}

export interface D123MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  theater: D97TheaterId;
  seat0: D123CommanderId;
  seat1: D123CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D123MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: 'sealed';
  theater: D97TheaterId;
  seat0: D123CommanderId;
  seat1: D123CommanderId;
  outcome: D113MatchOutcome;
  endedByWinnerArmyId: boolean;
  seat0Score: number;
  seat1Score: number;
  scoreMargin: number;
  ticksPlayed: number;
  totalDeaths: number;
  seat0Initial: number;
  seat1Initial: number;
  seat0Alive: number;
  seat1Alive: number;
  seat0Deaths: number;
  seat1Deaths: number;
  seat0Routing: number;
  seat1Routing: number;
  seat0ControlTicks: number;
  seat1ControlTicks: number;
  seat0OrdersIssued: number;
  seat1OrdersIssued: number;
  seat0Decisions: number;
  seat1Decisions: number;
  seat0ActionCounts: Partial<Record<D84Action, number>>;
  seat1ActionCounts: Partial<Record<D84Action, number>>;
  seat0RoutedCounts: Partial<Record<D123RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D123RoutedDoctrineId, number>>;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
  seat0Latency: D113DecisionLatencyStats;
  seat1Latency: D113DecisionLatencyStats;
  seat0LatenciesMs: number[];
  seat1LatenciesMs: number[];
  finalStateDigest: string;
}

export interface D123LadderRow {
  rank: number;
  commanderId: D123CommanderId;
  label: string;
  paramCount: number;
  eloMle: number;
  eloCi95: D113EloConfidenceInterval;
  eloSequential: number;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  meanScore: number;
  meanScoreDelta: number;
  seedsWon: number;
  seedsTop2: number;
  latency: D113DecisionLatencyStats;
}

export interface D123ScoreDeltaCi {
  low: number;
  high: number;
  mean: number;
}

export interface D123HeadToHeadEntry {
  challenger: D123CommanderId;
  baseline: D123CommanderId;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  meanScoreDelta: number;
  scoreDeltaCi95: D123ScoreDeltaCi;
  eloDiffFromOverall: number;
  overallCiSeparated: boolean;
  scoreDeltaSignificant: boolean;
}

export interface D123PerSeedRow {
  commanderId: D123CommanderId;
  rank: number;
  eloMle: number;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface D123PerSeedSummary {
  seed: number;
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  rankings: D123PerSeedRow[];
  winner: D123CommanderId;
  top2: [D123CommanderId, D123CommanderId];
}

export interface D123PerTheaterSummary {
  theater: D97TheaterId;
  routedDoctrine: D123RoutedDoctrineId;
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  eloMle: Record<D123CommanderId, number>;
  winRates: Record<D123CommanderId, number>;
  wdl: Record<D123CommanderId, D113RecordWDL>;
}

export interface D123Verdict {
  metaRouterRank: number;
  metaRouterElo: number;
  metaRouterCi95: D113EloConfidenceInterval;
  bestSingleDoctrine: D123RoutedDoctrineId;
  bestSingleElo: number;
  bestSingleCi95: D113EloConfidenceInterval;
  eloGapVsBestSingle: number;
  ciSeparatedVsBestSingle: boolean;
  statisticallySignificantVsAllSingles: boolean;
  significantlyOutperformedDoctrines: D123RoutedDoctrineId[];
  summary: string;
}

export interface D123TournamentReport {
  delivery: 123;
  name: string;
  split: 'sealed';
  seedRange: { min: number; max: number };
  seedsUsed: readonly number[];
  commanders: readonly D123CommanderId[];
  theaters: readonly D97TheaterId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  bootstrapResamples: number;
  totalMatches: number;
  decisiveMatches: number;
  drawMatches: number;
  decisiveRate: number;
  totalDecisions: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
  sideSwapFairness: D113SideSwapFairnessSummary;
  routerPolicy: D123RouterPolicy;
  ladder: D123LadderRow[];
  wdlMatrix: Record<D123CommanderId, Record<D123CommanderId, D113RecordWDL>>;
  h2hMatrix: D123HeadToHeadEntry[];
  metaRouterH2H: D123HeadToHeadEntry[];
  perSeed: D123PerSeedSummary[];
  perTheater: D123PerTheaterSummary[];
  verdict: D123Verdict;
  v3ParityDigest: string;
  replayParityDigest: string;
  frozenWeights: {
    v3Digest: string;
    v2Digest: string;
    v3ParamCount: number;
    v2ParamCount: number;
  };
  reportDigest: string;
}

export type {
  D113CommanderId,
  D113DecisionLatencyStats,
  D113EloConfidenceInterval,
  D113MatchOutcome,
  D113RecordWDL,
  D113SideSwapFairnessSummary,
  D84Action,
  D84CommanderDecision,
  D84CommanderMemory,
  D84LawfulObservation,
  D84TheaterId,
  D97TheaterId,
};
