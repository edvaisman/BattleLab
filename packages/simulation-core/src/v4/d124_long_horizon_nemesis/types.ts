import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D124_SEED_MIN = 192_000_000;
export const D124_SEED_MAX = 192_999_999;
export const D124_SEALED_MIN = 192_850_000;
export const D124_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D124_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D124_INITIAL_BLUE_ROSTER = 600;
export const D124_INITIAL_ENEMY_PER_DAY = 600;
export const D124_TOTAL_SOLDIERS_PER_DAY = D124_INITIAL_BLUE_ROSTER + D124_INITIAL_ENEMY_PER_DAY;
export const D124_DAYS_PER_CAMPAIGN = 4;
export const D124_TICKS_PER_DAY = 800;
export const D124_BOOTSTRAP_RESAMPLES = 1_000;

export const D124_PAIRED_SEEDS: readonly number[] = [
  192_000_001,
  192_000_002,
  192_000_003,
];

export type D124SeedSplit = 'dev' | 'sealed';
export type D124OpponentMode =
  | 'rules_baseline'
  | 'attention_memory_trained'
  | 'attention_memory_v2'
  | 'attention_memory_v3';

export const D124_ENEMY_DOCTRINES: readonly D124OpponentMode[] = [
  'rules_baseline',
  'attention_memory_trained',
  'attention_memory_v2',
  'attention_memory_v3',
];

export const D124_V1_EXPECTED_PARAMS = 495;
export const D124_V1_EXPECTED_DIGEST = 'e308baf28fcbdb1f';
export const D124_V2_EXPECTED_PARAMS = 495;
export const D124_V2_EXPECTED_DIGEST = '03471acd56ab9389';
export const D124_V3_NEMESIS_EXPECTED_PARAMS = 495;
export const D124_V3_NEMESIS_EXPECTED_DIGEST = '92ebc3f5edb62f6b';

export type D124FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';
export type D124DayNumber = 1 | 2 | 3 | 4;

export type D124DayId =
  | 'day1_ashford_river_crossing_long_horizon'
  | 'day2_ashford_convoy_corridor_long_horizon'
  | 'day3_ashford_contested_ridge_long_horizon'
  | 'day4_ashford_outer_redoubt_long_horizon';

export interface D124DaySpec {
  readonly dayNumber: D124DayNumber;
  readonly id: D124DayId;
  readonly label: string;
  readonly terrainPreset: TerrainPreset;
  readonly ticks: number;
  readonly decisionIntervalTicks: number;
  readonly enemyInitialCount: number;
  readonly hillHeight: number;
  readonly forestDensity: number;
  readonly riverWidth: number;
  readonly fortificationStrength: number;
  readonly xOffsetMeters: number;
  readonly baseStaminaMin: number;
  readonly baseStaminaMax: number;
  readonly baseCohesion: number;
  readonly baseMorale: number;
  readonly crossingPressureBonus: number;
  readonly refusalPullbackMeters: number;
  readonly dailyDemolitionTick: number | null;
  readonly dailyAmbushTick: number;
  readonly ambushDownTarget: number;
  readonly ambushSupplyLossFrac: number;
  readonly isBridgeWaveDay: boolean;
  readonly isEvacDay: boolean;
}

export interface D124DaySchedule {
  readonly dayNumber: D124DayNumber;
  readonly dailyAmbushTick: number;
  readonly ambushDownTarget: number;
  readonly ambushSupplyLossFrac: number;
  readonly dailyDemolitionTick: number | null;
  readonly decisionIntervalTicks: number;
  readonly staminaMinOffset: number;
  readonly staminaMaxOffset: number;
  readonly cohesionOffset: number;
  readonly moraleOffset: number;
  readonly crossingPressureOffset: number;
}

export interface D124SeedSchedule {
  readonly seed: number;
  readonly demolitionDay1Tick: number;
  readonly bridgeRepairTarget: number;
  readonly engineerInterruptOffset: number;
  readonly waveSwitchInterval: number;
  readonly baselineDeadlockCadenceDemolished: number;
  readonly baselineDeadlockCadenceIntact: number;
  readonly convoyDispatchInterval: number;
  readonly convoyArrivalInterval: number;
  readonly dispatchScaleMultiplier: number;
  readonly bleedoutLimitTicks: number;
  readonly evacModulus: number;
  readonly days: readonly D124DaySchedule[];
  readonly scheduleDigest: string;
}

