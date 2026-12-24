import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D128_SEED_MIN = 196_000_000;
export const D128_SEED_MAX = 196_999_999;
export const D128_SEALED_MIN = 196_850_000;
export const D128_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D128_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D128_INITIAL_BLUE_ROSTER = 600;
export const D128_INITIAL_ENEMY_PER_DAY = 600;
export const D128_TOTAL_SOLDIERS_PER_DAY = D128_INITIAL_BLUE_ROSTER + D128_INITIAL_ENEMY_PER_DAY;
export const D128_DAYS_PER_CAMPAIGN = 4;
export const D128_TICKS_PER_DAY = 800;

export const D128_PAIRED_SEEDS: readonly number[] = [
  196_000_001,
  196_000_002,
  196_000_003,
];

export type D128SeedSplit = 'dev' | 'sealed';

export const D128_V1_EXPECTED_PARAMS = 495;
export const D128_V1_EXPECTED_DIGEST = 'e308baf28fcbdb1f';
export const D128_V3_NEMESIS_EXPECTED_PARAMS = 495;
export const D128_V3_NEMESIS_EXPECTED_DIGEST = '92ebc3f5edb62f6b';

export type D128AblationConfigId =
  | 'baseline_none'
  | 'ablate_no_refusal'
  | 'ablate_no_rescue'
  | 'ablate_no_bridge'
  | 'full_combined_ops';

export interface D128SubsystemFlags {
  readonly enableRefusalGate: boolean;
  readonly enableRescue: boolean;
  readonly enableBridgeArbitration: boolean;
}

export interface D128AblationConfigSpec extends D128SubsystemFlags {
  readonly id: D128AblationConfigId;
  readonly label: string;
}

export const D128_ABLATION_CONFIGS: readonly D128AblationConfigSpec[] = [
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

export const D128_ABLATION_CONFIG_MAP: Record<D128AblationConfigId, D128AblationConfigSpec> = {
  baseline_none: D128_ABLATION_CONFIGS[0],
  ablate_no_refusal: D128_ABLATION_CONFIGS[1],
  ablate_no_rescue: D128_ABLATION_CONFIGS[2],
  ablate_no_bridge: D128_ABLATION_CONFIGS[3],
  full_combined_ops: D128_ABLATION_CONFIGS[4],
};

export type D128DayNumber = 1 | 2 | 3 | 4;

export type D128DayId =
  | 'day1_ashford_river_crossing_long_horizon'
  | 'day2_ashford_convoy_corridor_long_horizon'
  | 'day3_ashford_contested_ridge_long_horizon'
  | 'day4_ashford_outer_redoubt_long_horizon';

export interface D128DaySpec {
  readonly dayNumber: D128DayNumber;
  readonly id: D128DayId;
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

export interface D128DaySchedule {
  readonly dayNumber: D128DayNumber;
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

export interface D128SeedSchedule {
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
  readonly days: readonly D128DaySchedule[];
  readonly scheduleDigest: string;
}

export const D128_BASE_CAMPAIGN_DAYS: readonly D128DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_ashford_river_crossing_long_horizon',
    label: 'Day 1: Ashford River Crossing & Bridge Repair (800t)',
    terrainPreset: 'river_crossing',
    ticks: D128_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D128_INITIAL_ENEMY_PER_DAY,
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
    ticks: D128_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D128_INITIAL_ENEMY_PER_DAY,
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
    ticks: D128_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D128_INITIAL_ENEMY_PER_DAY,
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
    ticks: D128_TICKS_PER_DAY,
    decisionIntervalTicks: 20,
    enemyInitialCount: D128_INITIAL_ENEMY_PER_DAY,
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

export type D128ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D128SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D128SupplyLedger = Record<D128ResourceKind, D128SupplyBucket>;

export type D128BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D128BridgeState {
  bridgeId: string;
  status: D128BridgeStatus;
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
export interface D128RosterLedger {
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

export interface D128RefusalEvent {
  dayNumber: D128DayNumber;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D128RescueEvent {
  dayNumber: D128DayNumber;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia' | 'combat_kia_while_downed';
  medkitsUsed: number;
}

export interface D128DayResult {
  dayNumber: D128DayNumber;
  dayId: D128DayId;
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
  bridgeStatusEnd: D128BridgeStatus;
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
  rosterAfterDay: D128RosterLedger;
}

export interface D128CampaignConfig {
  seed: number;
  configId: D128AblationConfigId;
  initialBlueRoster?: number;
}

export interface D128CampaignResult {
  seed: number;
  split: D128SeedSplit;
  configId: D128AblationConfigId;
  flags: D128SubsystemFlags;
  schedule: D128SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  peakEngagedCount: number;
  days: D128DayResult[];
  finalRoster: D128RosterLedger;
  finalBridge: D128BridgeState;
  finalSupply: D128SupplyLedger;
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
  refusalEventsSample: D128RefusalEvent[];
  rescueEventsSample: D128RescueEvent[];
}
