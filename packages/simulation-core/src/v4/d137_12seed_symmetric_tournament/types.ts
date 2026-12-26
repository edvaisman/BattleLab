import type { D113DecisionLatencyStats, D84Action, D97TheaterId } from '../d113_attention_memory_v3/index.js';
import type { D130RoutedDoctrineId } from '../d130_router_v2_tournament/types.js';
import type { D135TournamentArenaId } from '../d135_seat_bias_audit/types.js';

export type D137CommanderId =
  | 'theater_meta_router_v2'
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D137ArenaId = D135TournamentArenaId;

export type D137MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export type D137PromotionVerdict = 'PROMOTE' | 'HOLD' | 'REJECT';

export interface D137MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  arena: D137ArenaId;
  seat0: D137CommanderId;
  seat1: D137CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D137MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  arena: D137ArenaId;
  logicalTheater: D97TheaterId;
  seat0: D137CommanderId;
  seat1: D137CommanderId;
  outcome: D137MatchOutcome;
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
  seat0LatenciesMs?: number[];
  seat1LatenciesMs?: number[];
  finalStateDigest: string;
}

export interface D137LadderEntry {
  rank: number;
  commander: D137CommanderId;
  btElo: number;
  ciLow: number;
  ciHigh: number;
  wins: number;
  draws: number;
  losses: number;
  games: number;
  winRate: number;
  scoreRate: number;
  meanScoreDelta: number;
  medianLatencyMs: number;
  p95LatencyMs: number;
}

export interface D137H2HVsRulesEntry {
  challenger: D137CommanderId;
  wins: number;
  draws: number;
  losses: number;
  games: number;
  winRate: number;
  scoreRate: number;
  binomialP: number;
  eloDiff: number;
  ciSeparated: boolean;
  overallWrGateMet: boolean;
  binomialGateMet: boolean;
  meanScoreDelta: number;
}

export interface D137ArenaSummary {
  arena: D137ArenaId;
  matches: number;
  decisiveMatches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0Bias: number;
  byCommander: Record<
    D137CommanderId,
    {
      btElo: number;
      wins: number;
      draws: number;
      losses: number;
      winRate: number;
      scoreRate: number;
    }
  >;
}

export interface D137PromotionGateEvaluation {
  verdict: D137PromotionVerdict;
  candidate: D137CommanderId;
  candidateElo: number;
  rulesElo: number;
  eloDiff: number;
  candidateOverallWinRate: number;
  candidateH2HWinRate: number;
  h2hBinomialP: number;
  ciSeparated: boolean;
  wrGateMet: boolean;
  ciGateMet: boolean;
  binomialGateMet: boolean;
  integrityGateMet: boolean;
  parityGateMet: boolean;
  rationale: string;
}

export interface D137TournamentReport {
  delivery: 137;
  label: string;
  seedCount: number;
  seeds: readonly number[];
  arenas: readonly D137ArenaId[];
  commanders: readonly D137CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  bootstrapResamples: number;
  totalMatches: number;
  decisiveMatches: number;
  totalDecisions: number;
  overallSeat0Bias: number;
  ladder: D137LadderEntry[];
  h2hVsRules: D137H2HVsRulesEntry[];
  perArena: D137ArenaSummary[];
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D137PromotionGateEvaluation;
  v3ParityDigest: string;
  reportDigest: string;
  matches: D137MatchResult[];
}