export const D124_BASE_CAMPAIGN_DAYS: readonly D124DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_ashford_river_crossing_long_horizon',
    label: 'Day 1: Ashford River Crossing & Bridge Repair (800t)',
    terrainPreset: 'river_crossing',
    ticks: D124_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D124_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.22,
    forestDensity: 0.14,
    riverWidth: 0.52,
    fortificationStrength: 0.2,
    xOffsetMeters: 34,
    baseStaminaMin: 0.26,
    baseStaminaMax: 0.44,
    baseCohesion: 0.48,
    baseMorale: -6,
    crossingPressureBonus: 0.26,
    refusalPullbackMeters: 14,
    dailyDemolitionTick: 120,
    dailyAmbushTick: 160,
    ambushDownTarget: 12,
    ambushSupplyLossFrac: 0.04,
    isBridgeWaveDay: true,
    isEvacDay: false,
  },
  {
    dayNumber: 2,
    id: 'day2_ashford_convoy_corridor_long_horizon',
    label: 'Day 2: Ashford Valley Convoy Corridor (800t)',
    terrainPreset: 'open_plains',
    ticks: D124_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D124_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.18,
    forestDensity: 0.1,
    riverWidth: 0,
    fortificationStrength: 0,
    xOffsetMeters: 36,
    baseStaminaMin: 0.3,
    baseStaminaMax: 0.48,
    baseCohesion: 0.52,
    baseMorale: -4,
    crossingPressureBonus: 0.18,
    refusalPullbackMeters: 12,
    dailyDemolitionTick: null,
    dailyAmbushTick: 220,
    ambushDownTarget: 10,
    ambushSupplyLossFrac: 0.04,
    isBridgeWaveDay: true,
    isEvacDay: false,
  },
  {
    dayNumber: 3,
    id: 'day3_ashford_contested_ridge_long_horizon',
    label: 'Day 3: Ashford Contested Ridge & Rescue (800t)',
    terrainPreset: 'rolling_hills',
    ticks: D124_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D124_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.42,
    forestDensity: 0.16,
    riverWidth: 0,
    fortificationStrength: 0.25,
    xOffsetMeters: 30,
    baseStaminaMin: 0.24,
    baseStaminaMax: 0.4,
    baseCohesion: 0.44,
    baseMorale: -8,
    crossingPressureBonus: 0.24,
    refusalPullbackMeters: 16,
    dailyDemolitionTick: null,
    dailyAmbushTick: 180,
    ambushDownTarget: 22,
    ambushSupplyLossFrac: 0.045,
    isBridgeWaveDay: false,
    isEvacDay: true,
  },
  {
    dayNumber: 4,
    id: 'day4_ashford_outer_redoubt_long_horizon',
    label: 'Day 4: Ashford Outer Redoubt Breakout (800t)',
    terrainPreset: 'hilltop_fortress',
    ticks: D124_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D124_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.48,
    forestDensity: 0.12,
    riverWidth: 0,
    fortificationStrength: 0.5,
    xOffsetMeters: 32,
    baseStaminaMin: 0.26,
    baseStaminaMax: 0.44,
    baseCohesion: 0.46,
    baseMorale: -6,
    crossingPressureBonus: 0.22,
    refusalPullbackMeters: 14,
    dailyDemolitionTick: null,
    dailyAmbushTick: 190,
    ambushDownTarget: 18,
    ambushSupplyLossFrac: 0.04,
    isBridgeWaveDay: false,
    isEvacDay: true,
  },
];

export type D124ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D124SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D124SupplyLedger = Record<D124ResourceKind, D124SupplyBucket>;

export type D124BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D124BridgeState {
  bridgeId: string;
  status: D124BridgeStatus;
  repairProgress: number;
  repairTarget: number;
  permanentlyCleared: boolean;
  deadlockTicks: number;
  waveSwitches: number;
  engineerWorkTicks: number;
  engineerInterrupts: number;
  convoysCrossed: number;
  convoysRerouted: number;
  demolitionTick: number | null;
  repairedTick: number | null;
  activeDirection: 'eastbound' | 'westbound';
  waveTicksInDirection: number;
}

/**
 * Exact non-overlapping roster accounting:
 * initialRoster === alive + evacuated + permanentKia + bleedoutDeaths + nonEvacuatedWounded
 */
