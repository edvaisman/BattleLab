/**
 * Delivery 63 ("Choke-Point Throughput & Engineer Convoy Recovery")
 * Strictly additive module under v4/ch5/d63_choke_recovery/.
 * No environment-variable flags. Deterministic seed-driven execution.
 * Seed partition: 131,000,000-131,999,999 (dev: 131,000,000-131,849,999; sealed: 131,850,000-131,999,999).
 */

export type ScenarioKind = 'clear_road' | 'choke_point' | 'road_cut_after_departure';

export type UnitKind = 'infantry' | 'cavalry' | 'scout' | 'wagon';

export type FormationMode = 'column' | 'line' | 'screen';

export type MovementPrimitive =
  | 'bridge_traffic_control'
  | 'staggered_routes'
  | 'passing_lanes'
  | 'infantry_screens'
  | 'mounted_scouts'
  | 'column_to_line'
  | 'regroup_points'
  | 'convoy_reroute';

export const ALL_MOVEMENT_PRIMITIVES: readonly MovementPrimitive[] = Object.freeze([
  'bridge_traffic_control',
  'staggered_routes',
  'passing_lanes',
  'infantry_screens',
  'mounted_scouts',
  'column_to_line',
  'regroup_points',
  'convoy_reroute',
]);

export interface D63Features {
  /** Dynamic alternate-ford / parallel-crossing dispatch when bridge queue wait exceeds threshold. */
  dynamicAlternateFord: boolean;
  /** Multi-file priority convoy scheduling with headway batching & anti-starvation aging. */
  multiFileConvoyScheduling: boolean;
  /** Interruptible engineer recovery of halted convoys preserving partial progress. */
  engineerConvoyRecovery: boolean;
}

export interface D63RecoveryConfig {
  /** Consecutive or cumulative bridge wait ticks before dispatching a unit to the alternate ford. */
  fordDispatchWaitThreshold: number;
  /** Maximum number of same-direction units permitted in a multi-file crossing wave. */
  multiFileMaxWave: number;
  /** Minimum longitudinal headway (m) between units sharing a single-lane crossing wave. */
  multiFileHeadwayMeters: number;
  /** Wait ticks after which a unit receives priority boost to prevent starvation. */
  starvationBoostTicks: number;
  /** Cap on regroup hold ticks during active choke recovery (0 disables hold when behind). */
  regroupMaxWaitTicks: number;
  /** Work units required for engineers to clear/recover a halted convoy. */
  engineerRequiredWork: number;
  /** Work units completed per unthreatened engineer tick. */
  engineerWorkRate: number;
  /** Multiplier applied to engineer work rate while under distant threat. */
  engineerThreatMultiplier: number;
  /** Optional deterministic threat/interruption window (inclusive ticks) to test partial progress preservation. */
  threatWindow?: { startTick: number; endTick: number; reason: string };
  /** Optional deterministic direct-interrupt window (inclusive ticks) pausing work completely. */
  interruptWindow?: { startTick: number; endTick: number; reason: string };
}

export const DEFAULT_D63_RECOVERY_CONFIG: Readonly<D63RecoveryConfig> = Object.freeze({
  fordDispatchWaitThreshold: 12,
  multiFileMaxWave: 3,
  multiFileHeadwayMeters: 9,
  starvationBoostTicks: 24,
  regroupMaxWaitTicks: 40,
  engineerRequiredWork: 36,
  engineerWorkRate: 1.0,
  engineerThreatMultiplier: 0.5,
});

export type EngineerJobStatus = 'idle' | 'dispatched' | 'clearing' | 'interrupted' | 'cleared';

export interface EngineerRecoveryEvent {
  tick: number;
  unitId: string;
  event: 'dispatched' | 'clearing' | 'threat_slowdown' | 'interrupted' | 'resumed' | 'cleared';
  progress: number;
  requiredWork: number;
  detail: string;
}

