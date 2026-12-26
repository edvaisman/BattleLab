import type { D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D176CommanderId =
  | 'theater_meta_router_v4_v3'
  | 'theater_meta_router_v4'
  | 'rules_baseline';

export type D176MatchCategory = 'v4_vs_baseline' | 'v4v3_vs_v4';

export type D176RoutedDoctrineId =
  | 'rules_baseline'
  | 'trained_neural'
  | 'attention_memory_v2'
  | 'attention_memory_v3';

export interface D176MatchRequest {
  category: D176MatchCategory;
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D176CommanderId;
  seat1: D176CommanderId;
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
  snapshotIntervalTicks?: number;
}

export interface D176CombatProgressionSample {
  tick: number;
  alive: [number, number];
  fighting: [number, number];
  routing: [number, number];
  withdrawn: [number, number];
  casualties: [number, number];
  kills: [number, number];
  totalCasualties: number;
  avgMorale: [number, number];
  avgCohesion: [number, number];
  avgStamina: [number, number];
  controlTicks: [number, number];
}

export interface D176CheckpointVerification {
  checkpointTick: number;
  snapshotApproxBytes: number;
  primaryFinalDigest: string;
  resumedFinalDigest: string;
  bitExactMatch: boolean;
  primaryFinalAlive: number;
  resumedFinalAlive: number;
  primaryFinalDead: number;
  resumedFinalDead: number;
  primaryFinalWithdrawn: number;
  resumedFinalWithdrawn: number;
  primaryControlTicks: [number, number];
  resumedControlTicks: [number, number];
  primaryCasualties: [number, number];
  resumedCasualties: [number, number];
}

export interface D176MatchResult {
  category: D176MatchCategory;
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D176CommanderId;
  seat1: D176CommanderId;
  soldiersPerArmy: number;
  totalSoldiers: number;
  symmetricExecution: boolean;
  ticks: number;
  simSeconds: number;
  ticksCheckedForConservation: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D176CommanderId | 'draw';
  controlTicks: [number, number];
  casualties: [number, number];
  kills: [number, number];
  totalCasualties: number;
  casualtyRatePct: number;
  finalRouting: [number, number];
  finalAvgMorale: [number, number];
  finalAvgCohesion: [number, number];
  finalAvgStamina: [number, number];
  firstCasualtyTick: number | null;
  peakRoutingTotal: number;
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
  seat0RoutedCounts: Partial<Record<D176RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D176RoutedDoctrineId, number>>;
  progression: D176CombatProgressionSample[];
  checkpoint: D176CheckpointVerification;
  elapsedMs: number;
}

export interface D176AggregateLatencyStats {
  count: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface D176SeatSwapSymmetryCheck {
  category: D176MatchCategory;
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seatOrderADigest: string;
  seatOrderBDigest: string;
  digestsMatch: boolean;
  seatOrderACasualties: [number, number];
  seatOrderBCasualties: [number, number];
  seatOrderAControlTicks: [number, number];
  seatOrderBControlTicks: [number, number];
}

export interface D176DivisionCombatSoakSummary {
  totalMatches: number;
  totalSoldiersPerMatch: number;
  totalTicksSimulated: number;
  matchesWithCasualties: number;
  totalCasualtiesAcrossMatches: number;
  meanCasualtiesPerMatch: number;
  minCasualtiesInMatch: number;
  maxCasualtiesInMatch: number;
  checkpointMatchesPassed: number;
  checkpointMatchesTotal: number;
  seatSwapSymmetryChecked: number;
  seatSwapSymmetryMatched: number;
  totalConservationViolations: number;
  totalTrueDeadViolations: number;
  totalFogLeakViolations: number;
  totalNanInfinityViolations: number;
  v4VsBaselineRecord: {
    routerV4Wins: number;
    rulesBaselineWins: number;
    draws: number;
  };
  v4v3VsV4Record: {
    routerV4V3Wins: number;
    routerV4Wins: number;
    draws: number;
  };
  tickTimeMs: D176AggregateLatencyStats;
  routerV4V3InferenceMs: D176AggregateLatencyStats;
  routerV4InferenceMs: D176AggregateLatencyStats;
  rulesBaselineInferenceMs: D176AggregateLatencyStats;
  totalElapsedMs: number;
}

export interface D176GateCheck {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface D176DivisionCombatSoakReport {
  delivery: 176;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  arena: D142TrueSymmetricArenaId;
  championRouterId: 'theater_meta_router_v4';
  championRouterDigest: string;
  expectedChampionRouterDigest: string;
  championRouterDigestMatch: boolean;
  challengerRouterId: 'theater_meta_router_v4_v3';
  challengerRouterDigest: string;
  expectedChallengerRouterDigest: string;
  challengerRouterDigestMatch: boolean;
  symmetricExecution: true;
  v3Parity: D142V3ParityCheck;
  matches: D176MatchResult[];
  seatSwapSymmetry: D176SeatSwapSymmetryCheck[];
  summary: D176DivisionCombatSoakSummary;
  gates: D176GateCheck[];
  allGatesPass: boolean;
  reportDigest: string;
}
