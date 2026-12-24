import type {
  D113CommanderId,
  D113DecisionLatencyStats,
  D113EloConfidenceInterval,
  D113MatchOutcome,
  D113MatchResult,
  D113RecordWDL,
  D113SideSwapFairnessSummary,
  D97TheaterId,
} from '../d113_attention_memory_v3/index.js';

export type D116CommanderId = Exclude<D113CommanderId, 'distilled_45k_v3'>;

export interface D116MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  theater: D97TheaterId;
  seat0: D116CommanderId;
  seat1: D116CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D116LadderRow {
  rank: number;
  commanderId: D116CommanderId;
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

export interface D116HeadToHeadEntry {
  challenger: D116CommanderId;
  baseline: D116CommanderId;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
  meanScoreDelta: number;
  eloDiffFromOverall: number;
}

export interface D116PerSeedRow {
  commanderId: D116CommanderId;
  rank: number;
  eloMle: number;
  wins: number;
  draws: number;
  losses: number;
  matches: number;
  winRate: number;
  scoreRate: number;
}

export interface D116PerSeedSummary {
  seed: number;
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  rankings: D116PerSeedRow[];
  winner: D116CommanderId;
  top2: [D116CommanderId, D116CommanderId];
}

export interface D116PerTheaterSummary {
  theater: D97TheaterId;
  matches: number;
  decisiveMatches: number;
  seat0Bias: number;
  avgTotalDeaths: number;
  eloMle: Record<D116CommanderId, number>;
  winRates: Record<D116CommanderId, number>;
  wdl: Record<D116CommanderId, D113RecordWDL>;
}

export interface D116TournamentReport {
  delivery: 116;
  name: string;
  split: 'sealed';
  seedRange: { min: number; max: number };
  seedsUsed: readonly number[];
  commanders: readonly D116CommanderId[];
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
  ladder: D116LadderRow[];
  wdlMatrix: Record<D116CommanderId, Record<D116CommanderId, D113RecordWDL>>;
  h2hMatrix: D116HeadToHeadEntry[];
  perSeed: D116PerSeedSummary[];
  perTheater: D116PerTheaterSummary[];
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
  D113MatchOutcome,
  D113MatchResult,
  D113RecordWDL,
  D113SideSwapFairnessSummary,
  D97TheaterId,
};
