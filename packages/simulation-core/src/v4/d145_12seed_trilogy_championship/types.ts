import type { D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142RoutedDoctrineId,
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D145ArenaId = D142TrueSymmetricArenaId;

export type D145CommanderId =
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'theater_meta_router_v2'
  | 'rules_baseline';

export type D145AstraVerdict = 'PROMOTE' | 'HOLD' | 'REJECT';

export interface D145MatchRequest {
  arena: D145ArenaId;
  seed: number;
  seat0: D145CommanderId;
  seat1: D145CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D145MatchResult {
  arena: D145ArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D145CommanderId;
  seat1: D145CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D145CommanderId | 'draw';
  controlTicks: [number, number];
  casualties: [number, number];
  scoreMarginSeat0MinusSeat1: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
  seat0LatencyMeanMs: number;
  seat1LatencyMeanMs: number;
  seat0LatencyP95Ms: number;
  seat1LatencyP95Ms: number;
  seat0RoutedCounts: Partial<Record<D142RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D142RoutedDoctrineId, number>>;
}

export interface D145StandingRow {
  commander: D145CommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  winRateCi95: [number, number];
  eloRulesAnchored: number;
  eloRulesAnchoredCi95: [number, number];
  eloMeanAnchored: number;
  eloMeanAnchoredCi95: [number, number];
  meanMargin: number;
  seat0Games: number;
  seat0Wins: number;
  seat1Games: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D145H2HRow {
  a: D145CommanderId;
  b: D145CommanderId;
  games: number;
  aWins: number;
  draws: number;
  bWins: number;
  aScoreRate: number;
  exactBinomialP: number;
  aMeanMargin: number;
  ciSeparatedRulesAnchored: boolean;
  ciSeparatedMeanAnchored: boolean;
}

export interface D145ArenaBreakdownRow {
  arena: D145ArenaId;
  commander: D145CommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  meanMargin: number;
  seat0Bias: number;
}

export interface D145GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D145CandidateGateSummary {
  commander: Exclude<D145CommanderId, 'rules_baseline'>;
  verdict: D145AstraVerdict;
  gatesCleared: number;
  totalAstraGates: 3;
  gate1EloCiSeparatedRulesAnchored: boolean;
  gate1EloCiSeparatedMeanAnchored: boolean;
  gate2WinRateGt50: boolean;
  gate3H2HBinomialPLt005: boolean;
  checks: D145GateCheck[];
}

export interface D145PromotionGate {
  verdict: D145AstraVerdict;
  promotedCommander: Exclude<D145CommanderId, 'rules_baseline'> | null;
  safetyPass: boolean;
  safetyChecks: D145GateCheck[];
  candidates: D145CandidateGateSummary[];
}

export interface D145TournamentReport {
  delivery: 145;
  seeds: readonly number[];
  arenas: readonly D145ArenaId[];
  commanders: readonly D145CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  symmetricExecution: true;
  bootstrapReplicates: number;
  bootstrapMethod: 'seed_cluster_bootstrap';
  matchCount: number;
  standings: D145StandingRow[];
  headToHead: D145H2HRow[];
  byArena: D145ArenaBreakdownRow[];
  arenaSeatBias: Record<D145ArenaId, {
    games: number;
    seat0Wins: number;
    draws: number;
    seat1Wins: number;
    seat0Bias: number;
  }>;
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D145PromotionGate;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}
