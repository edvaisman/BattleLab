import type { D113DecisionLatencyStats, D84Action, D97TheaterId } from '../d113_attention_memory_v3/index.js';
import type { D130RoutedDoctrineId } from '../d130_router_v2_tournament/types.js';

export type D135CommanderId =
  | 'theater_meta_router_v2'
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D135ArenaId =
  | 'v3_mixed_crossing'
  | 'v3_contested_ridge'
  | 'v4_symmetric_crossing'
  | 'v4_symmetric_ridge'
  | 'v4_supply_lines';

export type D135TournamentArenaId =
  | 'v4_symmetric_crossing'
  | 'v4_symmetric_ridge'
  | 'v4_supply_lines';

export type D135MatchOutcome = 'seat0_win' | 'seat1_win' | 'draw';

export interface D135CrossingMetric {
  id: string;
  x: number;
  z: number;
  width: number;
  isBridge: boolean;
  offsetFromCenterZ: number;
}

export interface D135FormationHeightPair {
  name: string;
  x: number;
  absZ: number;
  seat0Height: number;
  seat1Height: number;
  diffSeat0MinusSeat1: number;
}

export interface D135ArenaSymmetryReport {
  arena: D135ArenaId;
  seed: number;
  layout: string;
  generals: [string, string];
  generalsSymmetric: boolean;
  hasRiver: boolean;
  riverPhase: number;
  riverAmp: number;
  crossings: D135CrossingMetric[];
  maxCrossingOffsetAbsZ: number;
  crossingZSwing: number;
  seat0MeanSpawnHeight: number;
  seat1MeanSpawnHeight: number;
  spawnHeightDiffMean: number;
  seat0LowerFormationCount: number;
  totalFormationPairs: number;
  maxSpawnHeightDiffAbs: number;
  formationHeights: D135FormationHeightPair[];
  objectiveSeat0MeanHeight: number;
  objectiveSeat1MeanHeight: number;
  objectiveHeightDiff: number;
  zReflectionMeanAbsDiff: number;
  zReflectionMaxAbsDiff: number;
  zReflectionSpawnsSymmetric: boolean;
  rot180SpawnsSymmetric: boolean;
  flankAsymmetryNotes: string[];
}

export interface D135MirrorMatchResult {
  label: string;
  arena: D135ArenaId;
  logicalTheater: D97TheaterId;
  generals: [string, string];
  seed: number;
  outcome: D135MatchOutcome;
  endedByWinnerArmyId: boolean;
  seat0Score: number;
  seat1Score: number;
  scoreMargin: number;
  ticksPlayed: number;
  seat0Alive: number;
  seat1Alive: number;
  seat0Deaths: number;
  seat1Deaths: number;
  seat0ControlTicks: number;
  seat1ControlTicks: number;
  firstControlTickSeat0: number;
  firstControlTickSeat1: number;
  firstCasualtyTickSeat0: number;
  firstCasualtyTickSeat1: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
  finalStateDigest: string;
}

export interface D135MirrorBatchSummary {
  label: string;
  arena: D135ArenaId;
  generals: [string, string];
  matches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0Bias: number;
  meanScoreMargin: number;
  meanControlDiff: number;
  meanCasualtyDiff: number;
  results: D135MirrorMatchResult[];
}

export interface D135ForensicReport {
  delivery: 135;
  seeds: readonly number[];
  maxTicks: number;
  decisionIntervalTicks: number;
  staticSymmetry: {
    v3_mixed_crossing: D135ArenaSymmetryReport;
    v4_symmetric_crossing: D135ArenaSymmetryReport;
    v3_contested_ridge: D135ArenaSymmetryReport;
    v4_symmetric_ridge: D135ArenaSymmetryReport;
  };
  mirrorBatches: {
    crossingBefore: D135MirrorBatchSummary;
    crossingGeneralsSwapped: D135MirrorBatchSummary;
    crossingAfter: D135MirrorBatchSummary;
    ridgeBefore: D135MirrorBatchSummary;
    ridgeGeneralsSwapped: D135MirrorBatchSummary;
    ridgeAfter: D135MirrorBatchSummary;
  };
  rootCauses: string[];
  reportDigest: string;
}

export interface D135MatchRequest {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  arena: D135TournamentArenaId;
  seat0: D135CommanderId;
  seat1: D135CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D135MatchResult {
  pairId: string;
  isSwapped: boolean;
  seed: number;
  arena: D135TournamentArenaId;
  logicalTheater: D97TheaterId;
  seat0: D135CommanderId;
  seat1: D135CommanderId;
  outcome: D135MatchOutcome;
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

export interface D135LadderEntry {
  rank: number;
  commander: D135CommanderId;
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

export interface D135H2HVsRulesEntry {
  challenger: D135CommanderId;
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

export interface D135ArenaSummary {
  arena: D135TournamentArenaId;
  matches: number;
  decisiveMatches: number;
  seat0Wins: number;
  seat1Wins: number;
  draws: number;
  seat0Bias: number;
  byCommander: Record<
    D135CommanderId,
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

export interface D135TournamentReport {
  delivery: 135;
  seeds: readonly number[];
  arenas: readonly D135TournamentArenaId[];
  commanders: readonly D135CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  bootstrapResamples: number;
  totalMatches: number;
  decisiveMatches: number;
  totalDecisions: number;
  overallSeat0Bias: number;
  ladder: D135LadderEntry[];
  h2hVsRules: D135H2HVsRulesEntry[];
  perArena: D135ArenaSummary[];
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  neuralSeparationObserved: boolean;
  neuralSeparationSummary: string;
  v3ParityDigest: string;
  reportDigest: string;
  matches: D135MatchResult[];
}
