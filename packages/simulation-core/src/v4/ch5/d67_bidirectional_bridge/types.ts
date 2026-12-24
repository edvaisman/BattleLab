/**
 * Neon Delivery 67: Bidirectional Bridge Alternation & Live Engineer Integration.
 *
 * Strictly additive module closing D63's open traffic & engineering gaps:
 *  - Bidirectional priority waves for opposing columns on single-lane bridges
 *  - Starvation prevention via maxHoldTicks
 *  - Deterministic head-on deadlock detection & resolution
 *  - Automatic ford diversion for lower-priority traffic
 *  - Live integration with v4/s3/maneuver/engineers.ts and BattleSimulation
 *
 * ZERO process.env flags. Disabled by default; never alters V2/V3 defaults.
 */

export type CrossingDirection = 'northbound' | 'southbound';

export type TrafficPriorityClass =
  | 'retreating_wounded'
  | 'convoy'
  | 'relief_column'
  | 'standard';

export const TRAFFIC_PRIORITY_RANK: Readonly<Record<TrafficPriorityClass, number>> = Object.freeze({
  retreating_wounded: 0,
  convoy: 1,
  relief_column: 2,
  standard: 3,
});

export interface D67BridgeConfig {
  enabled: boolean;
  /** Maximum ticks a single wave direction may hold the bridge when opposing traffic is waiting. */
  maxHoldTicks: number;
  /** Minimum ticks a wave direction holds before normal switching (prevents flip-flop). */
  minWaveTicks: number;
  /** Stalled opposing-traffic ticks before deadlock detector forces deterministic resolution. */
  deadlockThresholdTicks: number;
  /** Max ticks permitted per crossing permit issued by the wave arbiter. */
  permitDurationTicks: number;
  /** Enable automatic diversion of lower-priority waiting formations to open fords. */
  enableFordDiversion: boolean;
  /** Distance from crossing centerline (m) within which formations join the bridge approach queue. */
  approachRadiusOffset: number;
  /** Lateral distance (m) from bridge centerline for queue membership. */
  approachLateralFactor: number;
  /** Max agents allowed inside the bridge deck mouth box during a single-lane wave. */
  singleLaneCapacity: number;
  /** Whether to log detailed arbiter events (bounded). */
  recordEvents: boolean;
}

export const DEFAULT_D67_BRIDGE_CONFIG: Readonly<D67BridgeConfig> = Object.freeze({
  enabled: false,
  maxHoldTicks: 60,
  minWaveTicks: 15,
  deadlockThresholdTicks: 24,
  permitDurationTicks: 40,
  enableFordDiversion: true,
  approachRadiusOffset: 42,
  approachLateralFactor: 1.5,
  singleLaneCapacity: 48,
  recordEvents: true,
});

export interface D67TrafficEntry {
  formationIdx: number;
  formationId: string;
  direction: CrossingDirection;
  priority: TrafficPriorityClass;
  priorityRank: number;
  enqueuedTick: number;
  crossed: boolean;
  divertedToCrossingId: string | null;
  waitTicks: number;
}

export interface D67BridgeWaveState {
  crossingId: string;
  activeDirection: CrossingDirection | null;
  waveStartedTick: number;
  lastProgressTick: number;
  stallTicks: number;
  lastNorthCount: number;
  lastSouthCount: number;
  lastOccupiedCount: number;
  /** Consecutive ticks the opposing direction has been waiting while active direction held the bridge. */
  opposingWaitTicks: number;
  /** Whether the bridge is currently blocked/closed waiting for engineer repair. */
  blockedForRepair: boolean;
  /** Active queue entries keyed by formationIdx. */
  waitingNorth: number[];
  waitingSouth: number[];
  /** Currently crossing formations granted wave permits. */
  activeCrossingFormations: number[];
}

export type D67EventKind =
  | 'wave_granted'
  | 'wave_switched_priority'
  | 'wave_switched_starvation'
  | 'deadlock_detected'
  | 'deadlock_resolved'
  | 'ford_diverted'
  | 'bridge_blocked_waiting_engineer'
  | 'bridge_reopened_after_repair'
  | 'no_alternate_failure'
  | 'formation_crossed';

export interface D67Event {
  tick: number;
  crossingId: string;
  kind: D67EventKind;
  direction?: CrossingDirection;
  formationIdx?: number;
  targetCrossingId?: string;
  detail: string;
}

export interface D67Metrics {
  waveSwitches: number;
  priorityGrants: number;
  starvationSwitches: number;
  deadlocksDetected: number;
  deadlocksResolved: number;
  fordDiversions: number;
  formationsCrossedBridge: number;
  formationsCrossedFord: number;
  totalWaitTicks: number;
  maxWaitTicks: number;
  peakQueueLength: number;
  noAlternateFailures: number;
  blockedBridgeTicks: number;
  engineerClearanceEvents: number;
  /** Ticks where opposing directions both had agents inside a single-lane bridge mouth simultaneously. */
  opposingMouthConflicts: number;
  /** Cumulative agent-steps rejected from closed/unauthorized crossing mouths. */
  guardedBlocks: number;
}

export interface D67BridgeState {
  config: D67BridgeConfig;
  waves: Record<string, D67BridgeWaveState>;
  /** Priority classification overrides keyed by formationIdx. */
  priorityOverrides: Record<number, TrafficPriorityClass>;
  /** Tracking per formationIdx. */
  entries: Record<number, D67TrafficEntry>;
  /** Crossing IDs designated as single-lane bridges managed by the arbiter. */
  managedBridgeIds: string[];
  /** Crossing IDs treated as destroyed/permanently unusable (failure case support). */
  destroyedCrossings: string[];
  /** Original crossing goal side per formationIdx (-1 = north, +1 = south). */
  originSide: Record<number, 1 | -1>;
  /** Target Z coordinate on far bank per formationIdx. */
  targetZ: Record<number, number>;
  /** Bounded audit log. */
  events: D67Event[];
  /** Deterministic counters. */
  metrics: D67Metrics;
  /** Last tick arbiter ran. */
  lastStepTick: number;
}

export function createD67Metrics(): D67Metrics {
  return {
    waveSwitches: 0,
    priorityGrants: 0,
    starvationSwitches: 0,
    deadlocksDetected: 0,
    deadlocksResolved: 0,
    fordDiversions: 0,
    formationsCrossedBridge: 0,
    formationsCrossedFord: 0,
    totalWaitTicks: 0,
    maxWaitTicks: 0,
    peakQueueLength: 0,
    noAlternateFailures: 0,
    blockedBridgeTicks: 0,
    engineerClearanceEvents: 0,
    opposingMouthConflicts: 0,
    guardedBlocks: 0,
  };
}

export function createD67BridgeState(partial?: Partial<D67BridgeConfig>): D67BridgeState {
  return {
    config: { ...DEFAULT_D67_BRIDGE_CONFIG, ...partial },
    waves: {},
    priorityOverrides: {},
    entries: {},
    managedBridgeIds: [],
    destroyedCrossings: [],
    originSide: {},
    targetZ: {},
    events: [],
    metrics: createD67Metrics(),
    lastStepTick: -1,
  };
}