export interface EngineerRecoveryJob {
  unitId: string;
  status: EngineerJobStatus;
  progress: number;
  requiredWork: number;
  workTicks: number;
  threatTicks: number;
  interruptCount: number;
  dispatchedAtTick: number | null;
  clearedAtTick: number | null;
  permanentlyCleared: boolean;
  lastInterruptReason: string | null;
  events: EngineerRecoveryEvent[];
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface DrawableRouteInput {
  id: string;
  label?: string;
  waypoints: Vec2[];
  sampleStep?: number;
}

export interface ValidatedDrawableRoute {
  id: string;
  label: string;
  rawWaypoints: Vec2[];
  waypoints: Vec2[];
  totalLength: number;
  baselineEtaTicks: number;
  valid: boolean;
  warnings: string[];
  errors: string[];
}

export type TerrainFeatureKind =
  | 'road'
  | 'grass'
  | 'woodland'
  | 'mud'
  | 'steep_uphill'
  | 'steep_downhill'
  | 'constriction'
  | 'water';

export interface TerrainZone {
  id: string;
  kind: 'woodland' | 'mud' | 'gradient' | 'constriction' | 'road_cut';
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
  intensity: number;
  width?: number;
  activeFromTick?: number;
  blocked?: boolean;
  label?: string;
}

export interface TerrainEffectSample {
  x: number;
  z: number;
  speedMultiplier: number;
  fatigueMultiplier: number;
  sightRangeMultiplier: number;
  stragglerRisk: number;
  surfaceTag: TerrainFeatureKind;
  inWoodland: boolean;
  inMud: boolean;
  inGradient: boolean;
  inConstriction: boolean;
  isBlocked: boolean;
  slope: number;
  cover: number;
  mudDepth: number;
  constrictionWidth: number | null;
}

export interface SightCheckResult {
  visible: boolean;
  effectiveRange: number;
  distance: number;
  blockedBy: 'none' | 'range' | 'woodland' | 'gradient' | 'constriction';
  occlusionFactor: number;
}

export type DelayEventKind =
  | 'stoppage'
  | 'bridge_wait'
  | 'congestion'
  | 'convoy_reroute'
  | 'road_cut'
  | 'mud'
  | 'woodland'
  | 'gradient'
  | 'constriction'
  | 'fatigue'
  | 'regroup_wait'
  | 'column_transition'
  | 'ford_dispatch'
  | 'engineer_recovery';

export interface DelayEvent {
  tick: number;
  unitId: string;
  kind: DelayEventKind;
  delayTicks: number;
  x: number;
  z: number;
  detail: string;
}

export interface UnitDelayReport {
  unitId: string;
  kind: UnitKind;
  scheduledEtaTicks: number;
  actualArrivalTick: number | null;
  arrived: boolean;
  lateByTicks: number;
  topCause: DelayEventKind | 'none';
  breakdown: Record<DelayEventKind, number>;
  events: DelayEvent[];
  summary: string;
}

export interface D63UnitConfig {
  id: string;
  kind: UnitKind;
  size: number;
  baseSpeed: number;
  baseSightRange: number;
  startOffset: Vec2;
  role?: 'main' | 'screen' | 'scout' | 'convoy';
  departTick?: number;
}

export interface D63Config {
  enabled: boolean;
  seed: number;
  maxTicks: number;
  dt: number;
  primitives: Record<MovementPrimitive, boolean>;
  d63Features: D63Features;
  recovery: D63RecoveryConfig;
  route: DrawableRouteInput;
  alternateRoute?: DrawableRouteInput;
  zones: TerrainZone[];
  halfW: number;
  halfD: number;
  stopConvoyAtTick?: number;
  regroupPoint?: Vec2;
  bridgeCapacity: number;
  passingLaneOffset: number;
  stragglerThreshold: number;
  crowdingDistance: number;
}

export interface D63UnitState {
  id: string;
  kind: UnitKind;
  role: 'main' | 'screen' | 'scout' | 'convoy';
  size: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  baseSpeed: number;
  baseSightRange: number;
  fatigue: number;
  stragglers: number;
  formation: FormationMode;
  waypointIndex: number;
  usingAlternateRoute: boolean;
  dispatchedToFord: boolean;
  routePoints: Vec2[];
  departTick: number;
  arrived: boolean;
  arrivalTick: number | null;
  haltedByScenario: boolean;
  permanentlyRecovered: boolean;
  stallTicks: number;
  stoppages: number;
  crowdingTicks: number;
  lastSightRange: number;
  lastSpeedMultiplier: number;
  scheduledEtaTicks: number;
  knownBlockage: Vec2 | null;
  waitingForRegroup: boolean;
  regroupCompleted: boolean;
  bridgeHoldTicks: number;
  consecutiveBridgeHoldTicks: number;
  passingOffset: number;
  lastProgressTick: number;
  lastProgressX: number;
  lastProgressZ: number;
}

export interface D63Metrics {
  stoppages: number;
  stragglers: number;
  crowding: number;
  fatigue: number;
  success: number;
  allArrived: boolean;
  avgArrivalTick: number | null;
  maxLateTicks: number;
  reroutesTriggered: number;
  fordDispatches: number;
  bridgeHolds: number;
  passingOvertakes: number;
  transitions: number;
  regroupsCompleted: number;
  scoutDetections: number;
  screenBlocks: number;
  blockedFailures: number;
  engineerJobsCleared: number;
  engineerWorkTicks: number;
  engineerThreatTicks: number;
  engineerInterrupts: number;
}

export interface D63RunResult {
  label: string;
  scenario: ScenarioKind;
  seed: number;
  digest: string;
  metrics: D63Metrics;
  enabledPrimitives: MovementPrimitive[];
  d63Features: D63Features;
  delayReports: UnitDelayReport[];
  engineerJobs: EngineerRecoveryJob[];
  route: ValidatedDrawableRoute;
  ticksExecuted: number;
}

export function createDisabledPrimitives(): Record<MovementPrimitive, boolean> {
  return {
    bridge_traffic_control: false,
    staggered_routes: false,
    passing_lanes: false,
    infantry_screens: false,
    mounted_scouts: false,
    column_to_line: false,
    regroup_points: false,
    convoy_reroute: false,
  };
}

export function createAllEnabledPrimitives(): Record<MovementPrimitive, boolean> {
  return {
    bridge_traffic_control: true,
    staggered_routes: true,
    passing_lanes: true,
    infantry_screens: true,
    mounted_scouts: true,
    column_to_line: true,
    regroup_points: true,
    convoy_reroute: true,
  };
}

export function createDisabledD63Features(): D63Features {
  return {
    dynamicAlternateFord: false,
    multiFileConvoyScheduling: false,
    engineerConvoyRecovery: false,
  };
}

export function createAllEnabledD63Features(): D63Features {
  return {
    dynamicAlternateFord: true,
    multiFileConvoyScheduling: true,
    engineerConvoyRecovery: true,
  };
}

export function createEmptyDelayBreakdown(): Record<DelayEventKind, number> {
  return {
    stoppage: 0,
    bridge_wait: 0,
    congestion: 0,
    convoy_reroute: 0,
    road_cut: 0,
    mud: 0,
    woodland: 0,
    gradient: 0,
    constriction: 0,
    fatigue: 0,
    regroup_wait: 0,
    column_transition: 0,
    ford_dispatch: 0,
    engineer_recovery: 0,
  };
}
