/**
 * Explicit, typed configuration and serializable state for V4 Build III Team 2:
 * Maneuver & Physical Formation Control.
 *
 * Solves the #161 2b mouth-drift / release defect with a hard physical boundary
 * guard, real ford/bridge geometry, engineer clearance under threat, and
 * individual person-level metrics.
 *
 * STRICT INVARIANT: ZERO process.env flags. Disabled by default so ordinary
 * V2/V3 runs remain bit-exact untouched.
 */

export interface V4ManeuverConfig {
  enabled: boolean;
  /**
   * When true, physically clamps individual agents outside closed,
   * unauthorized, or over-capacity crossing mouths (#161 2b hard guard).
   * When false (diagnostic/before-fix mode), violations are measured only.
   */
  enforceGuard: boolean;
  /** Buffer distance (m) outside the river bank defining the crossing mouth box. */
  mouthBuffer: number;
  /** Extra lateral slack (m) beyond crossing half-width for mouth geometry. */
  mouthLateralSlack: number;
  /** Default maximum concurrent alive agents permitted inside a single crossing box. */
  defaultCrossingCapacity: number;
  /** Work ticks required for an unthreatened engineer group to clear a blocked route. */
  defaultEngineerWorkRequired: number;
  /** Distance (m) from the blocked crossing center within which engineers can work. */
  engineerWorkRadius: number;
  /** Distance (m) within which hostile agents count as active threat (slower work). */
  engineerThreatRadius: number;
  /** Distance (m) within which hostile agents interrupt engineer work. */
  engineerInterruptRadius: number;
  /** Work rate multiplier when working under distant threat (0 < m <= 1). */
  underThreatWorkMultiplier: number;
  /** Distance (m) from formation centroid beyond which a living non-routing agent is a straggler. */
  stragglerDistance: number;
  /** Center-to-center distance (m) below which two alive agents are in crush/overlap. */
  crushDistanceThreshold: number;
  /** Distance (m) from both centroid and nearest ally beyond which an agent is abandoned. */
  abandonmentDistance: number;
  /** Minimum turning radius (m) required behind mounted formations to disengage. */
  mountedTurnRadius: number;
  /** Rear clearance buffer (m) added to turning radius for mounted disengagement. */
  mountedRearClearance: number;
}

export const DEFAULT_V4_MANEUVER_CONFIG: Readonly<V4ManeuverConfig> = Object.freeze({
  enabled: false,
  enforceGuard: true,
  mouthBuffer: 4,
  mouthLateralSlack: 2.5,
  defaultCrossingCapacity: 120,
  defaultEngineerWorkRequired: 60,
  engineerWorkRadius: 34,
  engineerThreatRadius: 68,
  engineerInterruptRadius: 20,
  underThreatWorkMultiplier: 0.45,
  stragglerDistance: 14,
  crushDistanceThreshold: 0.52,
  abandonmentDistance: 24,
  mountedTurnRadius: 8,
  mountedRearClearance: 10,
});

export type ObstacleWorkStatus = 'blocked' | 'clearing' | 'interrupted' | 'cleared';

export interface ObstacleWorkState {
  crossingId: string;
  status: ObstacleWorkStatus;
  progress: number;
  requiredWork: number;
  assignedFormationIdx: number | null;
  interruptCount: number;
  threatTicks: number;
  workTicks: number;
  clearedAtTick: number | null;
  /** Once cleared by engineers, remains permanently usable across ticks & missions. */
  permanentlyUsable: boolean;
  lastInterruptReason: string | null;
}

export interface CrossingPermit {
  crossingId: string;
  formationIdx: number;
  grantedTick: number;
  expiresTick: number;
}

export interface GuardEvent {
  tick: number;
  agentIdx: number;
  formationIdx: number;
  crossingId: string;
  reason: 'closed' | 'unauthorized' | 'over_capacity' | 'deep_water';
  enforced: boolean;
}

export interface EngineerEvent {
  tick: number;
  crossingId: string;
  formationIdx: number;
  event: 'started' | 'working_under_threat' | 'interrupted' | 'resumed' | 'cleared';
  progress: number;
  requiredWork: number;
  detail: string;
}

