import type { D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D188CommanderId =
  | 'theater_meta_router_v4'
  | 'theater_meta_router_v4_v3';

export type D188RoutedDoctrineId =
  | 'rules_baseline'
  | 'trained_neural'
  | 'attention_memory_v2'
  | 'attention_memory_v3';

export interface D188MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D188CommanderId;
  seat1: D188CommanderId;
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTicks?: readonly number[];
  decisionIntervalTicks?: number;
  snapshotIntervalTicks?: number;
}

export interface D188CombatProgressionSample {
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

export interface D188MemorySnapshot {
  tick: number;
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  rssMb: number;
  heapUsedMb: number;
}

export interface D188MemoryGrowthSummary {
  start: D188MemorySnapshot;
  mid: D188MemorySnapshot;
  end: D188MemorySnapshot;
  rssDeltaStartToMidMb: number;
  rssDeltaStartToEndMb: number;
  rssDeltaMidToEndMb: number;
  heapUsedDeltaStartToMidMb: number;
  heapUsedDeltaStartToEndMb: number;
  heapUsedDeltaMidToEndMb: number;
  boundedGrowthPass: boolean;
}

export interface D188AggregateLatencyStats {
  count: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface D188QuarterLatencyStats {
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  tickStart: number;
  tickEnd: number;
  count: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface D188CheckpointLegResult {
  fromTick: number;
  toTick: number;
  snapshotApproxBytes: number;
  primaryDigestAtTarget: string;
  resumedDigestAtTarget: string;
  bitExactMatch: boolean;
  primaryAlive: number;
  resumedAlive: number;
  primaryDead: number;
  resumedDead: number;
  primaryWithdrawn: number;
  resumedWithdrawn: number;
  primaryControlTicks: [number, number];
  resumedControlTicks: [number, number];
  primaryCasualties: [number, number];
  resumedCasualties: [number, number];
  elapsedMs: number;
}

export interface D188CheckpointChainVerification {
  checkpointTicks: number[];
  chainMode: 'chained_sequential_resume';
  legs: D188CheckpointLegResult[];
  allLegsBitExact: boolean;
  finalChainedDigestMatch: boolean;
  primaryFinalDigest: string;
  chainedFinalDigest: string;
}

export interface D188MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D188CommanderId;
  seat1: D188CommanderId;
  soldiersPerArmy: number;
  totalSoldiers: number;
  symmetricExecution: true;
  ticks: number;
  simSeconds: number;
  ticksCheckedForConservation: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D188CommanderId | 'draw';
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
  quarterLatency: D188QuarterLatencyStats[];
  seat0LatencyMeanMs: number;
  seat0LatencyP95Ms: number;
  seat0LatencyMaxMs: number;
  seat1LatencyMeanMs: number;
  seat1LatencyP95Ms: number;
  seat1LatencyMaxMs: number;
  seat0DecisionCount: number;
  seat1DecisionCount: number;
  seat0RoutedCounts: Partial<Record<D188RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D188RoutedDoctrineId, number>>;
  memory: D188MemoryGrowthSummary;
  progression: D188CombatProgressionSample[];
  checkpointChain: D188CheckpointChainVerification;
  primaryFinalDigest: string;
  elapsedMs: number;
}

export interface D188SeatSwapSymmetryCheck {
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

export interface D188ArenaSummary {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  matches: number;
  ticksSimulated: number;
  chainedResumeTicks: number;
  totalCasualties: number;
  meanCasualtiesPerMatch: number;
  casualtyRatePct: number;
  firstCasualtyTick: number | null;
  peakRoutingTotal: number;
  symmetryDigestMatch: boolean;
  symmetryDigest: string;
  tickTimeMs: D188AggregateLatencyStats;
  quarterLatencyMs: D188QuarterLatencyStats[];
  checkpointMatchesPassed: number;
  checkpointLegsPassed: number;
  checkpointLegsTotal: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanInfinityViolations: number;
  maxRssDeltaStartToEndMb: number;
  maxHeapUsedDeltaStartToEndMb: number;
}

export interface D188MarathonSoakSummary {
  totalMatches: number;
  totalArenas: number;
  totalSoldiersPerMatch: number;
  totalTicksSimulated: number;
  totalChainedResumeTicks: number;
  matchesWithCasualties: number;
  totalCasualtiesAcrossMatches: number;
  meanCasualtiesPerMatch: number;
  minCasualtiesInMatch: number;
  maxCasualtiesInMatch: number;
  checkpointMatchesPassed: number;
  checkpointMatchesTotal: number;
  totalCheckpointLegsPassed: number;
  totalCheckpointLegs: number;
  seatSwapSymmetryChecked: number;
  seatSwapSymmetryMatched: number;
  totalConservationViolations: number;
  totalTrueDeadViolations: number;
  totalFogLeakViolations: number;
  totalNanInfinityViolations: number;
  record: {
    routerV4Wins: number;
    routerV4V3Wins: number;
    draws: number;
  };
  tickTimeMs: D188AggregateLatencyStats;
  quarterLatencyMs: D188QuarterLatencyStats[];
  routerV4InferenceMs: D188AggregateLatencyStats;
  routerV4V3InferenceMs: D188AggregateLatencyStats;
  maxRssDeltaStartToEndMb: number;
  maxHeapUsedDeltaStartToEndMb: number;
  perArena: D188ArenaSummary[];
  totalElapsedMs: number;
}

export interface D188GateCheck {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface D188CrossingSupplyMarathonReport {
  delivery: 188;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  arenas: D142TrueSymmetricArenaId[];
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
  matches: D188MatchResult[];
  seatSwapSymmetry: D188SeatSwapSymmetryCheck[];
  summary: D188MarathonSoakSummary;
  gates: D188GateCheck[];
  allGatesPass: boolean;
  marathonDigest: string;
  reportDigest: string;
}
