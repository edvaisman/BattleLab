import type {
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

export type D130CommanderId =
  | 'theater_meta_router_v2'
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'rules_baseline'
  | 'theater_meta_router_v1';

export type D130RoutedDoctrineId =
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'attention_memory_trained'
  | 'rules_baseline';

export type D130PromotionVerdict = 'PROMOTE' | 'HOLD' | 'REJECT';

export interface D130RouterPolicy {
  routerId: 'theater_meta_router_v2';
  version: '2.0.0';
  routingTable: Readonly<Record<D97TheaterId, D130RoutedDoctrineId>>;
  d84RoutingTable: Readonly<Record<D84TheaterId, D130RoutedDoctrineId>>;
  fallbackCommander: D130RoutedDoctrineId;
  routerDigest: string;
}

export interface D130RouteResolution {
  selectedCommander: D130RoutedDoctrineId;
  usedFallback: boolean;
  theaterKey: string;
  routerDigest: string;
}

export interface D130CommanderProfile {
  id: D130CommanderId;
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

export interface D130MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  theater: D97TheaterId;
  seat0: D130CommanderId;
  seat1: D130CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D130MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  split: 'sealed';
  theater: D97TheaterId;
  seat0: D130CommanderId;
  seat1: D130CommanderId;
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
  seat0RoutedCounts: Partial<Record<D130RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D130RoutedDoctrineId, number>>;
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

export interface D130LadderRow {
  rank: number;
  commanderId: D130CommanderId;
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

export interface D130ScoreDeltaCi {
  low: number;
  high: number;
  mean: number;
}

export interface D130HeadToHeadEntry {
  challenger: D130CommanderId;
  baseline: D130CommanderId;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  decisiveMatches: number;
  winRate: number;
  scoreRate: number;
  meanScoreDelta: number;
  scoreDeltaCi95: D130ScoreDeltaCi;
  eloDiffFromOverall: number;
  overallCiSeparated: boolean;
  scoreDeltaSignificant: boolean;
  binomialPValue: number;
  binomialSignificant: boolean;
}

export interface D130PerSeedRow {
  commanderId: D130CommanderId;
  rank: number;
  eloMle: number;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface D130PerSeedSummary {
  seed: number;
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  rankings: D130PerSeedRow[];
  winner: D130CommanderId;
  top2: [D130CommanderId, D130CommanderId];
}

export interface D130PerTheaterSummary {
  theater: D97TheaterId;
  routedV2Doctrine: D130RoutedDoctrineId;
  routedV1Doctrine: D130RoutedDoctrineId;
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  eloMle: Record<D130CommanderId, number>;
  winRates: Record<D130CommanderId, number>;
  wdl: Record<D130CommanderId, D113RecordWDL>;
}

export interface D130PromotionGateEvaluation {
  commanderId: 'theater_meta_router_v2';
  verdict: D130PromotionVerdict;
  wrThreshold: number;
  overallWinRate: number;
  clearsWrBar: boolean;
  eloMle: number;
  eloCi95: D113EloConfidenceInterval;
  rulesEloMle: number;
  rulesEloCi95: D113EloConfidenceInterval;
  eloDiffVsRules: number;
  ciNonOverlappingAboveRules: boolean;
  ciNonOverlappingBelowRules: boolean;
  h2hVsRulesWins: number;
  h2hVsRulesDraws: number;
  h2hVsRulesLosses: number;
  h2hVsRulesWinRate: number;
  h2hVsRulesBinomialP: number;
  overallBinomialPVs50: number;
  bestSingleDoctrine: 'attention_memory_v3' | 'attention_memory_v2';
  bestSingleElo: number;
  eloDiffVsBestSingle: number;
  eloDiffVsRouterV1: number;
  safetyClean: boolean;
  summary: string;
}

export interface D130TournamentReport {
  delivery: 130;
  name: string;
  split: 'sealed';
  seedRange: { min: number; max: number };
  seedsUsed: readonly number[];
  commanders: readonly D130CommanderId[];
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
  routerV2Policy: D130RouterPolicy;
  routerV1Digest: string;
  ladder: D130LadderRow[];
  wdlMatrix: Record<D130CommanderId, Record<D130CommanderId, D113RecordWDL>>;
  h2hMatrix: D130HeadToHeadEntry[];
  routerV2H2H: D130HeadToHeadEntry[];
  vsRulesH2H: D130HeadToHeadEntry[];
  perSeed: D130PerSeedSummary[];
  perTheater: D130PerTheaterSummary[];
  promotionGate: D130PromotionGateEvaluation;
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
