import type { D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type { D155RoutedDoctrineId } from '../d155_router_v4_championship/types.js';
import type { D158RouterV4V3DoctrineId } from '../d158_24seed_router_v4_confirmation/types.js';

export type D174CommanderId =
  | 'theater_meta_router_v4_v3'
  | 'theater_meta_router_v4'
  | 'rules_baseline';

export type D174RoutedDoctrineId = D155RoutedDoctrineId | D158RouterV4V3DoctrineId;

export type D174MatchCategory = 'challenger_vs_baseline' | 'h2h_ridge';

export interface D174MatchRequest {
  category: D174MatchCategory;
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D174CommanderId;
  seat1: D174CommanderId;
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
}

export interface D174CheckpointVerification {
  checkpointTick: number;
  snapshotApproxBytes: number;
  primaryFinalDigest: string;
  resumedFinalDigest: string;
  bitExactMatch: boolean;
  primaryFinalAlive: number;
  resumedFinalAlive: number;
  primaryFinalDead: number;
  resumedFinalDead: number;
  primaryControlTicks: [number, number];
  resumedControlTicks: [number, number];
}

export interface D174MatchResult {
  category: D174MatchCategory;
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D174CommanderId;
  seat1: D174CommanderId;
  soldiersPerArmy: number;
  totalSoldiers: number;
  symmetricExecution: boolean;
  ticks: number;
  ticksCheckedForConservation: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D174CommanderId | 'draw';
  controlTicks: [number, number];
  casualties: [number, number];
  finalAlive: number;
  finalDead: number;
  finalWithdrawn: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanInfinityViolations: number;
  tickTimeMeanMs: number;
  tickTimeP95Ms: number;
  tickTimeMaxMs: number;
  seat0LatencyMeanMs: number;
  seat0LatencyP95Ms: number;
  seat0LatencyMaxMs: number;
  seat1LatencyMeanMs: number;
  seat1LatencyP95Ms: number;
  seat1LatencyMaxMs: number;
  seat0DecisionCount: number;
  seat1DecisionCount: number;
  seat0RoutedCounts: Partial<Record<D174RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D174RoutedDoctrineId, number>>;
  checkpoint: D174CheckpointVerification;
  elapsedMs: number;
}

export interface D174AggregateLatencyStats {
  count: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface D174SeatSwapSymmetryCheck {
  arena: 'v4_true_symmetric_crossing' | 'v4_true_symmetric_supply';
  seed: number;
  seatOrderADigest: string;
  seatOrderBDigest: string;
  identicalDigests: boolean;
}

export interface D174DivisionSoakSummary {
  totalMatches: number;
  challengerVsBaselineMatches: number;
  ridgeH2HMatches: number;
  totalSoldiersPerMatch: number;
  totalTicksSimulated: number;
  checkpointMatchesPassed: number;
  checkpointMatchesTotal: number;
  totalConservationViolations: number;
  totalTrueDeadViolations: number;
  totalFogLeakViolations: number;
  totalNanInfinityViolations: number;
  challengerVsBaselineRecord: {
    routerV4V3Wins: number;
    rulesBaselineWins: number;
    draws: number;
  };
  ridgeH2HRecord: {
    routerV4V3Wins: number;
    routerV4Wins: number;
    draws: number;
  };
  seatSwapSymmetryPassed: number;
  seatSwapSymmetryTotal: number;
  tickTimeMs: D174AggregateLatencyStats;
  routerV4V3InferenceMs: D174AggregateLatencyStats;
  routerV4InferenceMs: D174AggregateLatencyStats;
  rulesBaselineInferenceMs: D174AggregateLatencyStats;
  totalElapsedMs: number;
}

export interface D174GateCheck {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface D174DivisionSoakReport {
  delivery: 174;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  challengerRouterId: 'theater_meta_router_v4_v3';
  challengerRouterDigest: string;
  expectedChallengerRouterDigest: string;
  challengerRouterDigestMatch: boolean;
  championRouterId: 'theater_meta_router_v4';
  championRouterDigest: string;
  expectedChampionRouterDigest: string;
  championRouterDigestMatch: boolean;
  symmetricExecution: true;
  v3Parity: D142V3ParityCheck;
  seatSwapSymmetry: D174SeatSwapSymmetryCheck[];
  matches: D174MatchResult[];
  summary: D174DivisionSoakSummary;
  gates: D174GateCheck[];
  allGatesPass: boolean;
  reportDigest: string;
}
