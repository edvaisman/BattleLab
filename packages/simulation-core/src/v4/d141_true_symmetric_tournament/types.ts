import type {
  D113DecisionLatencyStats,
  D84Action,
  D97TheaterId,
} from '../d113_attention_memory_v3/index.js';
import type { D130RoutedDoctrineId } from '../d130_router_v2_tournament/index.js';

export type D141TournamentArenaId =
  | 'v4_symmetric_crossing'
  | 'v4_true_symmetric_ridge'
  | 'v4_supply_lines';

export type D141LogicalTheaterId = D97TheaterId;

export type D141CommanderId =
  | 'rules_baseline'
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'theater_meta_router_v2';

export type D141MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export type D141PromotionGateVerdict = 'PROMOTE' | 'HOLD' | 'REJECT';

export interface D141MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  arena: D141TournamentArenaId;
  seat0: D141CommanderId;
  seat1: D141CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
  symmetricExecution?: boolean;
}

export interface D141MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  arena: D141TournamentArenaId;
  logicalTheater: D141LogicalTheaterId;
  symmetricExecution: boolean;
  seat0: D141CommanderId;
  seat1: D141CommanderId;
  outcome: D141MatchOutcome;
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

export interface D141LadderEntry {
  rank: number;
  commander: D141CommanderId;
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

export interface D141H2HVsRulesEntry {
  challenger: D141CommanderId;
  wins: number;
  draws: number;
  losses: number;
  games: number;
  winRate: number;
  scoreRate: number;
  binomialP: number;
  eloDiff: number;
  ciSeparated: boolean;
  meanScoreDelta: number;
}

export interface D141ArenaCommanderStats {
  btElo: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  scoreRate: number;
}

export interface D141ArenaSummary {
  arena: D141TournamentArenaId;
  matches: number;
  decisiveMatches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0Bias: number;
  d137Seat0Bias: number;
  seat0BiasAbsDeltaVsD137: number;
  byCommander: Record<D141CommanderId, D141ArenaCommanderStats>;
}

export interface D141TournamentReport {
  delivery: 141;
  symmetricExecution: boolean;
  seeds: readonly number[];
  arenas: readonly D141TournamentArenaId[];
  commanders: readonly D141CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  bootstrapResamples: number;
  totalMatches: number;
  decisiveMatches: number;
  totalDecisions: number;
  overallSeat0Bias: number;
  d137OverallSeat0Bias: number;
  overallSeat0BiasAbsDeltaVsD137: number;
  ladder: D141LadderEntry[];
  h2hVsRules: D141H2HVsRulesEntry[];
  perArena: D141ArenaSummary[];
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGateVerdict: D141PromotionGateVerdict;
  promotionGateReasons: string[];
  v3ParityDigest: string;
  reportDigest: string;
  matches: D141MatchResult[];
}
