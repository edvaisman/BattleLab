/**
 * Explicit, typed configuration and serializable state for V4 Movement,
 * Bridge Traffic & Formation Physics.
 *
 * CRITICAL V4 RULE: NO ambient process.env flags for gameplay.
 * Enable explicitly via enableV4Movement(sim, config) or typed config field.
 */

export interface V4MovementConfig {
  enabled: boolean;
  /** Penalty weight for queued/congested crossings and bottlenecks. */
  congestionWeight: number;
  /** Bonus weight for public forest cover along a route or crossing approach. */
  coverWeight: number;
  /** Penalty weight for steep terrain slopes along a route. */
  slopeWeight: number;
  /** Penalty weight for friendly-occupied lanes near a crossing or flank. */
  occupiedLaneWeight: number;
  /** Penalty weight for shallow-water fords relative to dry bridges. */
  shallowWaterWeight: number;
  /** Penalty weight for observed contested threat near a crossing. */
  contestedThreatWeight: number;
  /** Number of candidate angular arcs evaluated for safe retreat (18 verified). */
  retreatArcs: number;
  /** Ticks without >= 1.5m centroid progress before silent-stall triggers. */
  silentStallTicks: number;
  /** Enable deterministic bridge queue & opposing-traffic yield manager. */
  bridgeTrafficEnabled: boolean;
  /** Maximum ticks a formation waits in a yield state before deterministic advance. */
  maxYieldTicks: number;
  /** Ticks a formation commits to a chosen alternate crossing to prevent oscillation. */
  crossingCommitTicks: number;
}

export const DEFAULT_V4_MOVEMENT_CONFIG: Readonly<V4MovementConfig> = Object.freeze({
  enabled: false,
  congestionWeight: 1.0,
  coverWeight: 0.45,
  slopeWeight: 0.35,
  occupiedLaneWeight: 0.85,
  shallowWaterWeight: 0.55,
  contestedThreatWeight: 1.25,
  retreatArcs: 18,
  silentStallTicks: 90,
  bridgeTrafficEnabled: true,
  maxYieldTicks: 160,
  crossingCommitTicks: 180,
});

export interface CrossingChoice {
  crossingId: string;
  x: number;
  z: number;
  width: number;
  isBridge: boolean;
  rawDistance: number;
  footprintPenalty: number;
  slopePenalty: number;
  waterPenalty: number;
  coverBonus: number;
  occupiedLanePenalty: number;
  bottleneckPenalty: number;
  contestedPenalty: number;
  damaged: boolean;
  effectiveCost: number;
}

export interface CrossingDecision {
  chosen: CrossingChoice;
  shortest: CrossingChoice;
  switchedFromShortest: boolean;
  reason: string;
  options: CrossingChoice[];
}

export interface BridgeYieldLease {
  formationIdx: number;
  yieldToIdx: number;
  crossingId: string;
  sinceTick: number;
  expiresTick: number;
}

export interface FormationCrossingState {
  crossingId: string;
  committedUntil: number;
  lastPhase: string;
  oscillations: number;
  lastTransitionTick: number;
}

export interface FormationStallState {
  lastCheckX: number;
  lastCheckZ: number;
  lastProgressTick: number;
  consecutiveStalls: number;
  totalSilentStalls: number;
}

export interface V4MovementMetrics {
  routesPlanned: number;
  alternateCrossingsChosen: number;
  shortestAvoidedCount: number;
  damagedReroutes: number;
  invalidStepsPrevented: number;
  congestionTicks: number;
  yieldTicks: number;
  deadlocksPrevented: number;
  lockedPartnersBroken: number;
  recoveryLoopsBroken: number;
  queueReleases: number;
  chokeEntries: number;
  retreatsEvaluated: number;
  retreatsCovered: number;
  silentStallsDetected: number;
  stallRecoveries: number;
}

export interface V4MovementState {
  config: V4MovementConfig;
  /** Crossing IDs explicitly marked damaged/blocked (serializable array). */
  damagedCrossings: string[];
  /** Per-crossing deterministic queue of formation indices (crossingId -> sorted FIFO). */
  queues: Record<string, number[]>;
  /** Active opposing-traffic yield leases (keyed by formationIdx string). */
  yields: Record<string, BridgeYieldLease>;
  /** Per-formation crossing commitment & oscillation tracking. */
  crossings: Record<string, FormationCrossingState>;
  /** Per-formation silent-stall tracking. */
  stalls: Record<string, FormationStallState>;
  /** Deterministic cumulative telemetry counters. */
  metrics: V4MovementMetrics;
  /** Last tick bridge traffic state was updated. */
  lastTrafficTick: number;
}

export type V4MovementSnapshot = V4MovementState;

export function createV4MovementMetrics(): V4MovementMetrics {
  return {
    routesPlanned: 0,
    alternateCrossingsChosen: 0,
    shortestAvoidedCount: 0,
    damagedReroutes: 0,
    invalidStepsPrevented: 0,
    congestionTicks: 0,
    yieldTicks: 0,
    deadlocksPrevented: 0,
    lockedPartnersBroken: 0,
    recoveryLoopsBroken: 0,
    queueReleases: 0,
    chokeEntries: 0,
    retreatsEvaluated: 0,
    retreatsCovered: 0,
    silentStallsDetected: 0,
    stallRecoveries: 0,
  };
}

export function createV4MovementState(partial?: Partial<V4MovementConfig>): V4MovementState {
  return {
    config: { ...DEFAULT_V4_MOVEMENT_CONFIG, ...partial },
    damagedCrossings: [],
    queues: {},
    yields: {},
    crossings: {},
    stalls: {},
    metrics: createV4MovementMetrics(),
    lastTrafficTick: -1,
  };
}

export function cloneV4MovementState(state: V4MovementState): V4MovementState {
  const queues: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(state.queues)) queues[k] = v.slice();
  const yields: Record<string, BridgeYieldLease> = {};
  for (const [k, v] of Object.entries(state.yields)) yields[k] = { ...v };
  const crossings: Record<string, FormationCrossingState> = {};
  for (const [k, v] of Object.entries(state.crossings)) crossings[k] = { ...v };
  const stalls: Record<string, FormationStallState> = {};
  for (const [k, v] of Object.entries(state.stalls)) stalls[k] = { ...v };
  return {
    config: { ...state.config },
    damagedCrossings: state.damagedCrossings.slice(),
    queues,
    yields,
    crossings,
    stalls,
    metrics: { ...state.metrics },
    lastTrafficTick: state.lastTrafficTick,
  };
}