export interface PersonLevelMetrics {
  /** Current tick alive non-routing agents > stragglerDistance from centroid. */
  stragglers: number;
  peakStragglers: number;
  /** Current tick unique alive agent pairs closer than crushDistanceThreshold. */
  crushOverlaps: number;
  peakCrushOverlaps: number;
  /** Current tick alive agents isolated beyond abandonmentDistance. */
  abandonments: number;
  peakAbandonments: number;
  /** Cumulative individual steps entering deep water or unauthorized/closed crossing mouths. */
  accidentalCrossings: number;
  /** Cumulative crossing boundary violations NOT blocked by the guard (must be 0 when enforced). */
  crossingViolations: number;
  /** Cumulative crossing boundary attempts physically blocked/clamped by the #161 2b guard. */
  guardedBlocks: number;
  /** Cumulative safe releases of agents caught inside a closing crossing mouth. */
  safeMouthReleases: number;
  /** Current tick stale queue entries detected across v4Movement / crossing queues. */
  staleQueueEntries: number;
  /** Cumulative stale queue entries purged. */
  staleQueuesPurged: number;
  /** Current tick ticks with at least one stale queue entry remaining. */
  staleQueueTicks: number;
  /** Mean slot error (m) across alive formations at last metrics tick. */
  cohesionMeanSlotErr: number;
  /** Current tick mounted formations lacking safe rear disengagement room. */
  mountedClearanceViolations: number;
  /** Peak number of mounted clearance violations seen in a single tick. */
  peakMountedClearanceViolations: number;
}

export interface V4ManeuverState {
  config: V4ManeuverConfig;
  /** Crossing IDs currently closed/blocked (damaged, demolished, or obstacle). */
  closedCrossings: string[];
  /** Crossings permanently cleared by engineers (persist across missions & save/resume). */
  permanentlyClearedCrossings: string[];
  /** Per-crossing hard capacity limits (crossingId -> max alive agents inside mouth box). */
  crossingCapacities: Record<string, number>;
  /** Active crossing permits keyed by `${crossingId}:${formationIdx}`. */
  permits: Record<string, CrossingPermit>;
  /** Active crossing mouth occupancy counts (computed each tick for guard enforcement). */
  occupancy: Record<string, number>;
  /** Per-crossing engineer obstacle clearance state. */
  obstacles: Record<string, ObstacleWorkState>;
  /** Cumulative bounded guard event log (for audit traces). */
  guardEvents: GuardEvent[];
  /** Cumulative bounded engineer event log (for audit traces). */
  engineerEvents: EngineerEvent[];
  /** Deterministic person-level & crossing discipline metrics. */
  metrics: PersonLevelMetrics;
  /** Last tick stepV4Maneuver ran. */
  lastStepTick: number;
}

export type V4ManeuverSnapshot = V4ManeuverState;

export function createPersonLevelMetrics(): PersonLevelMetrics {
  return {
    stragglers: 0,
    peakStragglers: 0,
    crushOverlaps: 0,
    peakCrushOverlaps: 0,
    abandonments: 0,
    peakAbandonments: 0,
    accidentalCrossings: 0,
    crossingViolations: 0,
    guardedBlocks: 0,
    safeMouthReleases: 0,
    staleQueueEntries: 0,
    staleQueuesPurged: 0,
    staleQueueTicks: 0,
    cohesionMeanSlotErr: 0,
    mountedClearanceViolations: 0,
    peakMountedClearanceViolations: 0,
  };
}

export function createV4ManeuverState(partial?: Partial<V4ManeuverConfig>): V4ManeuverState {
  return {
    config: { ...DEFAULT_V4_MANEUVER_CONFIG, ...partial },
    closedCrossings: [],
    permanentlyClearedCrossings: [],
    crossingCapacities: {},
    permits: {},
    occupancy: {},
    obstacles: {},
    guardEvents: [],
    engineerEvents: [],
    metrics: createPersonLevelMetrics(),
    lastStepTick: -1,
  };
}

export function cloneV4ManeuverState(state: V4ManeuverState): V4ManeuverState {
  const permits: Record<string, CrossingPermit> = {};
  for (const [k, v] of Object.entries(state.permits)) permits[k] = { ...v };
  const obstacles: Record<string, ObstacleWorkState> = {};
  for (const [k, v] of Object.entries(state.obstacles)) obstacles[k] = { ...v };
  return {
    config: { ...state.config },
    closedCrossings: state.closedCrossings.slice(),
    permanentlyClearedCrossings: state.permanentlyClearedCrossings.slice(),
    crossingCapacities: { ...state.crossingCapacities },
    permits,
    occupancy: { ...state.occupancy },
    obstacles,
    guardEvents: state.guardEvents.map((e) => ({ ...e })),
    engineerEvents: state.engineerEvents.map((e) => ({ ...e })),
    metrics: { ...state.metrics },
    lastStepTick: state.lastStepTick,
  };
}
