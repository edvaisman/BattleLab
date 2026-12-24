import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D121_SEED_MIN = 189_000_000;
export const D121_SEED_MAX = 189_999_999;
export const D121_SEALED_MIN = 189_850_000;
export const D121_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D121_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D121_INITIAL_BLUE_ROSTER = 1_500;
export const D121_INITIAL_ENEMY_PER_DAY = 1_500;
export const D121_TOTAL_DIVISION_SOLDIERS = D121_INITIAL_BLUE_ROSTER + D121_INITIAL_ENEMY_PER_DAY;
export const D121_DAYS_PER_CAMPAIGN = 8;
export const D121_BOOTSTRAP_RESAMPLES = 1_000;
export const D121_V3_NEMESIS_EXPECTED_PARAMS = 495;
export const D121_V3_NEMESIS_EXPECTED_DIGEST = '92ebc3f5edb62f6b';

export const D121_PAIRED_SEEDS: readonly number[] = [
  189_000_001,
  189_000_002,
  189_000_003,
];

export type D121SeedSplit = 'dev' | 'sealed';
export type D121OpponentMode =
  | 'rules_baseline'
  | 'attention_memory_trained'
  | 'attention_memory_v2'
  | 'attention_memory_v3';

export const D121_ENEMY_DOCTRINES: readonly D121OpponentMode[] = [
  'rules_baseline',
  'attention_memory_trained',
  'attention_memory_v2',
  'attention_memory_v3',
];

export const D121_V1_EXPECTED_PARAMS = 495;
export const D121_V1_EXPECTED_DIGEST = 'e308baf28fcbdb1f';
export const D121_V2_EXPECTED_PARAMS = 495;
export const D121_V2_EXPECTED_DIGEST = '03471acd56ab9389';
export type D121FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';
export type D121DayNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type D121DayId =
  | 'day1_ashford_river_crossing_bridge_repair'
  | 'day2_ashford_convoy_corridor_north'
  | 'day3_ashford_contested_ridge_rescue'
  | 'day4_ashford_outer_redoubt_breakout'
  | 'day5_ashford_west_ford_counterstroke'
  | 'day6_ashford_valley_supply_gauntlet'
  | 'day7_ashford_heights_attrition_rescue'
  | 'day8_ashford_citadel_final_breakout';

export interface D121DaySpec {
  readonly dayNumber: D121DayNumber;
  readonly id: D121DayId;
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

export interface D121DaySchedule {
  readonly dayNumber: D121DayNumber;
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

export interface D121SeedSchedule {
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
  readonly days: readonly D121DaySchedule[];
  readonly scheduleDigest: string;
}

export const D121_BASE_CAMPAIGN_DAYS: readonly D121DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_ashford_river_crossing_bridge_repair',
    label: 'Day 1: Ashford River Crossing & Bridge Repair',
    terrainPreset: 'river_crossing',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 18,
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
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 7,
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
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 36,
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
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 24,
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
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 22,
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
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 11,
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
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 40,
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
    enemyInitialCount: D121_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 28,
    ambushSupplyLossFrac: 0.045,
    isBridgeWaveDay: false,
    isEvacDay: false,
  },
];

export type D121ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D121SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D121SupplyLedger = Record<D121ResourceKind, D121SupplyBucket>;

export type D121BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D121BridgeState {
  bridgeId: string;
  status: D121BridgeStatus;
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

export interface D121RosterLedger {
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

export interface D121RefusalEvent {
  dayNumber: D121DayNumber;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D121RescueEvent {
  dayNumber: D121DayNumber;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia';
  medkitsUsed: number;
}

export interface D121DayResult {
  dayNumber: D121DayNumber;
  dayId: D121DayId;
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
  bridgeStatusEnd: D121BridgeStatus;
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
  rosterAfterDay: D121RosterLedger;
}

export interface D121CampaignConfig {
  seed: number;
  opponentMode: D121OpponentMode;
  friendlyOpsMode: D121FriendlyOpsMode;
  initialBlueRoster?: number;
  useStructuredCloneHandoff?: boolean;
}

export interface D121CampaignResult {
  seed: number;
  split: D121SeedSplit;
  opponentMode: D121OpponentMode;
  friendlyOpsMode: D121FriendlyOpsMode;
  schedule: D121SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  days: D121DayResult[];
  finalRoster: D121RosterLedger;
  finalBridge: D121BridgeState;
  finalSupply: D121SupplyLedger;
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
  refusalEventsSample: D121RefusalEvent[];
  rescueEventsSample: D121RescueEvent[];
}

export interface D121StatSummary {
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  ci95Low: number;
  ci95High: number;
  bootstrapResamples: number;
}

export interface D121SeedPairComparison {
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

export interface D121ModeAggregate {
  friendlyOpsMode: D121FriendlyOpsMode;
  runs: number;
  simulatedCampaignDays: number;
  peakTotalSoldiersOnField: number;
  veteranSurvivalPct: D121StatSummary;
  downedSoldiersRescued: D121StatSummary;
  totalDownedSoldiersRescued: number;
  activeRefusalsTriggered: D121StatSummary;
  totalActiveRefusalsTriggered: number;
  bridgeDeadlockTicks: D121StatSummary;
  totalBridgeDeadlockTicks: number;
  supplyDeliveryRatio: D121StatSummary;
  meanTickMs: D121StatSummary;
  p95TickMs: D121StatSummary;
  maxTickMs: number;
  peakRssMb: D121StatSummary;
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

export interface D121StructuredCloneParityResult {
  seed: number;
  opponentMode: D121OpponentMode;
  friendlyOpsMode: D121FriendlyOpsMode;
  directCampaignDigest: string;
  clonedCampaignDigest: string;
  bitExactMatch: boolean;
  rosterMatch: boolean;
  bridgeMatch: boolean;
  supplyMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
}

export interface D121AshfordMatrixReport {
  delivery: string;
  baseCommit: string;
  seedPartition: {
    min: number;
    max: number;
    sealedMin: number;
  };
  nemesis: {
    modelId: D121OpponentMode;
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
  opponentMode: D121OpponentMode;
  pairedComparisons: D121SeedPairComparison[];
  baselineAggregate: D121ModeAggregate;
  combinedOpsAggregate: D121ModeAggregate;
  deltaAggregate: {
    veteranSurvivalPp: D121StatSummary;
    downedRescued: D121StatSummary;
    totalDownedRescuedDelta: number;
    refusalsTriggered: D121StatSummary;
    totalRefusalsTriggeredDelta: number;
    bridgeDeadlocksEliminated: D121StatSummary;
    totalBridgeDeadlocksEliminated: number;
    supplyDeliveryRatio: D121StatSummary;
    meanTickMs: D121StatSummary;
    p95TickMs: D121StatSummary;
  };
  structuredCloneParity: D121StructuredCloneParityResult;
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
  runs: D121CampaignResult[];
}
