/**
 * Delivery 48 ("A moving army") — Issue #164
 * Strictly additive, zero process.env flags, deterministic seed-driven module
 * for coordinated army movement, terrain/sight physics, drawable routes, and
 * explainable "why a unit is late" diagnostics.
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

export interface Vec2 {
  x: number;
  z: number;
}

export interface DrawableRouteInput {
  id: string;
  label?: string;
  waypoints: Vec2[];
  /** Optional desired spacing (m) when resampling polyline segments. */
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

export type TerrainFeatureKind = 'road' | 'grass' | 'woodland' | 'mud' | 'steep_uphill' | 'steep_downhill' | 'constriction' | 'water';

export interface TerrainZone {
  id: string;
  kind: 'woodland' | 'mud' | 'gradient' | 'constriction' | 'road_cut';
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
  /** Severity/intensity in [0, 1] (for gradient, represents slope rise). */
  intensity: number;
  /** Optional crossing/choke width in meters for constrictions. */
  width?: number;
  /** Tick at which this zone becomes active (0 = from start; >0 = after departure). */
  activeFromTick?: number;
  /** If true, zone is impassable when active (e.g., blown bridge or collapsed road). */
  blocked?: boolean;
  /** Optional label for diagnostics. */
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
  | 'column_transition';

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

export interface MovingArmyUnitConfig {
  id: string;
  kind: UnitKind;
  size: number;
  baseSpeed: number;
  baseSightRange: number;
  startOffset: Vec2;
  role?: 'main' | 'screen' | 'scout' | 'convoy';
  /** Optional departure delay tick (used by staggered routes). */
  departTick?: number;
}

export interface MovingArmyConfig {
  enabled: boolean;
  seed: number;
  maxTicks: number;
  dt: number;
  primitives: Record<MovementPrimitive, boolean>;
  /** Drawable route followed by the army. */
  route: DrawableRouteInput;
  /** Optional alternate bypass route used when a convoy stops or road is cut. */
  alternateRoute?: DrawableRouteInput;
  /** Terrain zones shaping motion and sight. */
  zones: TerrainZone[];
  /** World half-extents for bounds checking. */
  halfW: number;
  halfD: number;
  /** Force a convoy element to halt at this tick (for reroute scenarios). */
  stopConvoyAtTick?: number;
  /** Optional regroup point coordinate. */
  regroupPoint?: Vec2;
  /** Bridge capacity (concurrent units permitted on constriction). */
  bridgeCapacity: number;
  /** Lateral passing lane offset in meters. */
  passingLaneOffset: number;
  /** Distance threshold from unit anchor defining a straggler (m). */
  stragglerThreshold: number;
  /** Crowding separation threshold in meters. */
  crowdingDistance: number;
}

export interface MovingArmyUnitState {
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
  fatigue: number; // 0 (fresh) .. 1 (exhausted)
  stragglers: number;
  formation: FormationMode;
  waypointIndex: number;
  usingAlternateRoute: boolean;
  routePoints: Vec2[];
  departTick: number;
  arrived: boolean;
  arrivalTick: number | null;
  haltedByScenario: boolean;
  stallTicks: number;
  stoppages: number;
  crowdingTicks: number;
  lastSightRange: number;
  lastSpeedMultiplier: number;
  scheduledEtaTicks: number;
  /** Last known position of an observed blockage (requires scout or line of sight). */
  knownBlockage: Vec2 | null;
  waitingForRegroup: boolean;
  regroupCompleted: boolean;
  bridgeHoldTicks: number;
  passingOffset: number;
  lastProgressTick: number;
  lastProgressX: number;
  lastProgressZ: number;
}

export interface MovingArmyMetrics {
  stoppages: number;
  stragglers: number;
  crowding: number;
  fatigue: number;
  success: number; // 0..1 fraction of units reaching destination
  allArrived: boolean;
  avgArrivalTick: number | null;
  maxLateTicks: number;
  reroutesTriggered: number;
  bridgeHolds: number;
  passingOvertakes: number;
  transitions: number;
  regroupsCompleted: number;
  scoutDetections: number;
  screenBlocks: number;
  blockedFailures: number;
}

export interface MovingArmyRunResult {
  label: string;
  scenario: ScenarioKind;
  seed: number;
  digest: string;
  metrics: MovingArmyMetrics;
  enabledPrimitives: MovementPrimitive[];
  delayReports: UnitDelayReport[];
  route: ValidatedDrawableRoute;
  ticksExecuted: number;
}

export interface PrimitiveComparisonRow {
  primitive: MovementPrimitive | 'all_enabled' | 'baseline_off';
  scenario: ScenarioKind;
  metrics: MovingArmyMetrics;
  deltaVsBaseline: {
    stoppages: number;
    stragglers: number;
    crowding: number;
    fatigue: number;
    success: number;
  };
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
  };
}
