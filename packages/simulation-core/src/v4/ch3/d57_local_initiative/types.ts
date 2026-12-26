/**
 * Neon #164 Delivery 57 — "Initiative below the commander"
 * Strictly additive local squad formation & soldier initiative layer.
 * Zero process.env flags. Zero side effects on V2/V3/V4 defaults.
 */

export type PolicyMode =
  | 'control_noop'
  | 'rules'
  | 'learned_formation'
  | 'soldier_initiative';

export type SoldierRole = 'shield_bearer' | 'rifleman' | 'medic' | 'runner';

export type InitiativeActionType =
  | 'hold'
  | 'space_adjust'
  | 'take_cover'
  | 'rotate_front'
  | 'resupply'
  | 'rescue'
  | 'local_withdraw'
  | 'assist_neighbor';

export type CommKind =
  | 'cover_call'
  | 'ammo_low'
  | 'help_needed'
  | 'rotating'
  | 'withdrawing'
  | 'assisting';

export interface Vec2 {
  x: number;
  y: number;
}

export interface CoverNode {
  id: string;
  position: Vec2;
  radiusM: number;
  protection: number; // 0..1 damage/suppression reduction
  capacity: number;
}

export interface SupplyDepot {
  id: string;
  position: Vec2;
  ammoStock: number;
  medkits: number;
  radiusM: number;
}

export interface Obstacle {
  id: string;
  position: Vec2;
  radiusM: number;
  blocksSight: boolean;
}

export interface MissionMandate {
  id: string;
  anchor: Vec2;
  objectiveRadiusM: number;
  maxSoldierDriftM: number;
  minSquadInObjective: number;
  allowLocalWithdraw: boolean;
  allowNeighborAssist: boolean;
}

export interface HigherOfficerOrder {
  officerId: string;
  officerName: string;
  tick: number;
  mission: MissionMandate;
  priorityTargetId?: string;
  strictHold?: boolean;
}

export interface SoldierState {
  id: string;
  role: SoldierRole;
  position: Vec2;
  velocity: Vec2;
  facingRad: number;
  radiusM: number;
  hp: number;
  maxHp: number;
  wounded: boolean;
  down: boolean;
  suppression: number; // 0..1
  stamina: number; // 0..1
  maxStamina: number;
  ammo: number;
  maxAmmo: number;
  inCoverId: string | null;
  sightRangeM: number;
  radioRangeM: number;
  assignedSlot: Vec2;
  missionId: string;
  fatigueTicks: number;
  assistedCount: number;
  rescuedCount: number;
  resuppliedCount: number;
  rotatedCount: number;
  withdrawCount: number;
}

export interface EnemyContact {
  id: string;
  position: Vec2;
  hp: number;
  maxHp: number;
  firePower: number;
  rangeM: number;
  flankAngleRad: number;
  active: boolean;
}

export interface LocalCommMessage {
  fromId: string;
  toId: string;
  tick: number;
  kind: CommKind;
  position: Vec2;
}

export interface SharedPolicyObservation {
  tick: number;
  self: SoldierState;
  neighborsInSight: SoldierState[];
  messagesReceived: LocalCommMessage[];
  enemiesInSight: EnemyContact[];
  coverNodes: CoverNode[];
  supplyDepot: SupplyDepot;
  obstacles: Obstacle[];
  order: HigherOfficerOrder;
}

export interface SoldierActionDecision {
  soldierId: string;
  action: InitiativeActionType;
  targetPos: Vec2;
  targetSoldierId?: string;
  reason: string;
  withinAuthority: boolean;
  objectivePreserved: boolean;
  commMessage?: LocalCommMessage;
}

export interface FormationWeights {
  spacingGain: number; // desired extra spacing multiplier under fire
  coverWeight: number; // priority weight for seeking nearby cover
  rotateStaminaThreshold: number; // stamina threshold to rotate front
  withdrawSuppressionThreshold: number; // suppression threshold for local withdraw
  assistRadiusM: number; // range to assist neighbor without leaving objective
}

export interface EncounterEvent {
  tick: number;
  soldierId: string;
  action: InitiativeActionType;
  targetSoldierId?: string;
  reason: string;
  withinAuthority: boolean;
  objectivePreserved: boolean;
}

export interface EncounterMetrics {
  objectiveHoldRate: number;
  objectiveAbandonedTicks: number;
  survivalRate: number;
  rescuesCompleted: number;
  neighborAssistsCompleted: number;
  resuppliesCompleted: number;
  rotationsCompleted: number;
  localWithdrawalsCompleted: number;
  coverUtilizationRate: number;
  meanSpacingErrorM: number;
  minPairwiseClearanceM: number;
  collisionViolations: number;
  sightViolations: number;
  authorityViolations: number;
  officerOverridesRespected: number;
  avgStaminaRemaining: number;
  commMessagesSent: number;
  enemyCasualties: number;
  finalScore: number;
}

export interface NeighborHelpSummary {
  assistedNeighborId: string;
  helperSoldierId: string;
  assistActions: number;
  rescueActions: number;
  neighborSurvived: boolean;
  neighborFinalHp: number;
  objectiveHoldRate: number;
  objectiveAbandonedTicks: number;
  changedFromControl: boolean;
}

export interface EncounterResult {
  seed: number;
  mode: PolicyMode;
  officerId: string;
  ticks: number;
  metrics: EncounterMetrics;
  helpNeighborDemo: NeighborHelpSummary;
  events: EncounterEvent[];
}

export interface ModeAggregate {
  mode: PolicyMode;
  runs: number;
  meanObjectiveHoldRate: number;
  meanSurvivalRate: number;
  meanRescues: number;
  meanNeighborAssists: number;
  meanResupplies: number;
  meanRotations: number;
  meanLocalWithdrawals: number;
  meanCoverUtilization: number;
  meanSpacingErrorM: number;
  totalCollisionViolations: number;
  totalSightViolations: number;
  totalAuthorityViolations: number;
  meanAvgStamina: number;
  meanCommMessages: number;
  meanEnemyCasualties: number;
  meanFinalScore: number;
}
