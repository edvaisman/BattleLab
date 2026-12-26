import type { D97TheaterId } from '../d130_router_v2_tournament/types.js';
import type {
  D142TrueSymmetricArenaId,
  D142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type { D155RoutedDoctrineId } from '../d155_router_v4_championship/types.js';

export type D170CommanderId = 'theater_meta_router_v4' | 'rules_baseline';

export interface D170MatchRequest {
  arena: D142TrueSymmetricArenaId;
  seed: number;
  seat0: D170CommanderId;
  seat1: D170CommanderId;
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
}

export interface D170CheckpointVerification {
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

export interface D170MatchResult {
  arena: D142TrueSymmetricArenaId;
  logicalTheater: D97TheaterId;
  seed: number;
  seat0: D170CommanderId;
  seat1: D170CommanderId;
  soldiersPerArmy: number;
  totalSoldiers: number;
  symmetricExecution: boolean;
  ticks: number;
  ticksCheckedForConservation: number;
  winnerArmyId: -1 | 0 | 1;
  winnerCommander: D170CommanderId | 'draw';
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
  seat0RoutedCounts: Partial<Record<D155RoutedDoctrineId, number>>;
  seat1RoutedCounts: Partial<Record<D155RoutedDoctrineId, number>>;
  checkpoint: D170CheckpointVerification;
  elapsedMs: number;
}

export interface D170AggregateLatencyStats {
  count: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface D170DivisionSoakSummary {
  totalMatches: number;
  totalSoldiersPerMatch: number;
  totalTicksSimulated: number;
  checkpointMatchesPassed: number;
  checkpointMatchesTotal: number;
  totalConservationViolations: number;
  totalTrueDeadViolations: number;
  totalFogLeakViolations: number;
  totalNanInfinityViolations: number;
  routerV4Wins: number;
  rulesBaselineWins: number;
  draws: number;
  tickTimeMs: D170AggregateLatencyStats;
  routerV4InferenceMs: D170AggregateLatencyStats;
  rulesBaselineInferenceMs: D170AggregateLatencyStats;
  totalElapsedMs: number;
}

export interface D170GateCheck {
  id: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface D170DivisionSoakReport {
  delivery: 170;
  deliveryId: string;
  seedMin: number;
  seedMax: number;
  routerId: 'theater_meta_router_v4';
  routerDigest: string;
  expectedRouterDigest: string;
  routerDigestMatch: boolean;
  symmetricExecution: true;
  v3Parity: D142V3ParityCheck;
  matches: D170MatchResult[];
  summary: D170DivisionSoakSummary;
  gates: D170GateCheck[];
  allGatesPass: boolean;
  reportDigest: string;
}
