import type { D113CommanderProfile } from '../d113_attention_memory_v3/index.js';
import type { D84TheaterId, D97TheaterId } from '../d130_router_v2_tournament/types.js';

export type D142TrueSymmetricArenaId =
  | 'v4_true_symmetric_crossing'
  | 'v4_true_symmetric_ridge'
  | 'v4_true_symmetric_supply';

export type D142RoutedDoctrineId =
  | 'rules_baseline'
  | 'attention_memory_v3'
  | 'attention_memory_v2';

export type D142CommanderId =
  | 'theater_meta_router_v3'
  | 'theater_meta_router_v2'
  | 'attention_memory_v3'
  | 'attention_memory_v2'
  | 'rules_baseline';

export type D142CommanderProfile = Omit<D113CommanderProfile, 'id'> & {
  id: D142CommanderId;
};

export interface D142RouteResolution {
  selectedCommander: D142RoutedDoctrineId;
  usedFallback: boolean;
  theaterKey: string;
  routerDigest: string;
}

export interface D142RouterPolicy {
  routerId: 'theater_meta_router_v3';
  version: '3.0.0';
  routingTable: Readonly<Record<D97TheaterId, D142RoutedDoctrineId>>;
  d84RoutingTable: Readonly<Record<D84TheaterId, D142RoutedDoctrineId>>;
  trueSymmetricRoutingTable: Readonly<Record<D142TrueSymmetricArenaId, D142RoutedDoctrineId>>;
  fallbackCommander: D142RoutedDoctrineId;
  routerDigest: string;
}

export interface D142SpawnAsymmetry {
  maxAbsDx: number;
  maxAbsDz: number;
  pairCount: number;
}

export interface D142MirrorMatchRow {
  arena: 'crossing' | 'supply';
  mode: 'before' | 'after';
  seed: number;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  controlTicks: [number, number];
  controlDiffSeat0MinusSeat1: number;
  casualties: [number, number];
  casualtyDiffSeat0MinusSeat1: number;
  scoreMarginSeat0MinusSeat1: number;
  spawnMaxAbsDx: number;
  spawnMaxAbsDz: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
}

export interface D142MirrorBatchSummary {
  arena: 'crossing' | 'supply';
  mode: 'before' | 'after';
  scenarioId: string;
  symmetricExecution: boolean;
  seeds: readonly number[];
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
  meanCtrlDiff: number;
  meanCasDiff: number;
  meanMargin: number;
  maxSpawnAbsDx: number;
  maxSpawnAbsDz: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
  rows: D142MirrorMatchRow[];
}

export interface D142V3ParityCheck {
  seed: number;
  tick: number;
  digest: string;
  expected: string;
  pass: boolean;
}

export interface D142SymmetryAuditReport {
  delivery: 142;
  seedMin: number;
  seedMax: number;
  crossingBefore: D142MirrorBatchSummary;
  crossingAfter: D142MirrorBatchSummary;
  supplyBefore: D142MirrorBatchSummary;
  supplyAfter: D142MirrorBatchSummary;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}

export interface D142MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D142CommanderId;
  seat1: D142CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D142MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D142CommanderId;
  seat1: D142CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D142CommanderId | 'draw';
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

export interface D142StandingRow {
  commander: D142CommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  winRateCi95: [number, number];
  elo: number;
  eloCi95: [number, number];
  meanMargin: number;
  seat0Games: number;
  seat0Wins: number;
  seat1Games: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D142H2HRow {
  a: D142CommanderId;
  b: D142CommanderId;
  games: number;
  aWins: number;
  draws: number;
  bWins: number;
  aScoreRate: number;
  exactBinomialP: number;
  aMeanMargin: number;
  ciSeparated: boolean;
}

export interface D142ArenaBreakdownRow {
  arena: D142TrueSymmetricArenaId;
  commander: D142CommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  meanMargin: number;
  seat0Bias: number;
}

export interface D142PromotionGate {
  pass: boolean;
  checks: {
    name: string;
    pass: boolean;
    value: string;
    threshold: string;
  }[];
}

export interface D142TournamentReport {
  delivery: 142;
  seeds: readonly number[];
  arenas: readonly D142TrueSymmetricArenaId[];
  commanders: readonly D142CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  matchCount: number;
  routerV3Digest: string;
  standings: D142StandingRow[];
  headToHead: D142H2HRow[];
  byArena: D142ArenaBreakdownRow[];
  arenaSeatBias: Record<D142TrueSymmetricArenaId, {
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
  promotionGate: D142PromotionGate;
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}
