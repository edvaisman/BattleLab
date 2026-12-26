import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142CommanderProfile,
  D142RouteResolution,
  D142RouterPolicy,
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D158CommanderId =
  | 'theater_meta_router_v4'
  | 'theater_meta_router_v4_v3'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D158SharedCommanderId =
  | 'theater_meta_router_v4'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D158RoutedDoctrineId =
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D158RouterV4V3DoctrineId =
  | 'attention_memory_v3'
  | 'rules_baseline';

export interface D158CommanderProfile extends Omit<D142CommanderProfile, 'id'> {
  id: D158CommanderId;
}

export interface D158RouterV4V3Policy
  extends Omit<
    D142RouterPolicy,
    | 'routerId'
    | 'version'
    | 'routingTable'
    | 'd84RoutingTable'
    | 'trueSymmetricRoutingTable'
    | 'fallbackCommander'
  > {
  routerId: 'theater_meta_router_v4_v3';
  version: '4.3.0';
  routingTable: Readonly<Record<D97TheaterId, D158RouterV4V3DoctrineId>>;
  d84RoutingTable: Readonly<Record<D84TheaterId, D158RouterV4V3DoctrineId>>;
  trueSymmetricRoutingTable: Readonly<Record<D142TrueSymmetricArenaId, D158RouterV4V3DoctrineId>>;
  fallbackCommander: D158RouterV4V3DoctrineId;
}

export interface D158RouteV4V3Resolution extends Omit<D142RouteResolution, 'selectedCommander'> {
  selectedCommander: D158RouterV4V3DoctrineId;
}

export interface D158MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D158CommanderId;
  seat1: D158CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D158MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D158CommanderId;
  seat1: D158CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D158CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D158RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D158RoutedDoctrineId, number>>;
}

export interface D158StandingRow<TCommander extends string = D158CommanderId> {
  commander: TCommander;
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

export interface D158H2HRow<TCommander extends string = D158CommanderId> {
  commanderA: TCommander;
  commanderB: TCommander;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  exactBinomialP: number;
}

export interface D158ArenaBreakdownRow<TCommander extends string = D158CommanderId> {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  commander: TCommander;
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

export interface D158ArenaSeatBiasRow {
  games: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D158GateCheck {
  name: string;
  pass: boolean;
  value: string;
  threshold: string;
}

export interface D158CandidateGate<TCommander extends string = D158CommanderId> {
  commander: TCommander;
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  gatesCleared: number;
  totalAstraGates: number;
  gate1EloCiSeparatedRulesAnchored: boolean;
  gate1EloCiSeparatedMeanAnchored: boolean;
  gate2WinRateGt50: boolean;
  gate3H2HBinomialPLt005: boolean;
  checks: D158GateCheck[];
}

export interface D158PromotionGate<TCommander extends string = D158CommanderId> {
  verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
  promotedCommander: TCommander | null;
  safetyPass: boolean;
  safetyChecks: D158GateCheck[];
  candidates: D158CandidateGate<TCommander>[];
}

export interface D158FreshReport {
  delivery: 'D158';
  phase: 'fresh_12seed';
  routerV4Digest: string;
  routerV4V3Digest: string;
  symmetryFixesActive: {
    d143ChainFix: boolean;
    d149SupplyNeuralFix: boolean;
  };
  seeds: number[];
  arenas: D142TrueSymmetricArenaId[];
  commanders: D158CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  symmetricExecution: boolean;
  bootstrapReplicates: number;
  bootstrapMethod: 'seed_cluster_bootstrap';
  matchCount: number;
  standings: D158StandingRow<D158CommanderId>[];
  headToHead: D158H2HRow<D158CommanderId>[];
  byArena: D158ArenaBreakdownRow<D158CommanderId>[];
  arenaSeatBias: Record<D142TrueSymmetricArenaId, D158ArenaSeatBiasRow>;
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D158PromotionGate<D158CommanderId>;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}

export interface D158PooledReport {
  delivery: 'D158';
  phase: 'pooled_24seed_d155_plus_d158';
  sourceDeliveries: ['D155', 'D158'];
  d155PerSeedMatchesIncluded: false;
  routerV4Digest: string;
  symmetryFixesActive: {
    d143ChainFix: boolean;
    d149SupplyNeuralFix: boolean;
  };
  seeds: number[];
  d155Seeds: number[];
  d158Seeds: number[];
  arenas: D142TrueSymmetricArenaId[];
  commanders: D158SharedCommanderId[];
  totalLiveMatchesAcrossBothDeliveries: number;
  sharedPairMatchCount: number;
  bootstrapReplicates: number;
  bootstrapMethod: 'hybrid_d158_seed_cluster_plus_d155_aggregate_binomial';
  standings: D158StandingRow<D158SharedCommanderId>[];
  headToHead: D158H2HRow<D158SharedCommanderId>[];
  byArenaAllGames: D158ArenaBreakdownRow<D158SharedCommanderId>[];
  arenaSeatBiasAllGames: Record<D142TrueSymmetricArenaId, D158ArenaSeatBiasRow>;
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  promotionGate: D158PromotionGate<D158SharedCommanderId>;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}

export interface D158ConfirmationReport {
  delivery: 'D158';
  fresh12Seed: D158FreshReport;
  pooled24Seed: D158PooledReport;
  reportDigest: string;
}
