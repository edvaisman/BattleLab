import type { ArmyId, UnitTypeId } from '@battlelab/scenario-schema';
import type { EndReason } from '../../v3/objective.js';

export const SEASON_CAMPAIGN_VERSION = 'v4-d52-season-campaign-v1' as const;
export const SEASON_THEATER_ID = 'ashford_valley_theater' as const;

export type TheaterSectorId =
  | 'home_depot'
  | 'west_woods'
  | 'central_bridge'
  | 'west_ford'
  | 'old_mill'
  | 'market_town'
  | 'north_ridge'
  | 'east_depot'
  | 'west_causeway'
  | 'rail_cut'
  | 'citadel_gate'
  | 'citadel_crest';

export type TerritoryControl = 'friendly' | 'enemy' | 'contested';

export type SupplyRouteStatus = 'intact' | 'congested' | 'severed';

export type OfficerStatus = 'available' | 'wounded' | 'exhausted' | 'captured' | 'kia';

export type RecoveryPathId = 'rearguard_woods' | 'rally_mill';

export type EngagementId =
  | 'eng-1-dusk-recon'
  | 'eng-2-stone-bridge'
  | 'eng-2-west-ford'
  | 'eng-3-market-square'
  | 'eng-3-fallback-woods'
  | 'eng-3-rally-mill'
  | 'eng-4-north-ridge'
  | 'eng-5-east-depot'
  | 'eng-5-west-flank'
  | 'eng-6-rail-cut'
  | 'eng-7-citadel-approach'
  | 'eng-8-decisive-finale';

export type CampaignOutcome = 'in-progress' | 'victory' | 'defeat' | 'draw';

export type CampaignLossReason =
  | 'none'
  | 'army_destroyed'
  | 'finale_defeated'
  | 'supply_collapse'
  | 'consec_defeats_home_lost';

export interface TheaterSectorSpec {
  id: TheaterSectorId;
  label: string;
  x: number;
  z: number;
  supplyValue: number;
  defenseBonus: number;
  initialControl: TerritoryControl;
  adjacent: TheaterSectorId[];
}

export interface SupplyRouteSpec {
  id: string;
  label: string;
  from: TheaterSectorId;
  to: TheaterSectorId;
  via: TheaterSectorId[];
  capacity: number;
  requiresBridge?: boolean;
}

export interface SupplyRouteState {
  id: string;
  label: string;
  status: SupplyRouteStatus;
  throughputRatio: number; // 0..1
  blockedBySectors: TheaterSectorId[];
  bridgeBlocked: boolean;
}

export interface OfficerState {
  officerId: string;
  name: string;
  rank: 'general' | 'colonel' | 'captain';
  specialty: 'assault' | 'defense' | 'scout' | 'logistics';
  status: OfficerStatus;
  moraleBonus: number;
  recoveryDaysRemaining: number;
  fatigue: number; // 0..1
  assignedSectorId: TheaterSectorId | null;
  battlesLed: number;
}

export interface SeasonUnitState {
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
  /** 0 = fresh, 1 = completely exhausted */
  fatigue: number;
  exhausted: boolean;
  restCooldownDays: number;
  morale: number;
  destroyed: boolean;
}

export interface PriorCommitment {
  id: string;
  sectorId: TheaterSectorId;
  label: string;
  committedTroops: number;
  officerId: string | null;
  expiresOnDay: number;
  active: boolean;
}

export interface EnemySighting {
  id: string;
  sectorId: TheaterSectorId;
  discoveredOnDay: number;
  sourceEngagementId: EngagementId;
  estimatedEnemyStrength: number;
  confidence: number; // 0..1
  ambushRisk: 'low' | 'moderate' | 'high';
  revealedRouteTag: string | null;
  expiresOnDay: number;
}

export interface EngagementRequirements {
  minAliveRatio?: number;
  minAmmoRatio?: number;
  maxAvgFatigue?: number;
  requiresBridgeIntact?: boolean;
  requiresSupplyRouteIntact?: boolean;
  requiresSightingTag?: string;
  requiresAvailableOfficer?: boolean;
}

