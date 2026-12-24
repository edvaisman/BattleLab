import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D112_SEED_MIN = 180_000_000;
export const D112_SEED_MAX = 180_999_999;
export const D112_SEALED_MIN = 180_850_000;
export const D112_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D112_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D112_INITIAL_BLUE_ROSTER = 5_000;
export const D112_INITIAL_ENEMY_PER_DAY = 5_000;
export const D112_TOTAL_DIVISION_SOLDIERS = D112_INITIAL_BLUE_ROSTER + D112_INITIAL_ENEMY_PER_DAY;
export const D112_BOOTSTRAP_RESAMPLES = 1_000;

export const D112_PAIRED_SEEDS: readonly number[] = [
  180_000_001,
  180_000_002,
  180_000_003,
  180_000_004,
  180_000_005,
];

export type D112SeedSplit = 'dev' | 'sealed';

export type D112OpponentMode = 'rules_baseline' | 'neural_nemesis';
export type D112FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';

export type D112DayId =
  | 'day1_river_crossing_bridge_repair'
  | 'day2_convoy_resupply_corridor'
  | 'day3_contested_ridge_rescue'
  | 'day4_final_breakout';

export interface D112DaySpec {
  readonly dayNumber: 1 | 2 | 3 | 4;
  readonly id: D112DayId;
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
}

export interface D112DaySchedule {
  readonly dayNumber: 1 | 2 | 3 | 4;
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

export interface D112SeedSchedule {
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
  readonly days: readonly [D112DaySchedule, D112DaySchedule, D112DaySchedule, D112DaySchedule];
  readonly scheduleDigest: string;
}

export const D112_BASE_CAMPAIGN_DAYS: readonly D112DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_river_crossing_bridge_repair',
    label: 'Day 1: River Crossing & Bridge Repair (Stochastic 10k)',
    terrainPreset: 'river_crossing',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D112_INITIAL_ENEMY_PER_DAY,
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
  },
  {
    dayNumber: 2,
    id: 'day2_convoy_resupply_corridor',
    label: 'Day 2: Convoy Resupply Corridor (Stochastic 10k)',
    terrainPreset: 'open_plains',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D112_INITIAL_ENEMY_PER_DAY,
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
    ambushDownTarget: 0,
    ambushSupplyLossFrac: 0.04,
  },
  {
    dayNumber: 3,
    id: 'day3_contested_ridge_rescue',
    label: 'Day 3: Contested Ridge Counterattack & Rescue (Stochastic 10k)',
    terrainPreset: 'rolling_hills',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D112_INITIAL_ENEMY_PER_DAY,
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
    ambushSupplyLossFrac: 0.04,
  },
  {
    dayNumber: 4,
    id: 'day4_final_breakout',
    label: 'Day 4: Final Breakout (Stochastic 10k)',
    terrainPreset: 'hilltop_fortress',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D112_INITIAL_ENEMY_PER_DAY,
    hillHeight: 0.48,
    forestDensity: 0.12,
    riverWidth: 0,
    fortificationStrength: 0.55,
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
  },
];

export type D112ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D112SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D112SupplyLedger = Record<D112ResourceKind, D112SupplyBucket>;

export type D112BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D112BridgeState {
  bridgeId: string;
  status: D112BridgeStatus;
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

export interface D112RosterLedger {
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

export interface D112RefusalEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D112RescueEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia';
  medkitsUsed: number;
}

export interface D112DayResult {
  dayNumber: 1 | 2 | 3 | 4;
  dayId: D112DayId;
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
  bridgeStatusEnd: D112BridgeStatus;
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
  rosterAfterDay: D112RosterLedger;
}

export interface D112CampaignConfig {
  seed: number;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  initialBlueRoster?: number;
  useStructuredCloneHandoff?: boolean;
}

export interface D112CampaignResult {
  seed: number;
  split: D112SeedSplit;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  schedule: D112SeedSchedule;
  scheduleDigest: string;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  days: D112DayResult[];
  finalRoster: D112RosterLedger;
  finalBridge: D112BridgeState;
  finalSupply: D112SupplyLedger;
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
  commanderWeightDigest: string;
  refusalGateCheckpointSha256: string;
  campaignDigest: string;
  refusalEventsSample: D112RefusalEvent[];
  rescueEventsSample: D112RescueEvent[];
}

export interface D112StatSummary {
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  ci95Low: number;
  ci95High: number;
  bootstrapResamples: number;
}

export interface D112SeedPairComparison {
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

export interface D112ModeAggregate {
  friendlyOpsMode: D112FriendlyOpsMode;
  runs: number;
  simulatedCampaignDays: number;
  peakTotalSoldiersOnField: number;
  veteranSurvivalPct: D112StatSummary;
  downedSoldiersRescued: D112StatSummary;
  totalDownedSoldiersRescued: number;
  activeRefusalsTriggered: D112StatSummary;
  totalActiveRefusalsTriggered: number;
  bridgeDeadlockTicks: D112StatSummary;
  totalBridgeDeadlockTicks: number;
  supplyDeliveryRatio: D112StatSummary;
  meanTickMs: D112StatSummary;
  p95TickMs: D112StatSummary;
  maxTickMs: number;
  peakRssMb: D112StatSummary;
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

export interface D112StructuredCloneParityResult {
  seed: number;
  opponentMode: D112OpponentMode;
  friendlyOpsMode: D112FriendlyOpsMode;
  directCampaignDigest: string;
  clonedCampaignDigest: string;
  bitExactMatch: boolean;
  rosterMatch: boolean;
  bridgeMatch: boolean;
  supplyMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
}

export interface D112StochasticMatrixReport {
  delivery: string;
  baseCommit: string;
  seedPartition: {
    min: number;
    max: number;
    sealedMin: number;
  };
  bootstrapResamples: number;
  scale: {
    initialBlueRoster: number;
    enemyPerDay: number;
    totalDivisionSoldiers: number;
    pairedSeeds: number;
    totalCampaigns: number;
    totalSimulatedCampaignDays: number;
  };
  seeds: number[];
  opponentMode: D112OpponentMode;
  pairedComparisons: D112SeedPairComparison[];
  baselineAggregate: D112ModeAggregate;
  combinedOpsAggregate: D112ModeAggregate;
  deltaAggregate: {
    veteranSurvivalPp: D112StatSummary;
    downedRescued: D112StatSummary;
    totalDownedRescuedDelta: number;
    refusalsTriggered: D112StatSummary;
    totalRefusalsTriggeredDelta: number;
    bridgeDeadlocksEliminated: D112StatSummary;
    totalBridgeDeadlocksEliminated: number;
    supplyDeliveryRatio: D112StatSummary;
    meanTickMs: D112StatSummary;
    p95TickMs: D112StatSummary;
  };
  structuredCloneParity: D112StructuredCloneParityResult;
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
  runs: D112CampaignResult[];
}
