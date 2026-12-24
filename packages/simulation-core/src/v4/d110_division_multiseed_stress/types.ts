import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D110_SEED_MIN = 178_000_000;
export const D110_SEED_MAX = 178_999_999;
export const D110_SEALED_MIN = 178_850_000;
export const D110_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D110_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D110_INITIAL_BLUE_ROSTER = 5_000;
export const D110_INITIAL_ENEMY_PER_DAY = 5_000;
export const D110_TOTAL_DIVISION_SOLDIERS = D110_INITIAL_BLUE_ROSTER + D110_INITIAL_ENEMY_PER_DAY;

export const D110_PAIRED_SEEDS: readonly number[] = [
  178_000_001,
  178_000_002,
  178_000_003,
];

export type D110SeedSplit = 'dev' | 'sealed';

export type D110OpponentMode = 'rules_baseline' | 'neural_nemesis';
export type D110FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';

export type D110DayId =
  | 'day1_river_crossing_bridge_repair'
  | 'day2_convoy_resupply_corridor'
  | 'day3_contested_ridge_rescue'
  | 'day4_final_breakout';

export interface D110DaySpec {
  readonly dayNumber: 1 | 2 | 3 | 4;
  readonly id: D110DayId;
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
}

export const D110_CAMPAIGN_DAYS: readonly D110DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_river_crossing_bridge_repair',
    label: 'Day 1: River Crossing & Bridge Repair (Division 10k)',
    terrainPreset: 'river_crossing',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D110_INITIAL_ENEMY_PER_DAY,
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
  },
  {
    dayNumber: 2,
    id: 'day2_convoy_resupply_corridor',
    label: 'Day 2: Convoy Resupply Corridor (Division 10k)',
    terrainPreset: 'open_plains',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D110_INITIAL_ENEMY_PER_DAY,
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
  },
  {
    dayNumber: 3,
    id: 'day3_contested_ridge_rescue',
    label: 'Day 3: Contested Ridge Counterattack & Rescue (Division 10k)',
    terrainPreset: 'rolling_hills',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D110_INITIAL_ENEMY_PER_DAY,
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
  },
  {
    dayNumber: 4,
    id: 'day4_final_breakout',
    label: 'Day 4: Final Breakout (Division 10k)',
    terrainPreset: 'hilltop_fortress',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D110_INITIAL_ENEMY_PER_DAY,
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
  },
];

export type D110ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D110SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D110SupplyLedger = Record<D110ResourceKind, D110SupplyBucket>;

export type D110BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D110BridgeState {
  bridgeId: string;
  status: D110BridgeStatus;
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

export interface D110RosterLedger {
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

export interface D110RefusalEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D110RescueEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia';
  medkitsUsed: number;
}

export interface D110DayResult {
  dayNumber: 1 | 2 | 3 | 4;
  dayId: D110DayId;
  terrainPreset: TerrainPreset;
  ticksRun: number;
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
  bridgeStatusEnd: D110BridgeStatus;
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
  rosterAfterDay: D110RosterLedger;
}

export interface D110CampaignConfig {
  seed: number;
  opponentMode: D110OpponentMode;
  friendlyOpsMode: D110FriendlyOpsMode;
  initialBlueRoster?: number;
  useStructuredCloneHandoff?: boolean;
}

export interface D110CampaignResult {
  seed: number;
  split: D110SeedSplit;
  opponentMode: D110OpponentMode;
  friendlyOpsMode: D110FriendlyOpsMode;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  days: D110DayResult[];
  finalRoster: D110RosterLedger;
  finalBridge: D110BridgeState;
  finalSupply: D110SupplyLedger;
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
  refusalEventsSample: D110RefusalEvent[];
  rescueEventsSample: D110RescueEvent[];
}

export interface D110StatSummary {
  mean: number;
  min: number;
  max: number;
}

export interface D110ModeAggregate {
  friendlyOpsMode: D110FriendlyOpsMode;
  runs: number;
  simulatedCampaignDays: number;
  peakTotalSoldiersOnField: number;
  veteranSurvivalPct: D110StatSummary;
  downedSoldiersRescued: D110StatSummary;
  totalDownedSoldiersRescued: number;
  activeRefusalsTriggered: D110StatSummary;
  totalActiveRefusalsTriggered: number;
  bridgeDeadlockTicks: D110StatSummary;
  totalBridgeDeadlockTicks: number;
  supplyDeliveryRatio: D110StatSummary;
  meanTickMs: D110StatSummary;
  p95TickMs: D110StatSummary;
  maxTickMs: number;
  peakRssMb: D110StatSummary;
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

export interface D110SeedPairComparison {
  seed: number;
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

export interface D110StructuredCloneParityResult {
  seed: number;
  opponentMode: D110OpponentMode;
  friendlyOpsMode: D110FriendlyOpsMode;
  directCampaignDigest: string;
  clonedCampaignDigest: string;
  bitExactMatch: boolean;
  rosterMatch: boolean;
  bridgeMatch: boolean;
  supplyMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
}

export interface D110StressMatrixReport {
  delivery: '110-division-10k-multiseed-stress';
  baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740';
  seedPartition: {
    min: number;
    max: number;
    sealedMin: number;
  };
  scale: {
    initialBlueRoster: number;
    enemyPerDay: number;
    totalDivisionSoldiers: number;
    pairedSeeds: number;
    totalCampaigns: number;
    totalSimulatedCampaignDays: number;
  };
  seeds: number[];
  opponentMode: D110OpponentMode;
  pairedComparisons: D110SeedPairComparison[];
  baselineAggregate: D110ModeAggregate;
  combinedOpsAggregate: D110ModeAggregate;
  deltaAggregate: {
    veteranSurvivalPp: D110StatSummary;
    downedRescued: D110StatSummary;
    totalDownedRescuedDelta: number;
    refusalsTriggered: D110StatSummary;
    totalRefusalsTriggeredDelta: number;
    bridgeDeadlocksEliminated: D110StatSummary;
    totalBridgeDeadlocksEliminated: number;
    meanTickMs: D110StatSummary;
    p95TickMs: D110StatSummary;
  };
  structuredCloneParity: D110StructuredCloneParityResult;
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
  runs: D110CampaignResult[];
}