export interface EngagementSpec {
  id: EngagementId;
  day: number;
  label: string;
  sectorId: TheaterSectorId;
  theaterTemplate: 'v4_wooded_ridge_hidden' | 'v4_river_valley' | 'v4_compact_town' | 'v3_contested_ridge';
  variant: 'fair' | 'assault' | 'evacuation';
  routeTag: string;
  description: string;
  isRecoveryPath?: RecoveryPathId;
  isFinale?: boolean;
  restRecovery: number;
  baseResupplyRatio: number;
  fatigueDelta: number;
  commitmentCostTroops?: number;
  commitmentSectorId?: TheaterSectorId;
  commitmentDurationDays?: number;
  grantsSightingTag?: string;
  bridgeImpactOnCostlyWin?: 'intact' | 'damaged' | 'destroyed';
  bridgeImpactOnDefeat?: 'intact' | 'damaged' | 'destroyed';
  requirements: EngagementRequirements;
  nextOnWin: EngagementId[];
  nextOnDefeat: EngagementId[];
}

export interface EngagementEligibility {
  engagementId: EngagementId;
  label: string;
  day: number;
  sectorId: TheaterSectorId;
  viable: boolean;
  blockedReasons: string[];
  isRecoveryPath?: RecoveryPathId;
}

export interface EngagementHistoryRecord {
  index: number;
  day: number;
  engagementId: EngagementId;
  label: string;
  sectorId: TheaterSectorId;
  scenarioId: string;
  seed: number;
  ticksExecuted: number;
  winnerArmyId: -1 | 0 | 1 | 2;
  engineReason: EndReason | 'deadline' | 'unknown';
  costlyWin: boolean;
  simDigest: string;
  leadOfficerId: string | null;
  friendlyStartAlive: number;
  friendlyEndAlive: number;
  friendlyLosses: number;
  enemyStartAlive: number;
  enemyEndAlive: number;
  enemyLosses: number;
  ammoSpent: number;
  ammoRemaining: number;
  suppliesConsumed: number;
  suppliesRemaining: number;
  avgFatigueBefore: number;
  avgFatigueAfter: number;
  exhaustedCountAfter: number;
  territoryBefore: TerritoryControl;
  territoryAfter: TerritoryControl;
  bridgeStateBefore: 'intact' | 'damaged' | 'destroyed';
  bridgeStateAfter: 'intact' | 'damaged' | 'destroyed';
  supplyThroughputAfter: number;
  newSighting: EnemySighting | null;
  woundedOfficerId: string | null;
  nextOptions: EngagementId[];
}

export interface SeasonCampaignState {
  version: typeof SEASON_CAMPAIGN_VERSION;
  campaignId: string;
  theaterId: typeof SEASON_THEATER_ID;
  baseSeed: number;
  day: number;
  completed: boolean;
  outcome: CampaignOutcome;
  lossReason: CampaignLossReason;
  lastEngagementId: EngagementId | null;
  availableEngagements: EngagementId[];
  territory: Record<TheaterSectorId, TerritoryControl>;
  bridgeState: 'intact' | 'damaged' | 'destroyed';
  supplyRoutes: SupplyRouteState[];
  suppliesRemaining: number;
  suppliesInitial: number;
  officers: OfficerState[];
  units: SeasonUnitState[];
  commitments: PriorCommitment[];
  sightings: EnemySighting[];
  consecutiveDefeats: number;
  totalFriendlyLosses: number;
  totalEnemyLosses: number;
  history: EngagementHistoryRecord[];
  stateDigest: string;
}

export interface SeasonSnapshot {
  version: typeof SEASON_CAMPAIGN_VERSION;
  campaignId: string;
  theaterId: typeof SEASON_THEATER_ID;
  day: number;
  battlesCompleted: number;
  lastEngagementId: EngagementId | null;
  digest: string;
  payloadJson: string;
}

export interface SeasonCrashJournal {
  version: typeof SEASON_CAMPAIGN_VERSION;
  campaignId: string;
  primary: SeasonSnapshot;
  backup: SeasonSnapshot | null;
  writtenAtBattleIndex: number;
}

export interface SeasonRecoveryReport {
  recovered: boolean;
  usedBackup: boolean;
  recoveredAtBattleIndex: number;
  digestMatch: boolean;
  casualtiesLost: number;
  suppliesLost: number;
  state: SeasonCampaignState;
}

export interface SeasonRunOptions {
  /** Override simulation ticks per engagement (20 ticks/sec). */
  maxTicksPerEngagement?: number;
  /** Scale enemy counts (>1.0 creates tougher/costlier engagements). */
  enemyCountMultiplier?: number;
  /** Override seed stride between engagements. */
  seedStride?: number;
  /** Force aggressive enemy charge doctrine for pressure tests. */
  enemyAssaultPressure?: boolean;
  /** Explicit deterministic outcome override ONLY disallowed — real BattleSimulation always runs. */
  leadOfficerId?: string;
}
