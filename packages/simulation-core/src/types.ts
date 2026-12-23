import type { ArmyId, FormationShape, TacticalStance, UnitTypeId } from '@battlelab/scenario-schema';

export const FIXED_DT = 1 / 20; // 20 Hz fixed simulation timestep
export const MAX_PROJECTILES = 8192;

export const enum LifecycleState {
  ALIVE = 0,
  ROUTING = 1,
  DYING = 2,
  DEAD = 3,
  WITHDRAWN = 4,
}

export const enum AnimClipId {
  IDLE = 0,
  MARCH = 1,
  CHARGE = 2,
  ATTACK = 3,
  BLOCK = 4,
  SHOOT = 5,
  ROUT = 6,
  FALL = 7,
  TROT = 8,
}

export const enum ProjectileKind {
  ARROW = 0,
  BOULDER = 1,
}

export type MoraleBand = 'eager' | 'steady' | 'shaken' | 'wavering' | 'routing' | 'shattered';

export type BattleEventType =
  | 'withdrawal'
  | 'command'
  | 'charge'
  | 'rout'
  | 'rally'
  | 'breach'
  | 'impact'
  | 'victory';

export interface BattleEvent {
  tick: number;
  time: number;
  type: BattleEventType;
  x: number;
  y: number;
  z: number;
  armyId: ArmyId;
  formationIndex: number;
  message: string;
}

export interface FormationRuntimeState {
  index: number;
  id: string;
  name: string;
  armyId: ArmyId;
  unitType: UnitTypeId;
  unitNumericId: number;
  shape: FormationShape;
  stance: TacticalStance;
  startAgentIdx: number;
  /** Derived once from the participating teams. Absent on legacy replays. */
  contest?: { ordinal: number; drawStart: number };
  initialCount: number;
  aliveCount: number;
  routingCount: number;
  engagedCount: number;
  kills: number;
  deaths: number;
  anchorX: number;
  anchorZ: number;
  centroidX: number;
  centroidZ: number;
  facing: number;
  targetFacing: number;
  width: number;
  depth: number;
  cols: number;
  colsEff: number;
  cohesion: number; // 0..1
  avgStamina: number; // 0..1
  morale: number; // roughly -30..+25
  moraleBand: MoraleBand;
  isRouting: boolean;
  isShattered: boolean;
  routLockTimer: number;
  flankedFactor: number; // 0..1
  recentKillsEma: number;
  recentDeathsEma: number;
  targetFormationIdx: number; // -1 if none
  flankPhase: number; // 0 = wide swing, 1 = wheel inward
  lastCloseRanksTick: number;
  movement: import('./maneuver.js').Movement;
  slotLocalX: Float32Array;
  slotLocalZ: Float32Array;
  /** Immutable alternate footprint. Only the mix is authoritative mutable state. */
  alternate?: ReturnType<typeof import('./v3/shape.js').alternateSlots>;
}

export interface AgentInspection {
  id: number;
  armyId: ArmyId;
  unitType: UnitTypeId;
  unitName: string;
  formationIndex: number;
  formationName: string;
  lifecycle: LifecycleState;
  x: number;
  y: number;
  z: number;
  speed: number;
  yaw: number;
  hp: number;
  maxHp: number;
  stamina: number;
  morale: number;
  animClip: AnimClipId;
  ammo: number;
  kills: number;
}

export interface ArmySummary {
  armyId: ArmyId;
  initial: number;
  alive: number;
  fighting: number;
  routing: number;
  withdrawn: number;
  casualties: number;
  kills: number;
  avgMorale: number;
  avgCohesion: number;
  avgStamina: number;
}

export interface PopulationCounts {
  totalRepresented: number;
  individuallySimulated: number;
  aggregateSimulated: number;
  alive: number;
  routing: number;
  withdrawn: number;
  dead: number;
  activeProjectiles: number;
}

export interface SimSnapshot {
  mission?: import('./v3/state.js').MissionState;
  missionFlags?: Uint8Array;
  orders?: import('./command.js').OrderHistory;
  convoy?: import('./v4/convoy/liveConvoyRules.js').ConvoyLiveState;
  v4Movement?: import('./v4/movement/types.js').V4MovementSnapshot;
  v4Maneuver?: import('./v4/s3/maneuver/types.js').V4ManeuverSnapshot;
  v4Logistics?: import('./v4/s3/logistics/types.js').V4LogisticsSnapshot;
  v4Deputies?: import('./v4/s3/deputies/types.js').V4DeputiesState;
  tick: number;
  time: number;
  rngState: number;
  winnerArmyId: number; // -1 none, 0 or 1, 2 draw
  kinematicsA: Float32Array;
  kinematicsB: Float32Array;
  prevPose: Float32Array;
  steeringMeta: Float32Array;
  identityPacked: Uint32Array;
  animLive: Float32Array;
  hp: Float32Array;
  stamina: Float32Array;
  attackCooldown: Float32Array;
  chargeTimer: Float32Array;
  deathTimer: Float32Array;
  targetId: Int32Array;
  slotIndex: Int32Array;
  ammo: Uint16Array;
  agentKills: Uint16Array;
  projCount: number;
  projPos: Float32Array;
  projPrev: Float32Array;
  projVel: Float32Array;
  projMeta: Float32Array;
  projFlags: Uint32Array;
  fortHp: Float64Array;
  assumptions: import('@battlelab/scenario-schema').SimulationAssumptions;
  formations: Array<{
    movement: import('./maneuver.js').Movement;
    stance: TacticalStance;
    aliveCount: number;
    routingCount: number;
    engagedCount: number;
    kills: number;
    deaths: number;
    anchorX: number;
    anchorZ: number;
    centroidX: number;
    centroidZ: number;
    facing: number;
    targetFacing: number;
    colsEff: number;
    cohesion: number;
    avgStamina: number;
    morale: number;
    moraleBand: MoraleBand;
    isRouting: boolean;
    isShattered: boolean;
    routLockTimer: number;
    flankedFactor: number;
    recentKillsEma: number;
    recentDeathsEma: number;
    targetFormationIdx: number;
    flankPhase: number;
    lastCloseRanksTick: number;
  }>;
}

// Identity bit-packing helpers (WGSL u32 contract: bits 0..3 army, 4..9 unitType, 10..21 formation, 22..27 variant, 28..31 lifecycle)
export function packIdentity(
  armyId: number,
  unitNumericId: number,
  formationIdx: number,
  variant: number,
  lifecycle: LifecycleState,
): number {
  return (
    ((armyId & 0xf) |
      ((unitNumericId & 0x3f) << 4) |
      ((formationIdx & 0xfff) << 10) |
      ((variant & 0x3f) << 22) |
      ((lifecycle & 0xf) << 28)) >>>
    0
  );
}

export function unpackArmyId(packed: number): ArmyId {
  return (packed & 0xf) as ArmyId;
}

export function unpackUnitNumericId(packed: number): number {
  return (packed >>> 4) & 0x3f;
}

export function unpackFormationIdx(packed: number): number {
  return (packed >>> 10) & 0xfff;
}

export function unpackVariant(packed: number): number {
  return (packed >>> 22) & 0x3f;
}

export function unpackLifecycle(packed: number): LifecycleState {
  return ((packed >>> 28) & 0xf) as LifecycleState;
}

export function withLifecycle(packed: number, lifecycle: LifecycleState): number {
  return ((packed & 0x0fffffff) | ((lifecycle & 0xf) << 28)) >>> 0;
}