export interface D124RosterLedger {
  initialRoster: number;
  alive: number;
  evacuated: number;
  permanentKia: number;
  bleedoutDeaths: number;
  nonEvacuatedWounded: number;
  totalPermanentLosses: number;
  trueBlueVeteranSurvivors: number;
  rescuedCumulative: number;
  downsCumulative: number;
  combatKiaWhileDownedCumulative: number;
  conservationDrift: number;
}

export interface D124RefusalEvent {
  dayNumber: D124DayNumber;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D124RescueEvent {
  dayNumber: D124DayNumber;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia' | 'combat_kia_while_downed';
  medkitsUsed: number;
}

export interface D124DayResult {
  dayNumber: D124DayNumber;
  dayId: D124DayId;
  terrainPreset: TerrainPreset;
  ticksRun: number;
  xOffsetMeters: number;
  dailyAmbushTick: number;
  ambushDownTarget: number;
  dailyDemolitionTick: number | null;
  decisionIntervalTicks: number;
  blueStartAlive: number;
  blueEndAlive: number;
  blueSimDeaths: number;
  enemyStartAlive: number;
  enemyEndAlive: number;
  enemySimDeaths: number;
  totalLiveSoldiersStart: number;
  peakEngagedCount: number;
  downsThisDay: number;
  rescuesThisDay: number;
  evacuationsThisDay: number;
  permanentKiaThisDay: number;
  bleedoutDeathsThisDay: number;
  combatKiaWhileDownedThisDay: number;
  nonEvacuatedWoundedThisDay: number;
  refusalsThisDay: number;
  decisionsThisDay: number;
  enemyStanceCounts: Record<string, number>;
  bridgeStatusEnd: D124BridgeStatus;
  bridgeDeadlockTicksThisDay: number;
  bridgePermanentlyCleared: boolean;
  supplyDeliveredThisDay: number;
  supplyConsumedThisDay: number;
  supplyLostThisDay: number;
  supplyDriftMax: number;
  rosterDrift: number;
  simConservationViolations: number;
  trueDeadViolations: number;
  nonFiniteViolations: number;
  outOfBoundsViolations: number;
  fogLeakViolations: number;
  dayElapsedMs: number;
  meanTickMs: number;
  p95TickMs: number;
  maxTickMs: number;
  dayDigest: string;
  rosterAfterDay: D124RosterLedger;
}

export interface D124CampaignConfig {
  seed: number;
  opponentMode: D124OpponentMode;
  friendlyOpsMode: D124FriendlyOpsMode;
  initialBlueRoster?: number;
  useStructuredCloneHandoff?: boolean;
}

export interface D124CampaignResult {
  seed: number;
  split: D124SeedSplit;
  opponentMode: D124OpponentMode;
  friendlyOpsMode: D124FriendlyOpsMode;
  schedule: D124SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  peakEngagedCount: number;
  days: D124DayResult[];
  finalRoster: D124RosterLedger;
  finalBridge: D124BridgeState;
  finalSupply: D124SupplyLedger;
  totalTicks: number;
  totalDecisions: number;
  totalRefusals: number;
  totalDowns: number;
  totalRescues: number;
  totalEvacuations: number;
  totalPermanentKia: number;
  totalBleedoutDeaths: number;
  totalCombatKiaWhileDowned: number;
  totalNonEvacuatedWounded: number;
  totalPermanentLosses: number;
  totalEnemySimDeaths: number;
  enemyStanceCounts: Record<string, number>;
  veteranSurvivalRate: number;
  veteranSurvivalPct: number;
  rescueRate: number;
  supplyDeliveryRatio: number;
  maxRosterDrift: number;
  maxSupplyDrift: number;
  totalSimConservationViolations: number;
  totalTrueDeadViolations: number;
  totalNonFiniteViolations: number;
  totalOutOfBoundsViolations: number;
  totalFogLeakViolations: number;
  totalBridgeDeadlockTicks: number;
  bridgeRepairCompleted: boolean;
  elapsedMs: number;
  meanTickMs: number;
  p95TickMs: number;
  maxTickMs: number;
  peakRssBytes: number;
  peakRssMb: number;
  peakHeapUsedBytes: number;
  friendlyWeightDigest: string;
  nemesisWeightDigest: string;
  nemesisParamCount: number;
  refusalGateCheckpointSha256: string;
  campaignDigest: string;
  refusalEventsSample: D124RefusalEvent[];
  rescueEventsSample: D124RescueEvent[];
}
