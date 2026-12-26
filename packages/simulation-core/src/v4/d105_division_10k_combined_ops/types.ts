import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D105_SEED_MIN = 173_000_000;
export const D105_SEED_MAX = 173_999_999;
export const D105_SEALED_MIN = 173_850_000;
export const D105_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D105_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D105_INITIAL_BLUE_ROSTER = 5_000;
export const D105_INITIAL_ENEMY_PER_DAY = 5_000;
export const D105_TOTAL_DIVISION_SOLDIERS = D105_INITIAL_BLUE_ROSTER + D105_INITIAL_ENEMY_PER_DAY;

export type D105SeedSplit = 'dev' | 'sealed';

export type D105OpponentMode = 'rules_baseline' | 'neural_nemesis';
export type D105FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';

export type D105DayId =
  | 'day1_river_crossing_bridge_repair'
  | 'day2_convoy_resupply_corridor'
  | 'day3_contested_ridge_rescue'
  | 'day4_final_breakout';

export interface D105DaySpec {
  readonly dayNumber: 1 | 2 | 3 | 4;
  readonly id: D105DayId;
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

export const D105_CAMPAIGN_DAYS: readonly D105DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_river_crossing_bridge_repair',
    label: 'Day 1: River Crossing & Bridge Repair (Division 10k)',
    terrainPreset: 'river_crossing',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D105_INITIAL_ENEMY_PER_DAY,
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
    enemyInitialCount: D105_INITIAL_ENEMY_PER_DAY,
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
    enemyInitialCount: D105_INITIAL_ENEMY_PER_DAY,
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
    enemyInitialCount: D105_INITIAL_ENEMY_PER_DAY,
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

export const D105_DEV_SEEDS: readonly number[] = [
  173_000_101,
  173_000_202,
  173_000_303,
];

export const D105_SEALED_SEEDS: readonly number[] = [
  173_850_101,
  173_850_202,
  173_850_303,
];

export type D105ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D105SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D105SupplyLedger = Record<D105ResourceKind, D105SupplyBucket>;

export type D105BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D105BridgeState {
  bridgeId: string;
  status: D105BridgeStatus;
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

export interface D105RosterLedger {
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

export interface D105RefusalEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D105RescueEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia';
  medkitsUsed: number;
}

export interface D105DayResult {
  dayNumber: 1 | 2 | 3 | 4;
  dayId: D105DayId;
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
  bridgeStatusEnd: D105BridgeStatus;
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
  maxTickMs: number;
  dayDigest: string;
  rosterAfterDay: D105RosterLedger;
}

export interface D105CampaignConfig {
  seed: number;
  opponentMode: D105OpponentMode;
  friendlyOpsMode: D105FriendlyOpsMode;
  initialBlueRoster?: number;
  useStructuredCloneHandoff?: boolean;
}

export interface D105CampaignResult {
  seed: number;
  split: D105SeedSplit;
  opponentMode: D105OpponentMode;
  friendlyOpsMode: D105FriendlyOpsMode;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  days: D105DayResult[];
  finalRoster: D105RosterLedger;
  finalBridge: D105BridgeState;
  finalSupply: D105SupplyLedger;
  totalTicks: number;
  totalDecisions: number;
  totalRefusals: number;
  totalDowns: number;
  totalRescues: number;
  totalEvacuations: number;
  totalBleedoutKia: number;
  veteranSurvivalRate: number;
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
  maxTickMs: number;
  peakRssBytes: number;
  peakHeapUsedBytes: number;
  commanderWeightDigest: string;
  refusalGateCheckpointSha256: string;
  campaignDigest: string;
  refusalEventsSample: D105RefusalEvent[];
  rescueEventsSample: D105RescueEvent[];
}

export interface D105MatrixCellSummary {
  split: D105SeedSplit;
  opponentMode: D105OpponentMode;
  friendlyOpsMode: D105FriendlyOpsMode;
  runs: number;
  peakTotalSoldiersOnField: number;
  meanVeteranSurvivalRate: number;
  meanAlive: number;
  meanKilled: number;
  meanWounded: number;
  meanEvacuated: number;
  totalDowns: number;
  totalRescues: number;
  totalRefusals: number;
  totalDecisions: number;
  meanSupplyDeliveryRatio: number;
  maxRosterDrift: number;
  maxSupplyDrift: number;
  totalSimConservationViolations: number;
  totalTrueDeadViolations: number;
  totalNonFiniteViolations: number;
  totalOutOfBoundsViolations: number;
  totalFogLeakViolations: number;
  totalBridgeDeadlockTicks: number;
  bridgeRepairCompletionRate: number;
  meanCampaignElapsedMs: number;
  meanTickMs: number;
  maxTickMs: number;
  peakRssBytes: number;
  cellDigest: string;
}

export interface D105StructuredCloneParityResult {
  seed: number;
  opponentMode: D105OpponentMode;
  friendlyOpsMode: D105FriendlyOpsMode;
  directCampaignDigest: string;
  clonedCampaignDigest: string;
  bitExactMatch: boolean;
  rosterMatch: boolean;
  bridgeMatch: boolean;
  supplyMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
}

export interface D105BenchmarkReport {
  seedPartition: { min: number; max: number; sealedMin: number };
  scale: {
    initialBlueRoster: number;
    enemyPerDay: number;
    totalDivisionSoldiers: number;
  };
  devSeeds: number[];
  sealedSeeds: number[];
  matrixSummary: D105MatrixCellSummary[];
  survivalLift: {
    devVsNeuralNemesisPp: number;
    sealedVsNeuralNemesisPp: number;
  };
  structuredCloneParity: D105StructuredCloneParityResult;
  peakRssBytes: number;
  peakHeapUsedBytes: number;
  totalElapsedMs: number;
  runs: D105CampaignResult[];
}
