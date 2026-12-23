import type { TerrainConfig } from '@battlelab/scenario-schema';

export const S3_SEED_PARTITION = {
  min: 99_000_000,
  max: 99_999_999,
  dev: [99_000_000, 99_849_999] as const,
  sealed: [99_850_000, 99_999_999] as const,
} as const;

export function assertS3Seed(seed: number): number {
  if (
    !Number.isInteger(seed) ||
    seed < S3_SEED_PARTITION.min ||
    seed > S3_SEED_PARTITION.max
  ) {
    throw new Error(
      `Seed ${seed} is outside Team 7 partition [${S3_SEED_PARTITION.min}, ${S3_SEED_PARTITION.max}]`,
    );
  }
  return seed;
}

export type S3MissionObjective =
  | 'night_reconnaissance'
  | 'breakout'
  | 'recovery_under_pursuit'
  | 'denial_of_moving_supplies'
  | 'signal_relay_chain'
  | 'hold_the_crossing_delay';

export type S3MissionTerminalReason =
  | 'recon-complete'
  | 'recon-intercepted'
  | 'recon-expired'
  | 'breakout-escaped'
  | 'breakout-contained'
  | 'breakout-expired'
  | 'recovery-extracted'
  | 'recovery-lost'
  | 'recovery-expired'
  | 'supply-denied'
  | 'supply-delivered'
  | 'supply-expired'
  | 'relay-transmitted'
  | 'relay-severed'
  | 'relay-expired'
  | 'delay-held'
  | 'crossing-breached'
  | 'delay-overrun';

export type S3SymmetryMode = 'fair_rot180' | 'asymmetric';

export type S3PlannerKind = 'objective_aware' | 'center_rush_control';

export interface Point2D {
  x: number;
  z: number;
}

export interface ZoneSpec {
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
  /** Optional dwell ticks needed inside zone to complete/activate. */
  dwellTicks?: number;
  /** Optional sequential order index for chained objectives (0, 1, 2...). */
  order?: number;
}

export interface SquadSpawnSpec {
  id: string;
  role: 'scout' | 'infantry' | 'raider' | 'escort' | 'wagon' | 'carrier' | 'guard';
  count: number;
  x: number;
  z: number;
  /** Movement speed in m/s (honest shared baseline by role). */
  speed: number;
  /** Combat strength per person (honest shared baseline). */
  power: number;
  /** HP per person. */
  hp: number;
  /** Engagement radius in meters. */
  attackRange: number;
  /** Base detection radius in meters (before night/cover scaling). */
  sightRange: number;
}

export interface MissionLayoutSpec {
  id: string;
  name: string;
  objective: S3MissionObjective;
  symmetry: S3SymmetryMode;
  terrain: TerrainConfig;
  district?: boolean;
  expanded?: boolean;
  streets?: 'regular';
  /** Maximum simulation ticks (10 Hz -> 1800 ticks = 180 s). */
  maxTicks: number;
  /** Night visibility multiplier applied symmetrically to BOTH sides (1.0 = day). */
  visibilityMultiplier: number;
  /** Side 0 (attacker/actor pursuing active mission objective). */
  attackerSquads: SquadSpawnSpec[];
  /** Side 1 (defender/opposing force). */
  defenderSquads: SquadSpawnSpec[];
  /** Primary objective zones (beacons, exits, recovery site, relays, crossing points). */
  zones: ZoneSpec[];
  /** Optional extraction zone for night_reconnaissance or recovery_under_pursuit. */
  extractionZone?: ZoneSpec;
  /** Optional convoy route waypoints for denial_of_moving_supplies. */
  convoyRoute?: Point2D[];
  /** Optional line z threshold for hold_the_crossing_delay (crossing means z <= lineZ for north->south or z >= lineZ depending on direction). */
  crossingLineZ?: number;
  /** Direction attacker crosses in hold_the_crossing_delay: 'south_to_north' means attacker succeeds when z <= crossingLineZ. */
  crossingDirection?: 'south_to_north' | 'north_to_south';
  /** Public numeric quorum target (beacons, escaped personnel, wagons denied, etc.). */
  targetQuorum: number;
  /** Minimum attacker survivors required to not be eliminated. */
  minAttackerSurvivors: number;
  /** Optional flag marking showcase asymmetric balance tests. */
  forceRatioTag?: '40v250' | '40v1000' | 'matched';
}

export type ValidationIssueCode =
  | 'OUT_OF_BOUNDS'
  | 'BLOCKED_SPAWN'
  | 'UNREACHABLE_GOAL'
  | 'UNFAIR_ASYMMETRY'
  | 'MISSING_OBJECTIVE_SPEC';

export interface MissionValidationIssue {
  code: ValidationIssueCode;
  severity: 'error' | 'warning';
  message: string;
  targetId?: string;
  detail?: Record<string, number | string>;
}

export interface LayoutValidationMetrics {
  halfW: number;
  halfD: number;
  attackerMeanRouteLength: number;
  defenderMeanRouteLength: number;
  routeLengthRatioDelta: number;
  attackerMeanElevation: number;
  defenderMeanElevation: number;
  elevationDelta: number;
  minSpawnClearance: number;
  checkedPairs: number;
}

export interface MissionValidationResult {
  layoutId: string;
  valid: boolean;
  issues: MissionValidationIssue[];
  metrics: LayoutValidationMetrics;
}

export interface PublicUnitObservation {
  id: string;
  side: 0 | 1;
  role: SquadSpawnSpec['role'];
  x: number;
  z: number;
  alive: number;
  initial: number;
  carryingAsset: boolean;
}

export interface PublicMissionBrief {
  layoutId: string;
  objective: S3MissionObjective;
  side: 0 | 1;
  tick: number;
  maxTicks: number;
  visibilityMultiplier: number;
  bounds: { halfW: number; halfD: number };
  zones: ReadonlyArray<ZoneSpec & { progress: number; completed: boolean }>;
  extractionZone?: ZoneSpec;
  convoyRoute?: ReadonlyArray<Point2D>;
  crossingLineZ?: number;
  crossingDirection?: 'south_to_north' | 'north_to_south';
  targetQuorum: number;
  ownUnits: PublicUnitObservation[];
  spottedEnemies: PublicUnitObservation[];
  assetPos: Point2D | null;
  assetCarrierId: string | null;
  activeRelayIndex: number;
  wagonsDelivered: number;
  wagonsDestroyed: number;
  wagonsTotal: number;
}

export interface PlannedOrder {
  squadId: string;
  targetX: number;
  targetZ: number;
  intent: string;
}

export interface MissionRunResult {
  layoutId: string;
  objective: S3MissionObjective;
  seed: number;
  attackerPlanner: S3PlannerKind;
  defenderPlanner: S3PlannerKind;
  winner: 0 | 1 | 'draw';
  reason: S3MissionTerminalReason;
  endTick: number;
  attackerInitial: number;
  attackerAlive: number;
  defenderInitial: number;
  defenderAlive: number;
  objectiveProgress: number;
  objectiveTarget: number;
  attackerObjectiveScore: number;
  distanceTraveled: number;
  centerControlTicks: [number, number];
  digest: string;
}
