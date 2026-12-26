import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142CommanderProfile,
  D142RouteResolution,
  D142RouterPolicy,
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D155CommanderId =
  | 'theater_meta_router_v4'
  | 'rules_baseline'
  | 'theater_meta_router_v3_plus'
  | 'attention_memory_v2';

export type D155RoutedDoctrineId =
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D155RouterV4DoctrineId =
  | 'attention_memory_v2'
  | 'rules_baseline';

export interface D155CommanderProfile extends Omit<D142CommanderProfile, 'id'> {
  id: D155CommanderId;
}

export interface D155RouterPolicy
  extends Omit<
    D142RouterPolicy,
    | 'routerId'
    | 'version'
    | 'routingTable'
    | 'd84RoutingTable'
    | 'trueSymmetricRoutingTable'
    | 'fallbackCommander'
  > {
  routerId: 'theater_meta_router_v4';
  version: '4.0.0';
  routingTable: Readonly<Record<D97TheaterId, D155RouterV4DoctrineId>>;
  d84RoutingTable: Readonly<Record<D84TheaterId, D155RouterV4DoctrineId>>;
  trueSymmetricRoutingTable: Readonly<Record<D142TrueSymmetricArenaId, D155RouterV4DoctrineId>>;
  fallbackCommander: D155RouterV4DoctrineId;
}

export interface D155RouteResolution extends Omit<D142RouteResolution, 'selectedCommander'> {
  selectedCommander: D155RouterV4DoctrineId;
}

export interface D155MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D155CommanderId;
  seat1: D155CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D155MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D155CommanderId;
  seat1: D155CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D155CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D155RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D155RoutedDoctrineId, number>>;
}

export interface D155StandingRow {
  commander: D155CommanderId;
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

export interface D155H2HRow {
  commanderA: D155CommanderId;
  commanderB: D155CommanderId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  exactBinomialP: number;
}

export interface D155ArenaBreakdownRow {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  commander: D155CommanderId;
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

export interface D155ArenaSeatBiasRow {
  games: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D155GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D155CandidateGate {
  commander: D155CommanderId;
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  gatesCleared: number;
  totalAstraGates: number;
  gate1EloCiSeparatedRulesAnchored: boolean;
  gate1EloCiSeparatedMeanAnchored: boolean;
  gate2WinRateGt50: boolean;
  gate3H2HBinomialPLt005: boolean;
  checks: D155GateCheck[];
}

export interface D155PromotionGate {
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  promotedCommander: D155CommanderId | null;
  safetyPass: boolean;
  safetyChecks: D155GateCheck[];
  candidates: D155CandidateGate[];
}

export interface D155ChampionshipReport {
  delivery: 'D155';
  routerId: 'theater_meta_router_v4';
  routerDigest: string;
  v3PlusRouterDigest: string;
  symmetryFixesActive: {
    d143ChainFix: boolean;
    d149SupplyNeuralFix: boolean;
  };
  seeds: number[];
  arenas: D142TrueSymmetricArenaId[];
  commanders: D155CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  symmetricExecution: boolean;
  bootstrapReplicates: number;
  bootstrapMethod: 'seed_cluster_bootstrap';
  matchCount: number;
  standings: D155StandingRow[];
  headToHead: D155H2HRow[];
  byArena: D155ArenaBreakdownRow[];
  arenaSeatBias: Record<D142TrueSymmetricArenaId, D155ArenaSeatBiasRow>;
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D155PromotionGate;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}
