import type { D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142CommanderProfile,
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D157CommanderId =
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'theater_meta_router_v2'
  | 'rules_baseline';

export type D157RoutedDoctrineId =
  | 'attention_memory_v2'
  | 'attention_memory_v3'
  | 'rules_baseline';

export interface D157CommanderProfile extends Omit<D142CommanderProfile, 'id'> {
  id: D157CommanderId;
}

export interface D157MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D157CommanderId;
  seat1: D157CommanderId;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}

export interface D157MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D157CommanderId;
  seat1: D157CommanderId;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D157CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D157RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D157RoutedDoctrineId, number>>;
}

export interface D157StandingRow {
  commander: D157CommanderId;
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

export interface D157H2HRow {
  commanderA: D157CommanderId;
  commanderB: D157CommanderId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
  scoreRateA: number;
  decisiveWinRateA: number;
  exactBinomialP: number;
  eloDiffRulesAnchored: number;
  ciSeparatedRulesAnchored: boolean;
  ciSeparatedMeanAnchored: boolean;
}

export interface D157OverallSeatBias {
  games: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
}

export interface D157DeepDiveReport {
  delivery: 'D157';
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  routerV2Digest: string;
  symmetryFixesActive: {
    d143ChainFix: boolean;
    d149SupplyNeuralFix: boolean;
  };
  seeds: number[];
  commanders: D157CommanderId[];
  maxTicks: number;
  decisionIntervalTicks: number;
  symmetricExecution: boolean;
  bootstrapReplicates: number;
  bootstrapMethod: 'seed_cluster_bootstrap';
  matchCount: number;
  standings: D157StandingRow[];
  headToHead: D157H2HRow[];
  overallSeatBias: D157OverallSeatBias;
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  v3Parity: D142V3ParityCheck;
  reportDigest: string;
}
