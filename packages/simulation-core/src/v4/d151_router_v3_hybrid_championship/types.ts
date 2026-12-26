import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142CommanderProfile,
  D142RouteResolution,
  D142RouterPolicy,
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D151CommanderId =
  | 'theater_meta_router_v3_hybrid'
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'rules_baseline';

export type D151RoutedDoctrineId = 'attention_memory_v2' | 'rules_baseline';

export interface D151CommanderProfile extends Omit<D142CommanderProfile, 'id'> {
  id: D151CommanderId;
}

export interface D151RouterPolicy extends Omit<D142RouterPolicy, 'routerId' | 'version' | 'routingTable' | 'd84RoutingTable' | 'trueSymmetricRoutingTable' | 'fallbackCommander'> {
  routerId: 'theater_meta_router_v3_hybrid';
  version: '3.1.0';
  routingTable: Readonly<Record<D97TheaterId, D151RoutedDoctrineId>>;
  d84RoutingTable: Readonly<Record<D84TheaterId, D151RoutedDoctrineId>>;
  trueSymmetricRoutingTable: Readonly<Record<D142TrueSymmetricArenaId, D151RoutedDoctrineId>>;
  fallbackCommander: D151RoutedDoctrineId;
}

export interface D151RouteResolution extends Omit<D142RouteResolution, 'selectedCommander'> {
  selectedCommander: D151RoutedDoctrineId;
}

export interface D151MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D151CommanderId;
  seat1: D151CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D151MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D151CommanderId;
  seat1: D151CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D151CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D151RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D151RoutedDoctrineId, number>>;
}

export interface D151StandingRow {
  commander: D151CommanderId;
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

export interface D151H2HRow {
  commanderA: D151CommanderId;
  commanderB: D151CommanderId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  exactBinomialP: number;
}

export interface D151ArenaBreakdownRow {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  commander: D151CommanderId;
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

export interface D151ArenaSeatBiasRow {
  games: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D151GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D151CandidateGate {
  commander: D151CommanderId;
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  gatesCleared: number;
  totalAstraGates: number;
  gate1EloCiSeparatedRulesAnchored: boolean;
  gate1EloCiSeparatedMeanAnchored: boolean;
  gate2WinRateGt50: boolean;
  gate3H2HBinomialPLt005: boolean;
  checks: D151GateCheck[];
}

export interface D151PromotionGate {
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  promotedCommander: D151CommanderId | null;
  safetyPass: boolean;
  safetyChecks: D151GateCheck[];
  candidates: D151CandidateGate[];
}

export interface D151ChampionshipReport {
  delivery: 'D151';
  routerId: 'theater_meta_router_v3_hybrid';
  routerDigest: string;
  symmetryFixActive: boolean;
  seeds: number[];
  arenas: D142TrueSymmetricArenaId[];
  commanders: D151CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  symmetricExecution: boolean;
  bootstrapReplicates: number;
  bootstrapMethod: 'seed_cluster_bootstrap';
  matchCount: number;
  standings: D151StandingRow[];
  headToHead: D151H2HRow[];
  byArena: D151ArenaBreakdownRow[];
  arenaSeatBias: Record<D142TrueSymmetricArenaId, D151ArenaSeatBiasRow>;
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D151PromotionGate;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}
