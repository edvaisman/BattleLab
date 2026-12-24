import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D117_SEED_MIN = 185_000_000;
export const D117_SEED_MAX = 185_999_999;
export const D117_SEALED_MIN = 185_850_000;
export const D117_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D117_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D117_INITIAL_BLUE_ROSTER = 5_000;
export const D117_INITIAL_ENEMY_PER_DAY = 5_000;
export const D117_TOTAL_DIVISION_SOLDIERS = D117_INITIAL_BLUE_ROSTER + D117_INITIAL_ENEMY_PER_DAY;
export const D117_DAYS_PER_CAMPAIGN = 8;
export const D117_BOOTSTRAP_RESAMPLES = 1_000;
export const D117_V3_NEMESIS_EXPECTED_PARAMS = 495;
export const D117_V3_NEMESIS_EXPECTED_DIGEST = '92ebc3f5edb62f6b';

export const D117_PAIRED_SEEDS: readonly number[] = [
  185_000_001,
  185_000_002,
  185_000_003,
  185_000_004,
];

export type D117SeedSplit = 'dev' | 'sealed';
export type D117OpponentMode = 'attention_memory_v3';
export type D117FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';
export type D117DayNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type D117DayId =
  | 'day1_ashford_river_crossing_bridge_repair'
  | 'day2_ashford_convoy_corridor_north'
  | 'day3_ashford_contested_ridge_rescue'
  | 'day4_ashford_outer_redoubt_breakout'
  | 'day5_ashford_west_ford_counterstroke'
  | 'day6_ashford_valley_supply_gauntlet'
  | 'day7_ashford_heights_attrition_rescue'
  | 'day8_ashford_citadel_final_breakout';

