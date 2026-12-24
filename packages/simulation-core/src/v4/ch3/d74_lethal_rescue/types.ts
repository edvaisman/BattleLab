/**
 * BattleLab Delivery 74 — Lethal-Start Downed-Soldier Rescue & Multi-Theater Local Initiative.
 * Closes D57's open gap by exercising genuine downed-soldier stabilization/extraction
 * under real lethal-start enemy fire across 3 distinct theaters.
 *
 * Strictly additive. Zero process.env flags. Zero V2/V3/V4 default changes.
 * Seed partition: 142,000,000 - 142,999,999
 *   Dev/selection:    142,000,000 - 142,849,999
 *   Sealed final 15%: 142,850,000 - 142,999,999
 */

export type PolicyMode =
  | 'rules'
  | 'learned_formation'
  | 'soldier_initiative';

export type TheaterId =
  | 'contested_ridge'
  | 'river_crossing'
  | 'supply_convoy_ambush';

export type SoldierRole = 'shield_bearer' | 'rifleman' | 'medic' | 'runner';

export type InitiativeActionType =
  | 'hold'
  | 'space_adjust'
  | 'take_cover'
  | 'rotate_front'
  | 'resupply'
  | 'rescue'
  | 'extract_cover'
  | 'local_withdraw'
  | 'assist_neighbor';

export type CommKind =
  | 'cover_call'
  | 'ammo_low'
  | 'help_needed'
  | 'soldier_down'
  | 'rotating'
  | 'withdrawing'
  | 'assisting'
  | 'rescuing';

export interface Vec2 {
  x: number;
  y: number;
}

export interface CoverNode {
  id: string;
  position: Vec2;
  radiusM: number;
  protection: number; // 0..1 damage & suppression reduction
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
  theater: TheaterId;
  anchor: Vec2;
  objectiveRadiusM: number;
  maxSoldierDriftM: number;
  minSquadInObjective: number;
  allowLocalWithdraw: boolean;
  allowNeighborAssist: boolean;
  allowRescue: boolean;
}

export interface HigherOfficerOrder {
  officerId: string;
  officerName: string;
  tick: number;
  mission: MissionMandate;
  priorityTargetId?: string;
  strictHold: boolean;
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
  kia: boolean;
  bleedoutTicksRemaining: number;
  timesDowned: number;
  timesRescued: number;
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
  subjectSoldierId?: string;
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
  allSquadCountInObjective: number;
}

export interface SoldierActionDecision {
  soldierId: string;
  action: InitiativeActionType;
  targetPos: Vec2;
  targetSoldierId?: string;
  reason: string;
  withinAuthority: boolean;
  objectivePreserved: boolean;
  commandOverrideRespected: boolean;
  doctrineCompliant: boolean;
  commMessage?: LocalCommMessage;
}

export interface FormationWeights {
  spacingGain: number;
  coverWeight: number;
  rotateStaminaThreshold: number;
  withdrawSuppressionThreshold: number;
  assistRadiusM: number;
}

export interface RescueEvent {
  tick: number;
  rescuerId: string;
  victimId: string;
  theater: TheaterId;
  bleedoutRemainingAtRescue: number;
  extractedToCoverId: string | null;
  withinAuthority: boolean;
  commandOverrideRespected: boolean;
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

export interface ConservationLedger {
  initialSquadSize: number;
  finalAlive: number;
  finalDowned: number;
  finalKia: number;
  initialMedkits: number;
  medkitsUsed: number;
  finalMedkitsRemaining: number;
  initialTotalAmmo: number;
  ammoSpent: number;
  finalSquadAmmo: number;
  finalDepotAmmo: number;
  initialEnemies: number;
  finalEnemiesActive: number;
  finalEnemiesEliminated: number;
  unitConservationViolations: number;
  medkitConservationViolations: number;
  ammoConservationViolations: number;
  enemyConservationViolations: number;
  totalConservationViolations: number;
}

export interface EncounterMetrics {
  objectiveHoldRate: number;
  objectiveAbandonedTicks: number;
  survivalRate: number;
  totalDownEvents: number;
  rescuesCompleted: number;
  kiaCount: number;
  rescueCompletionRate: number;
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
  commandOverrideViolations: number;
  doctrineBoundaryViolations: number;
  conservationViolations: number;
  officerOverridesRespected: number;
  avgStaminaRemaining: number;
  commMessagesSent: number;
  enemyCasualties: number;
  compositeInitiativeScore: number;
}

export interface EncounterResult {
  seed: number;
  theater: TheaterId;
  mode: PolicyMode;
  officerId: string;
  ticks: number;
  metrics: EncounterMetrics;
  conservation: ConservationLedger;
  rescueEvents: RescueEvent[];
  events: EncounterEvent[];
}

export interface ModeAggregate {
  mode: PolicyMode;
  theater: TheaterId | 'all_theaters';
  runs: number;
  meanObjectiveHoldRate: number;
  meanSurvivalRate: number;
  totalDownEvents: number;
  totalRescuesCompleted: number;
  totalKia: number;
  meanRescueCompletionRate: number;
  meanNeighborAssists: number;
  meanResupplies: number;
  meanRotations: number;
  meanLocalWithdrawals: number;
  meanCoverUtilization: number;
  meanSpacingErrorM: number;
  totalCollisionViolations: number;
  totalSightViolations: number;
  totalAuthorityViolations: number;
  totalCommandOverrideViolations: number;
  totalDoctrineBoundaryViolations: number;
  totalConservationViolations: number;
  meanOfficerOverridesRespected: number;
  meanAvgStamina: number;
  meanCommMessages: number;
  meanEnemyCasualties: number;
  meanCompositeInitiativeScore: number;
}
