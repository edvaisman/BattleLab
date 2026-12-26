import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D132_SEED_MIN = 200_000_000;
export const D132_SEED_MAX = 200_999_999;
export const D132_SEALED_MIN = 200_850_000;
export const D132_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D132_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D132_INITIAL_BLUE_ROSTER = 5_000;
export const D132_INITIAL_ENEMY_PER_DAY = 5_000;
export const D132_TOTAL_SOLDIERS_PER_DAY = D132_INITIAL_BLUE_ROSTER + D132_INITIAL_ENEMY_PER_DAY;
export const D132_DAYS_PER_CAMPAIGN = 4;
export const D132_TICKS_PER_DAY = 400;

export const D132_PAIRED_SEEDS: readonly number[] = [
  200_000_001,
  200_000_002,
];

export type D132SeedSplit = 'dev' | 'sealed';

export const D132_V1_EXPECTED_PARAMS = 495;
export const D132_V1_EXPECTED_DIGEST = 'e308baf28fcbdb1f';
export const D132_V3_NEMESIS_EXPECTED_PARAMS = 495;
export const D132_V3_NEMESIS_EXPECTED_DIGEST = '92ebc3f5edb62f6b';

export type D132AblationConfigId =
  | 'baseline_none'
  | 'ablate_no_refusal'
  | 'ablate_no_rescue'
  | 'ablate_no_bridge'
  | 'full_combined_ops';

export interface D132SubsystemFlags {
  readonly enableRefusalGate: boolean;
  readonly enableRescue: boolean;
  readonly enableBridgeArbitration: boolean;
}

export interface D132AblationConfigSpec extends D132SubsystemFlags {
  readonly id: D132AblationConfigId;
  readonly label: string;
}

export const D132_ABLATION_CONFIGS: readonly D132AblationConfigSpec[] = [
  {
    id: 'baseline_none',
    label: 'Baseline (none)',
    enableRefusalGate: false,
    enableRescue: false,
    enableBridgeArbitration: false,
  },
  {
    id: 'ablate_no_refusal',
    label: 'Ablate: no MLP v4 Refusal Gate',
    enableRefusalGate: false,
    enableRescue: true,
    enableBridgeArbitration: true,
  },
  {
    id: 'ablate_no_rescue',
    label: 'Ablate: no Medic Rescue',
    enableRefusalGate: true,
    enableRescue: false,
    enableBridgeArbitration: true,
  },
  {
    id: 'ablate_no_bridge',
    label: 'Ablate: no Bridge Arbitration',
    enableRefusalGate: true,
    enableRescue: true,
    enableBridgeArbitration: false,
  },
  {
    id: 'full_combined_ops',
    label: 'Full Combined-Ops (all 3)',
    enableRefusalGate: true,
    enableRescue: true,
    enableBridgeArbitration: true,
  },
];

export const D132_ABLATION_CONFIG_MAP: Record<D132AblationConfigId, D132AblationConfigSpec> = {
  baseline_none: D132_ABLATION_CONFIGS[0],
  ablate_no_refusal: D132_ABLATION_CONFIGS[1],
  ablate_no_rescue: D132_ABLATION_CONFIGS[2],
  ablate_no_bridge: D132_ABLATION_CONFIGS[3],
  full_combined_ops: D132_ABLATION_CONFIGS[4],
};

export type D132DayNumber = 1 | 2 | 3 | 4;

export type D132DayId =
  | 'day1_ashford_river_crossing_division'
  | 'day2_ashford_convoy_corridor_division'
  | 'day3_ashford_contested_ridge_division'
  | 'day4_ashford_outer_redoubt_division';

export interface D132DaySpec {
  readonly dayNumber: D132DayNumber;
  readonly id: D132DayId;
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

export interface D132DaySchedule {
  readonly dayNumber: D132DayNumber;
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

export interface D132SeedSchedule {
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
  readonly days: readonly D132DaySchedule[];
  readonly scheduleDigest: string;
}

export const D132_BASE_CAMPAIGN_DAYS: readonly D132DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_ashford_river_crossing_division',
    label: 'Day 1: Ashford River Crossing & Bridge Repair (400t)',
    terrainPreset: 'river_crossing',
    ticks: D132_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D132_INITIAL_ENEMY_PER_DAY,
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
    id: 'day2_ashford_convoy_corridor_division',
    label: 'Day 2: Ashford Valley Convoy Corridor (400t)',
    terrainPreset: 'open_plains',
    ticks: D132_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D132_INITIAL_ENEMY_PER_DAY,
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
    id: 'day3_ashford_contested_ridge_division',
    label: 'Day 3: Ashford Contested Ridge & Rescue (400t)',
    terrainPreset: 'rolling_hills',
    ticks: D132_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D132_INITIAL_ENEMY_PER_DAY,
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
    id: 'day4_ashford_outer_redoubt_division',
    label: 'Day 4: Ashford Outer Redoubt Breakout (400t)',
    terrainPreset: 'hilltop_fortress',
    ticks: D132_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D132_INITIAL_ENEMY_PER_DAY,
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

export type D132ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D132SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D132SupplyLedger = Record<D132ResourceKind, D132SupplyBucket>;

export type D132BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D132BridgeState {
  bridgeId: string;
  status: D132BridgeStatus;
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
export interface D132RosterLedger {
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

export interface D132RefusalEvent {
  dayNumber: D132DayNumber;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D132RescueEvent {
  dayNumber: D132DayNumber;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia' | 'combat_kia_while_downed';
  medkitsUsed: number;
}

export interface D132DayResult {
  dayNumber: D132DayNumber;
  dayId: D132DayId;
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
  bridgeStatusEnd: D132BridgeStatus;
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
  rosterAfterDay: D132RosterLedger;
}

export interface D132CampaignConfig {
  seed: number;
  configId: D132AblationConfigId;
  initialBlueRoster?: number;
}

export interface D132CampaignResult {
  seed: number;
  split: D132SeedSplit;
  configId: D132AblationConfigId;
  flags: D132SubsystemFlags;
  schedule: D132SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  peakEngagedCount: number;
  days: D132DayResult[];
  finalRoster: D132RosterLedger;
  finalBridge: D132BridgeState;
  finalSupply: D132SupplyLedger;
  totalTicks: number;
  totalDecisions: number;
  totalRefusals: number;
  totalDowns: number;
  totalRescues: number;
  totalEvacuations: number;
  totalRescuesAndEvacuations: number;
  totalPermanentKia: number;
  totalBleedoutDeaths: number;
  totalCombatKiaWhileDowned: number;
  totalNonEvacuatedWounded: number;
  totalPermanentLosses: number;
  totalEnemySimDeaths: number;
  exchangeRatio: number;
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
  refusalEventsSample: D132RefusalEvent[];
  rescueEventsSample: D132RescueEvent[];
}