export interface D117DaySpec {
  readonly dayNumber: D117DayNumber;
  readonly id: D117DayId;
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

export interface D117DaySchedule {
  readonly dayNumber: D117DayNumber;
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

export interface D117SeedSchedule {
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
  readonly days: readonly D117DaySchedule[];
  readonly scheduleDigest: string;
}

export const D117_BASE_CAMPAIGN_DAYS: readonly D117DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_ashford_river_crossing_bridge_repair',
    label: 'Day 1: Ashford River Crossing & Bridge Repair',
    terrainPreset: 'river_crossing',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.22,
    forestDensity: 0.14,
    riverWidth: 0.52,
    fortificationStrength: 0.2,
    xOffsetMeters: 62,
    baseStaminaMin: 0.24,
    baseStaminaMax: 0.42,
    baseCohesion: 0.46,
    baseMorale: -8,
    crossingPressureBonus: 0.26,
    refusalPullbackMeters: 16,
    dailyDemolitionTick: 16,
    dailyAmbushTick: 14,
    ambushDownTarget: 60,
    ambushSupplyLossFrac: 0.04,
    isBridgeWaveDay: true,
    isEvacDay: false,
  },
  {
    dayNumber: 2,
    id: 'day2_ashford_convoy_corridor_north',
    label: 'Day 2: Ashford Valley Convoy Corridor North',
    terrainPreset: 'open_plains',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.18,
    forestDensity: 0.1,
    riverWidth: 0,
    fortificationStrength: 0,
    xOffsetMeters: 64,
    baseStaminaMin: 0.28,
    baseStaminaMax: 0.46,
    baseCohesion: 0.5,
    baseMorale: -5,
    crossingPressureBonus: 0.18,
    refusalPullbackMeters: 14,
    dailyDemolitionTick: null,
    dailyAmbushTick: 18,
    ambushDownTarget: 24,
    ambushSupplyLossFrac: 0.04,
    isBridgeWaveDay: true,
    isEvacDay: false,
  },
  {
    dayNumber: 3,
    id: 'day3_ashford_contested_ridge_rescue',
    label: 'Day 3: Ashford Contested Ridge & Rescue',
    terrainPreset: 'rolling_hills',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.42,
    forestDensity: 0.16,
    riverWidth: 0,
    fortificationStrength: 0.25,
    xOffsetMeters: 58,
    baseStaminaMin: 0.22,
    baseStaminaMax: 0.38,
    baseCohesion: 0.42,
    baseMorale: -10,
    crossingPressureBonus: 0.24,
    refusalPullbackMeters: 18,
    dailyDemolitionTick: null,
    dailyAmbushTick: 12,
    ambushDownTarget: 120,
    ambushSupplyLossFrac: 0.045,
    isBridgeWaveDay: false,
    isEvacDay: true,
  },
  {
    dayNumber: 4,
    id: 'day4_ashford_outer_redoubt_breakout',
    label: 'Day 4: Ashford Outer Redoubt Breakout',
    terrainPreset: 'hilltop_fortress',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.48,
    forestDensity: 0.12,
    riverWidth: 0,
    fortificationStrength: 0.5,
    xOffsetMeters: 62,
    baseStaminaMin: 0.25,
    baseStaminaMax: 0.44,
    baseCohesion: 0.45,
    baseMorale: -7,
    crossingPressureBonus: 0.22,
    refusalPullbackMeters: 16,
    dailyDemolitionTick: null,
    dailyAmbushTick: 14,
    ambushDownTarget: 80,
    ambushSupplyLossFrac: 0.04,
    isBridgeWaveDay: false,
    isEvacDay: false,
  },
  {
    dayNumber: 5,
    id: 'day5_ashford_west_ford_counterstroke',
    label: 'Day 5: Ashford West Ford Counterstroke',
    terrainPreset: 'river_crossing',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.26,
    forestDensity: 0.16,
    riverWidth: 0.54,
    fortificationStrength: 0.22,
    xOffsetMeters: 60,
    baseStaminaMin: 0.22,
    baseStaminaMax: 0.4,
    baseCohesion: 0.44,
    baseMorale: -9,
    crossingPressureBonus: 0.28,
    refusalPullbackMeters: 17,
    dailyDemolitionTick: null,
    dailyAmbushTick: 13,
    ambushDownTarget: 72,
    ambushSupplyLossFrac: 0.05,
    isBridgeWaveDay: true,
    isEvacDay: false,
  },
  {
    dayNumber: 6,
    id: 'day6_ashford_valley_supply_gauntlet',
    label: 'Day 6: Ashford Valley Supply Gauntlet',
    terrainPreset: 'open_plains',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.2,
    forestDensity: 0.12,
    riverWidth: 0,
    fortificationStrength: 0.1,
    xOffsetMeters: 63,
    baseStaminaMin: 0.26,
    baseStaminaMax: 0.44,
    baseCohesion: 0.48,
    baseMorale: -6,
    crossingPressureBonus: 0.2,
    refusalPullbackMeters: 15,
    dailyDemolitionTick: null,
    dailyAmbushTick: 16,
    ambushDownTarget: 36,
    ambushSupplyLossFrac: 0.05,
    isBridgeWaveDay: true,
    isEvacDay: false,
  },
  {
    dayNumber: 7,
    id: 'day7_ashford_heights_attrition_rescue',
    label: 'Day 7: Ashford Heights Attrition & Rescue',
    terrainPreset: 'rolling_hills',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.45,
    forestDensity: 0.18,
    riverWidth: 0,
    fortificationStrength: 0.3,
    xOffsetMeters: 57,
    baseStaminaMin: 0.2,
    baseStaminaMax: 0.36,
    baseCohesion: 0.4,
    baseMorale: -11,
    crossingPressureBonus: 0.26,
    refusalPullbackMeters: 18,
    dailyDemolitionTick: null,
    dailyAmbushTick: 11,
    ambushDownTarget: 135,
    ambushSupplyLossFrac: 0.055,
    isBridgeWaveDay: false,
    isEvacDay: true,
  },
  {
    dayNumber: 8,
    id: 'day8_ashford_citadel_final_breakout',
    label: 'Day 8: Ashford Citadel Final Breakout',
    terrainPreset: 'hilltop_fortress',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D117_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.52,
    forestDensity: 0.14,
    riverWidth: 0,
    fortificationStrength: 0.6,
    xOffsetMeters: 60,
    baseStaminaMin: 0.23,
    baseStaminaMax: 0.42,
    baseCohesion: 0.43,
    baseMorale: -8,
    crossingPressureBonus: 0.24,
    refusalPullbackMeters: 17,
    dailyDemolitionTick: null,
    dailyAmbushTick: 13,
    ambushDownTarget: 95,
    ambushSupplyLossFrac: 0.045,
    isBridgeWaveDay: false,
    isEvacDay: false,
  },
];

