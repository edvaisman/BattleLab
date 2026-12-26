import type { TerrainConfig } from '@battlelab/scenario-schema';

/**
 * Delivery 49 ("Different ways to win") strict seed partition.
 * Dev / selection: 117,000,000 - 117,849,999
 * Sealed evaluation (final 15%): 117,850,000 - 117,999,999
 */
export const D49_SEED_PARTITION = {
  min: 117_000_000,
  max: 117_999_999,
  dev: [117_000_000, 117_849_999] as const,
  sealed: [117_850_000, 117_999_999] as const,
} as const;

export function assertD49Seed(seed: number): number {
  if (
    !Number.isInteger(seed) ||
    seed < D49_SEED_PARTITION.min ||
    seed > D49_SEED_PARTITION.max
  ) {
    throw new Error(
      `Seed ${seed} is outside D49 partition [${D49_SEED_PARTITION.min}, ${D49_SEED_PARTITION.max}]`,
    );
  }
  return seed;
}

export function isD49SealedSeed(seed: number): boolean {
  assertD49Seed(seed);
  return seed >= D49_SEED_PARTITION.sealed[0];
}

export type D49MapArchetype =
  | 'open_plain'
  | 'broken_crossing'
  | 'wooded_heights'
  | 'narrow_pass'
  | 'town'
  | 'supply_corridor';

export type D49ObjectiveType =
  | 'rescue'
  | 'pursuit'
  | 'delay'
  | 'breakthrough'
  | 'escort'
  | 'raid'
  | 'defense';

export type D49SymmetryMode = 'fair_rot180' | 'asymmetric';

export type D49VictoryPathKind =
  | 'primary_objective'
  | 'secondary_objective'
  | 'attrition_collapse'
  | 'resource_denial'
  | 'zone_control'
  | 'extraction'
  | 'time_hold';

export type D49TerminalReason =
  | 'victory-path-a'
  | 'victory-path-b'
  | 'orderly-withdrawal-side0'
  | 'orderly-withdrawal-side1'
  | 'annihilation-side0'
  | 'annihilation-side1'
  | 'time-expired-score'
  | 'draw';

export type D49PolicyKind =
  | 'path_a_objective'
  | 'path_b_disrupt'
  | 'orderly_withdraw'
  | 'fight_to_end';

export interface Point2D {
  x: number;
  z: number;
}

export interface D49Zone {
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
  kind: 'primary' | 'secondary' | 'extraction' | 'supply_cache' | 'withdrawal_s0' | 'withdrawal_s1';
  dwellTicks?: number;
}

export type D49SquadRole =
  | 'infantry'
  | 'cavalry'
  | 'scout'
  | 'escort'
  | 'wagon'
  | 'raider'
  | 'captive'
  | 'garrison';

export interface D49SquadSpec {
  id: string;
  role: D49SquadRole;
  count: number;
  x: number;
  z: number;
  speed: number;
  power: number;
  hp: number;
  attackRange: number;
  sightRange: number;
}

export interface D49VictoryPathSpec {
  id: string;
  label: string;
  kind: D49VictoryPathKind;
  objectiveType: D49ObjectiveType;
  description: string;
  targetValue: number;
  bonusScore: number;
}

export interface D49WithdrawalRules {
  /** Minimum casualty fraction that unlocks the commander's orderly withdrawal option. */
  recommendedAtCasualtyRatio: number;
  /** Score awarded per surviving troop ratio [0..1]. */
  preservationScoreMax: number;
  /** Score penalty applied if a side suffers annihilation/rout instead of orderly withdrawal. */
  annihilationPenalty: number;
  /** Resource fraction preserved on orderly withdrawal (0..1). */
  orderlyResourceRetention: number;
  /** Resource fraction preserved if routed/annihilated (0..1). */
  routResourceRetention: number;
  /** Friendly edge zone id for side 0 withdrawal. */
  side0ZoneId: string;
  /** Friendly edge zone id for side 1 withdrawal. */
  side1ZoneId: string;
}

