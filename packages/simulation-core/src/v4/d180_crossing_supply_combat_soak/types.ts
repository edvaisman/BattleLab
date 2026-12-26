import type { D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D180CommanderId = 'theater_meta_router_v4' | 'rules_baseline';

export type D180MatchCategory = 'crossing_v4_vs_baseline' | 'supply_v4_vs_baseline';

export type D180RoutedDoctrineId =
  | 'rules_baseline'
  | 'trained_neural'
  | 'attention_memory_v2'
  | 'attention_memory_v3';

export interface D180MatchRequest {
  category: D180MatchCategory;
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D180CommanderId;
  seat1: D180CommanderId;
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
  snapshotIntervalTicks?: number;
}

export interface D180CombatProgressionSample {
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

export interface D180CheckpointVerification {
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

export interface D180MatchResult {
  category: D180MatchCategory;
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D180CommanderId;
  seat1: D180CommanderId;
  soldiersPerArmy: number;
  totalSoldiers: number;
  symmetricExecution: boolean;
  ticks: number;
  simSeconds: number;
  ticksCheckedForConservation: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D180CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D180RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D180RoutedDoctrineId, number>>;
  progression: D180CombatProgressionSample[];
  checkpoint: D180CheckpointVerification;
  elapsedMs: number;
}

export interface D180AggregateLatencyStats {
  count: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface D180SeatSwapSymmetryCheck {
  category: D180MatchCategory;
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

export interface D180ArenaOutcomeSummary {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  matches: number;
  totalCasualties: number;
  meanCasualtiesPerMatch: number;
  routerV4Wins: number;
  rulesBaselineWins: number;
  draws: number;
  seatSwapDigestsMatch: boolean;
  checkpointMatchesPassed: number;
  tickTimeMs: D180AggregateLatencyStats;
}

export interface D180CrossingSupplySoakSummary {
  totalMatches: number;
  totalSoldiersPerMatch: number;
  totalTicksSimulated: number;
  totalResumedTicksSimulated: number;
  totalAllTicksSimulated: number;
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
  crossingRecord: {
    routerV4Wins: number;
    rulesBaselineWins: number;
    draws: number;
  };
  supplyRecord: {
    routerV4Wins: number;
    rulesBaselineWins: number;
    draws: number;
  };
  perArena: D180ArenaOutcomeSummary[];
  tickTimeMs: D180AggregateLatencyStats;
  routerV4InferenceMs: D180AggregateLatencyStats;
  rulesBaselineInferenceMs: D180AggregateLatencyStats;
  totalElapsedMs: number;
}

export interface D180GateCheck {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface D180CrossingSupplySoakReport {
  delivery: 180;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  arenas: readonly D142TrueSymmetricArenaId[];
  championRouterId: 'theater_meta_router_v4';
  championRouterDigest: string;
  expectedChampionRouterDigest: string;
  championRouterDigestMatch: boolean;
  symmetricExecution: true;
  v3Parity: D142V3ParityCheck;
  matches: D180MatchResult[];
  seatSwapSymmetry: D180SeatSwapSymmetryCheck[];
  summary: D180CrossingSupplySoakSummary;
  gates: D180GateCheck[];
  allGatesPass: boolean;
  reportDigest: string;
}
