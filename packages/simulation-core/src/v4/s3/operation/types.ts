import type { ArmyId, Directive, TacticalStance, UnitTypeId } from '@battlelab/scenario-schema';
import type { EndReason } from '../../../v3/objective.js';

export const OPERATION_VERSION = 'v4-s3-living-op-v1' as const;

export type OperationStageId =
  | 'stage-1-scout-dusk'
  | 'stage-2-crossing'
  | 'stage-3-pursuit'
  | 'stage-4-finale';

export type OperationOptionId =
  | 'scout-west-draw'
  | 'scout-ridge-road'
  | 'force-bridge'
  | 'bypass-west-ford'
  | 'bypass-east-ford'
  | 'pursue-town'
  | 'pursue-woods'
  | 'finale-evacuation'
  | 'finale-counterattack';

export type BridgeState = 'unknown' | 'intact' | 'damaged' | 'destroyed';

export type PlanningRole =
  | 'scout'
  | 'screen'
  | 'flank'
  | 'main'
  | 'reserve'
  | 'rearguard'
  | 'evacuate'
  | 'hold';

export interface NamedGroupState {
  groupId: string;
  name: string;
  armyId: ArmyId;
  unitType: UnitTypeId;
  roleHint: 'line' | 'wing' | 'ranged' | 'reserve';
  initialCount: number;
  aliveCount: number;
  losses: number;
  ammoInitial: number;
  ammoRemaining: number;
  ammoSpent: number;
  /** 0 = fresh (stamina 1.0), 1 = exhausted (stamina 0.0). */
  fatigue: number;
  morale: number;
  destroyed: boolean;
}

export interface ScoutReport {
  id: string;
  stageId: OperationStageId;
  optionId: OperationOptionId;
  tick: number;
  routeId: string;
  summary: string;
  confirmedCrossingIds: string[];
  ambushRisk: 'low' | 'moderate' | 'high';
  visibilityConfidence: number; // 0..1
  enemyObjectiveEstimate: { x: number; z: number; label: string };
}

export interface OperationRequirements {
  minAliveRatio?: number;
  minTotalAlive?: number;
  minAmmoRatio?: number;
  maxFatigue?: number;
  requiresIntactBridge?: boolean;
  requiresScoutRoute?: string;
  maxReliefEtaMinutes?: number;
}

export interface OptionEligibility {
  optionId: OperationOptionId;
  label: string;
  viable: boolean;
  blockedReasons: string[];
}

export interface OperationOptionSpec {
  id: OperationOptionId;
  stageId: OperationStageId;
  label: string;
  theater: 'v4_wooded_ridge_hidden' | 'v4_river_valley' | 'v4_compact_town' | 'v3_contested_ridge';
  variant: 'fair' | 'assault' | 'evacuation';
  routeTag: string;
  description: string;
  travelMinutes: number;
  restRecovery: number;
  resupplyRatio: number;
  requirements: OperationRequirements;
  nextStageId: OperationStageId | null;
  objectives: Array<{
    id: string;
    label: string;
    x: number;
    z: number;
    radius: number;
    friendlyValue: number;
    enemyValue: number;
  }>;
  grantsScoutRoute?: string;
  bridgeImpactOnCostlyWin?: BridgeState;
  bridgeImpactOnCleanWin?: BridgeState;
}

export interface OperationStageSpec {
  id: OperationStageId;
  order: 1 | 2 | 3 | 4;
  title: string;
  summary: string;
  options: OperationOptionSpec[];
}

export interface GroupObjectivePlan {
  groupId: string;
  groupName: string;
  armyId: ArmyId;
  role: PlanningRole;
  objectiveId: string;
  objectiveLabel: string;
  targetX: number;
  targetZ: number;
  startX: number;
  startZ: number;
  stance: TacticalStance;
  directive: Directive;
  utilityScore: number;
  rationale: string;
}

export interface SideObjectivePlan {
  armyId: ArmyId;
  doctrine: string;
  primaryObjectiveId: string;
  totalUtility: number;
  assignments: GroupObjectivePlan[];
}

export interface BattleOutcomeRecord {
  stageId: OperationStageId;
  optionId: OperationOptionId;
  optionLabel: string;
  scenarioId: string;
  seed: number;
  ticksExecuted: number;
  durationSeconds: number;
  winnerArmyId: -1 | 0 | 1 | 2;
  engineReason: EndReason | 'deadline' | 'unknown';
  costlyWin: boolean;
  simDigest: string;
  friendlyStartAlive: number;
  friendlyEndAlive: number;
  friendlyLosses: number;
  enemyStartAlive: number;
  enemyEndAlive: number;
  enemyLosses: number;
  friendlyAmmoSpent: number;
  friendlyAmmoRemaining: number;
  friendlyAvgFatigueBefore: number;
  friendlyAvgFatigueAfter: number;
  bridgeStateBefore: BridgeState;
  bridgeStateAfter: BridgeState;
  reliefEtaBefore: number;
  reliefEtaAfter: number;
  friendlyPlan: SideObjectivePlan;
  enemyPlan: SideObjectivePlan;
  newScoutReport: ScoutReport | null;
  viableOptionsAfter: OptionEligibility[];
}

export interface OperationState {
  version: typeof OPERATION_VERSION;
  operationId: string;
  baseSeed: number;
  currentStageId: OperationStageId | null;
  completed: boolean;
  outcome: 'in-progress' | 'victory' | 'defeat' | 'draw';
  groups: NamedGroupState[];
  totalFriendlyLosses: number;
  totalEnemyLosses: number;
  bridgeState: BridgeState;
  reliefEtaMinutes: number;
  scoutsReports: ScoutReport[];
  discoveredRoutes: string[];
  history: BattleOutcomeRecord[];
  stateDigest: string;
}

export interface OperationCheckpoint {
  version: typeof OPERATION_VERSION;
  savedAtStageId: OperationStageId | null;
  battlesCompleted: number;
  digest: string;
  payloadJson: string;
}

export interface OperationRunOptions {
  /** Override max simulation ticks per stage (20 ticks/sec). Defaults to scenario mission limit. */
  maxTicksPerStage?: number;
  /** Optional enemy strength multiplier (>1.0 creates tougher, genuinely costly battles). */
  enemyCountMultiplier?: number;
  /** Optional enemy extra ammo/hp pressure toggle via legal scenario formation stance/count. */
  enemyAssaultPressure?: boolean;
  /** Optional per-stage seed offset for deterministic experimentation inside 96M partition. */
  seedStride?: number;
}