export interface D49MapSpec {
  id: string;
  name: string;
  archetype: D49MapArchetype;
  symmetry: D49SymmetryMode;
  terrain: TerrainConfig;
  district?: boolean;
  expanded?: boolean;
  streets?: 'regular';
  maxTicks: number;
  /** Side 0 starting resources (supply, baggage, morale reserves). */
  side0Resources: number;
  /** Side 1 starting resources. */
  side1Resources: number;
  side0Squads: D49SquadSpec[];
  side1Squads: D49SquadSpec[];
  zones: D49Zone[];
  /** Route waypoints for escort/pursuit/raid maps. */
  corridorRoute?: Point2D[];
  /** Threshold Z line for breakthrough/delay checks. */
  crossingLineZ?: number;
  crossingDirection?: 'south_to_north' | 'north_to_south';
  /** Exactly two distinct paths to victory for side 0. */
  victoryPaths: readonly [D49VictoryPathSpec, D49VictoryPathSpec];
  /** Objective type featured by this map. */
  primaryObjective: D49ObjectiveType;
  secondaryObjective: D49ObjectiveType;
  /** Explicit rules making orderly withdrawal meaningfully better than rout/annihilation. */
  withdrawal: D49WithdrawalRules;
  /** Optional metadata for lessons, showcase, or asymmetric challenges. */
  category: 'core_map' | 'lesson' | 'showcase_3000' | 'asymmetric_challenge';
  lessonGoal?: string;
  forceRatioLabel?: string;
}

export type D49ValidationIssueCode =
  | 'OUT_OF_BOUNDS'
  | 'BLOCKED_SPAWN'
  | 'BLOCKED_ZONE'
  | 'UNREACHABLE_OBJECTIVE'
  | 'UNREACHABLE_WITHDRAWAL'
  | 'SYMMETRY_ROUTE_DELTA'
  | 'SYMMETRY_ELEVATION_DELTA'
  | 'MISSING_VICTORY_PATHS'
  | 'INVALID_COUNT';

export interface D49ValidationIssue {
  code: D49ValidationIssueCode;
  severity: 'error' | 'warning';
  message: string;
  targetId?: string;
  detail?: Record<string, number | string>;
}

export interface D49MapValidationMetrics {
  halfW: number;
  halfD: number;
  totalRepresented: number;
  side0Initial: number;
  side1Initial: number;
  side0MeanElevation: number;
  side1MeanElevation: number;
  elevationDelta: number;
  side0MeanRouteLength: number;
  side1MeanRouteLength: number;
  routeLengthRatioDelta: number;
  minSpawnClearance: number;
  reachableObjectives: number;
  totalObjectivesChecked: number;
  reachableWithdrawals: number;
  totalWithdrawalsChecked: number;
  surfaceHistogram: Record<string, number>;
}

export interface D49MapValidationResult {
  mapId: string;
  archetype: D49MapArchetype;
  symmetry: D49SymmetryMode;
  valid: boolean;
  issues: D49ValidationIssue[];
  metrics: D49MapValidationMetrics;
}

export interface D49ScoreBreakdown {
  objectiveScore: number;
  secondaryScore: number;
  casualtyScore: number;
  preservationScore: number;
  resourceScore: number;
  annihilationPenalty: number;
  totalScore: number;
}

export interface D49RunResult {
  mapId: string;
  archetype: D49MapArchetype;
  seed: number;
  side0Policy: D49PolicyKind;
  side1Policy: D49PolicyKind;
  winner: 0 | 1 | 'draw';
  reason: D49TerminalReason;
  victoryPathUsed: string | null;
  endTick: number;
  totalRepresented: number;
  side0Initial: number;
  side0Alive: number;
  side1Initial: number;
  side1Alive: number;
  side0ResourcesPreserved: number;
  side1ResourcesPreserved: number;
  side0Score: D49ScoreBreakdown;
  side1Score: D49ScoreBreakdown;
  primaryProgress: number;
  primaryTarget: number;
  secondaryProgress: number;
  secondaryTarget: number;
  withdrawnSide: 0 | 1 | null;
  digest: string;
}
