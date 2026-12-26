import type { D97TheaterId } from '../d113_attention_memory_v3/index.js';
import type {
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D146CommanderId =
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'theater_meta_router_v2'
  | 'rules_baseline';

export type D146RoutedDoctrineId =
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'rules_baseline';

export interface D146MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D146CommanderId;
  seat1: D146CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D146MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D146CommanderId;
  seat1: D146CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D146CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D146RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D146RoutedDoctrineId, number>>;
}

export interface D146StandingRow {
  commander: D146CommanderId;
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

export interface D146H2HRow {
  commanderA: D146CommanderId;
  commanderB: D146CommanderId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  exactBinomialP: number;
}

export interface D146ArenaBreakdownRow {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  commander: D146CommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  meanMargin: number;
  seat0Games: number;
  seat0Wins: number;
  seat1Games: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D146ArenaSeatBiasRow {
  games: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D146ArenaBiasComparisonRow {
  arena: D142TrueSymmetricArenaId;
  d145Seat0Bias: number;
  d146Seat0Bias: number;
  deltaSeat0Bias: number;
  absBiasBefore: number;
  absBiasAfter: number;
  absBiasReduction: number;
}

export interface D146GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D146CandidateGate {
  commander: D146CommanderId;
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  gatesCleared: number;
  totalAstraGates: number;
  gate1EloCiSeparatedRulesAnchored: boolean;
  gate1EloCiSeparatedMeanAnchored: boolean;
  gate2WinRateGt50: boolean;
  gate3H2HBinomialPLt005: boolean;
  checks: D146GateCheck[];
}

export interface D146PromotionGate {
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  promotedCommander: D146CommanderId | null;
  safetyPass: boolean;
  safetyChecks: D146GateCheck[];
  candidates: D146CandidateGate[];
}

export interface D146ChampionshipReport {
  delivery: 'D146';
  symmetryFixActive: boolean;
  seeds: number[];
  arenas: D142TrueSymmetricArenaId[];
  commanders: D146CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  symmetricExecution: boolean;
  bootstrapReplicates: number;
  bootstrapMethod: 'seed_cluster_bootstrap';
  matchCount: number;
  standings: D146StandingRow[];
  headToHead: D146H2HRow[];
  byArena: D146ArenaBreakdownRow[];
  arenaSeatBias: Record<D142TrueSymmetricArenaId, D146ArenaSeatBiasRow>;
  d145VsD146ArenaBias: D146ArenaBiasComparisonRow[];
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D146PromotionGate;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}