export type D117ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D117SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D117SupplyLedger = Record<D117ResourceKind, D117SupplyBucket>;

export type D117BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D117BridgeState {
  bridgeId: string;
  status: D117BridgeStatus;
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

export interface D117RosterLedger {
  initialRoster: number;
  alive: number;
  killed: number;
  wounded: number;
  evacuated: number;
  rescuedCumulative: number;
  downsCumulative: number;
  bleedoutKiaCumulative: number;
  conservationDrift: number;
}

export interface D117RefusalEvent {
  dayNumber: D117DayNumber;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D117RescueEvent {
  dayNumber: D117DayNumber;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia';
  medkitsUsed: number;
}

export interface D117DayResult {
  dayNumber: D117DayNumber;
  dayId: D117DayId;
  terrainPreset: TerrainPreset;
  ticksRun: number;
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
  downsThisDay: number;
  rescuesThisDay: number;
  evacuationsThisDay: number;
  bleedoutKiaThisDay: number;
  refusalsThisDay: number;
  decisionsThisDay: number;
  bridgeStatusEnd: D117BridgeStatus;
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
  rosterAfterDay: D117RosterLedger;
}

export interface D117CampaignConfig {
  seed: number;
  opponentMode: D117OpponentMode;
  friendlyOpsMode: D117FriendlyOpsMode;
  initialBlueRoster?: number;
  useStructuredCloneHandoff?: boolean;
}

export interface D117CampaignResult {
  seed: number;
  split: D117SeedSplit;
  opponentMode: D117OpponentMode;
  friendlyOpsMode: D117FriendlyOpsMode;
  schedule: D117SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  days: D117DayResult[];
  finalRoster: D117RosterLedger;
  finalBridge: D117BridgeState;
  finalSupply: D117SupplyLedger;
  totalTicks: number;
  totalDecisions: number;
  totalRefusals: number;
  totalDowns: number;
  totalRescues: number;
  totalEvacuations: number;
  totalBleedoutKia: number;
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
  refusalEventsSample: D117RefusalEvent[];
  rescueEventsSample: D117RescueEvent[];
}

export interface D117StatSummary {
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  ci95Low: number;
  ci95High: number;
  bootstrapResamples: number;
}

export interface D117SeedPairComparison {
  seed: number;
  scheduleDigest: string;
  demolitionDay1Tick: number;
  bridgeRepairTarget: number;
  convoyDispatchInterval: number;
  convoyArrivalInterval: number;
  totalScheduledAmbushDowns: number;
  baselineCampaignDigest: string;
  combinedOpsCampaignDigest: string;
  baselineVeteranSurvivalPct: number;
  combinedOpsVeteranSurvivalPct: number;
  veteranSurvivalDeltaPp: number;
  baselineDownedRescued: number;
  combinedOpsDownedRescued: number;
  downedRescuedDelta: number;
  baselineRefusalsTriggered: number;
  combinedOpsRefusalsTriggered: number;
  refusalsTriggeredDelta: number;
  baselineBridgeDeadlocks: number;
  combinedOpsBridgeDeadlocks: number;
  bridgeDeadlocksEliminated: number;
  baselineSupplyDeliveryRatio: number;
  combinedOpsSupplyDeliveryRatio: number;
  supplyDeliveryRatioDelta: number;
  baselineMeanTickMs: number;
  combinedOpsMeanTickMs: number;
  meanTickMsDelta: number;
  baselineP95TickMs: number;
  combinedOpsP95TickMs: number;
  p95TickMsDelta: number;
  baselinePeakRssMb: number;
  combinedOpsPeakRssMb: number;
  baselineViolationsTotal: number;
  combinedOpsViolationsTotal: number;
}

export interface D117ModeAggregate {
  friendlyOpsMode: D117FriendlyOpsMode;
  runs: number;
  simulatedCampaignDays: number;
  peakTotalSoldiersOnField: number;
  veteranSurvivalPct: D117StatSummary;
  downedSoldiersRescued: D117StatSummary;
  totalDownedSoldiersRescued: number;
  activeRefusalsTriggered: D117StatSummary;
  totalActiveRefusalsTriggered: number;
  bridgeDeadlockTicks: D117StatSummary;
  totalBridgeDeadlockTicks: number;
  supplyDeliveryRatio: D117StatSummary;
  meanTickMs: D117StatSummary;
  p95TickMs: D117StatSummary;
  maxTickMs: number;
  peakRssMb: D117StatSummary;
  totalSimConservationViolations: number;
  totalTrueDeadViolations: number;
  totalNonFiniteViolations: number;
  totalOutOfBoundsViolations: number;
  totalFogLeakViolations: number;
  maxRosterDrift: number;
  maxSupplyDrift: number;
  bridgeRepairCompletionRate: number;
  cellDigest: string;
}

export interface D117StructuredCloneParityResult {
  seed: number;
  opponentMode: D117OpponentMode;
  friendlyOpsMode: D117FriendlyOpsMode;
  directCampaignDigest: string;
  clonedCampaignDigest: string;
  bitExactMatch: boolean;
  rosterMatch: boolean;
  bridgeMatch: boolean;
  supplyMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
}

export interface D117AshfordMatrixReport {
  delivery: string;
  baseCommit: string;
  seedPartition: {
    min: number;
    max: number;
    sealedMin: number;
  };
  nemesis: {
    modelId: D117OpponentMode;
    paramCount: number;
    weightDigest: string;
  };
  bootstrapResamples: number;
  scale: {
    initialBlueRoster: number;
    enemyPerDay: number;
    totalDivisionSoldiers: number;
    daysPerCampaign: number;
    pairedSeeds: number;
    totalCampaigns: number;
    totalSimulatedCampaignDays: number;
  };
  seeds: number[];
  opponentMode: D117OpponentMode;
  pairedComparisons: D117SeedPairComparison[];
  baselineAggregate: D117ModeAggregate;
  combinedOpsAggregate: D117ModeAggregate;
  deltaAggregate: {
    veteranSurvivalPp: D117StatSummary;
    downedRescued: D117StatSummary;
    totalDownedRescuedDelta: number;
    refusalsTriggered: D117StatSummary;
    totalRefusalsTriggeredDelta: number;
    bridgeDeadlocksEliminated: D117StatSummary;
    totalBridgeDeadlocksEliminated: number;
    supplyDeliveryRatio: D117StatSummary;
    meanTickMs: D117StatSummary;
    p95TickMs: D117StatSummary;
  };
  structuredCloneParity: D117StructuredCloneParityResult;
  totalViolations: {
    simConservation: number;
    trueDead: number;
    nonFinite: number;
    outOfBounds: number;
    fogLeak: number;
    maxRosterDrift: number;
    maxSupplyDrift: number;
  };
  peakRssBytes: number;
  peakRssMb: number;
  peakHeapUsedBytes: number;
  totalElapsedMs: number;
  runs: D117CampaignResult[];
}
