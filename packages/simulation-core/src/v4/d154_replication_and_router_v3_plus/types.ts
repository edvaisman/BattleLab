import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142CommanderProfile,
  D142RouteResolution,
  D142RouterPolicy,
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D154CommanderId =
  | 'theater_meta_router_v3_plus'
  | 'theater_meta_router_v3_hybrid'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D154RoutedDoctrineId =
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'rules_baseline';

export interface D154CommanderProfile extends Omit<D142CommanderProfile, 'id'> {
  id: D154CommanderId;
}

export interface D154RouterPolicy
  extends Omit<
    D142RouterPolicy,
    | 'routerId'
    | 'version'
    | 'routingTable'
    | 'd84RoutingTable'
    | 'trueSymmetricRoutingTable'
    | 'fallbackCommander'
  > {
  routerId: 'theater_meta_router_v3_plus';
  version: '3.2.0';
  routingTable: Readonly<Record<D97TheaterId, D154RoutedDoctrineId>>;
  d84RoutingTable: Readonly<Record<D84TheaterId, D154RoutedDoctrineId>>;
  trueSymmetricRoutingTable: Readonly<Record<D142TrueSymmetricArenaId, D154RoutedDoctrineId>>;
  fallbackCommander: D154RoutedDoctrineId;
}

export interface D154RouteResolution extends Omit<D142RouteResolution, 'selectedCommander'> {
  selectedCommander: D154RoutedDoctrineId;
}

export interface D154MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D154CommanderId;
  seat1: D154CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D154MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D154CommanderId;
  seat1: D154CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D154CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D154RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D154RoutedDoctrineId, number>>;
}

export interface D154StandingRow {
  commander: D154CommanderId;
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

export interface D154H2HRow {
  commanderA: D154CommanderId;
  commanderB: D154CommanderId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  exactBinomialP: number;
}

export interface D154ArenaBreakdownRow {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  commander: D154CommanderId;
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

export interface D154ArenaSeatBiasRow {
  games: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D154GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D154CandidateGate {
  commander: D154CommanderId;
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  gatesCleared: number;
  totalAstraGates: number;
  gate1EloCiSeparatedRulesAnchored: boolean;
  gate1EloCiSeparatedMeanAnchored: boolean;
  gate2WinRateGt50: boolean;
  gate3H2HBinomialPLt005: boolean;
  checks: D154GateCheck[];
}

export interface D154PromotionGate {
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  promotedCommander: D154CommanderId | null;
  safetyPass: boolean;
  safetyChecks: D154GateCheck[];
  candidates: D154CandidateGate[];
}

export interface D154ChampionshipReport {
  delivery: 'D154';
  routerId: 'theater_meta_router_v3_plus';
  routerDigest: string;
  hybridRouterDigest: string;
  symmetryFixesActive: {
    d143ChainFix: boolean;
    d149SupplyNeuralFix: boolean;
  };
  seeds: number[];
  arenas: D142TrueSymmetricArenaId[];
  commanders: D154CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  symmetricExecution: boolean;
  bootstrapReplicates: number;
  bootstrapMethod: 'seed_cluster_bootstrap';
  matchCount: number;
  standings: D154StandingRow[];
  headToHead: D154H2HRow[];
  byArena: D154ArenaBreakdownRow[];
  arenaSeatBias: Record<D142TrueSymmetricArenaId, D154ArenaSeatBiasRow>;
  supplySeat0BiasBeforeD149: number;
  supplySeat0BiasDeltaVsD151: number;
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D154PromotionGate;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}
