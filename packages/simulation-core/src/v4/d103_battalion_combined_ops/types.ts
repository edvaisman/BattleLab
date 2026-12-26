import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D103_SEED_MIN = 171_000_000;
export const D103_SEED_MAX = 171_999_999;
export const D103_SEALED_MIN = 171_850_000;
export const D103_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D103_ASTRA_FORBIDDEN_MAX = 69_999_999;

export const D103_INITIAL_BLUE_ROSTER = 1_500;
export const D103_INITIAL_ENEMY_PER_DAY = 1_500;
export const D103_TOTAL_BATTALION_SOLDIERS = D103_INITIAL_BLUE_ROSTER + D103_INITIAL_ENEMY_PER_DAY;

export type D103SeedSplit = 'dev' | 'sealed';

export type D103OpponentMode = 'rules_baseline' | 'neural_nemesis';
export type D103FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';

export type D103DayId =
  | 'day1_river_crossing_bridge_repair'
  | 'day2_convoy_resupply_corridor'
  | 'day3_contested_ridge_rescue'
  | 'day4_final_breakout';

export interface D103DaySpec {
  readonly dayNumber: 1 | 2 | 3 | 4;
  readonly id: D103DayId;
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

export const D103_CAMPAIGN_DAYS: readonly D103DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_river_crossing_bridge_repair',
    label: 'Day 1: River Crossing & Bridge Repair (Battalion)',
    terrainPreset: 'river_crossing',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D103_INITIAL_ENEMY_PER_DAY,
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
    label: 'Day 2: Convoy Resupply Corridor (Battalion)',
    terrainPreset: 'open_plains',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D103_INITIAL_ENEMY_PER_DAY,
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
    label: 'Day 3: Contested Ridge Counterattack & Rescue (Battalion)',
    terrainPreset: 'rolling_hills',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D103_INITIAL_ENEMY_PER_DAY,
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
    label: 'Day 4: Final Breakout (Battalion)',
    terrainPreset: 'hilltop_fortress',
    ticks: 60,
    decisionIntervalTicks: 15,
    enemyInitialCount: D103_INITIAL_ENEMY_PER_DAY,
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

export const D103_DEV_SEEDS: readonly number[] = [
  171_000_101,
  171_000_202,
  171_000_303,
];

export const D103_SEALED_SEEDS: readonly number[] = [
  171_850_101,
  171_850_202,
  171_850_303,
];

export type D103ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D103SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D103SupplyLedger = Record<D103ResourceKind, D103SupplyBucket>;

export type D103BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D103BridgeState {
  bridgeId: string;
  status: D103BridgeStatus;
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

export interface D103RosterLedger {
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

export interface D103RefusalEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D103RescueEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia';
  medkitsUsed: number;
}

export interface D103DayResult {
  dayNumber: 1 | 2 | 3 | 4;
  dayId: D103DayId;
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
  bridgeStatusEnd: D103BridgeStatus;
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
  rosterAfterDay: D103RosterLedger;
}

export interface D103CampaignConfig {
  seed: number;
  opponentMode: D103OpponentMode;
  friendlyOpsMode: D103FriendlyOpsMode;
  initialBlueRoster?: number;
  useStructuredCloneHandoff?: boolean;
}

export interface D103CampaignResult {
  seed: number;
  split: D103SeedSplit;
  opponentMode: D103OpponentMode;
  friendlyOpsMode: D103FriendlyOpsMode;
  initialBlueRoster: number;
  peakTotalSoldiersOnField: number;
  days: D103DayResult[];
  finalRoster: D103RosterLedger;
  finalBridge: D103BridgeState;
  finalSupply: D103SupplyLedger;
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
  refusalEventsSample: D103RefusalEvent[];
  rescueEventsSample: D103RescueEvent[];
}

export interface D103MatrixCellSummary {
  split: D103SeedSplit;
  opponentMode: D103OpponentMode;
  friendlyOpsMode: D103FriendlyOpsMode;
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

export interface D103StructuredCloneParityResult {
  seed: number;
  opponentMode: D103OpponentMode;
  friendlyOpsMode: D103FriendlyOpsMode;
  directCampaignDigest: string;
  clonedCampaignDigest: string;
  bitExactMatch: boolean;
  rosterMatch: boolean;
  bridgeMatch: boolean;
  supplyMatch: boolean;
  refusalsMatch: boolean;
  rescuesMatch: boolean;
}

export interface D103BenchmarkReport {
  seedPartition: { min: number; max: number; sealedMin: number };
  scale: {
    initialBlueRoster: number;
    enemyPerDay: number;
    totalBattalionSoldiers: number;
  };
  devSeeds: number[];
  sealedSeeds: number[];
  matrixSummary: D103MatrixCellSummary[];
  survivalLift: {
    devVsNeuralNemesisPp: number;
    sealedVsNeuralNemesisPp: number;
  };
  structuredCloneParity: D103StructuredCloneParityResult;
  peakRssBytes: number;
  peakHeapUsedBytes: number;
  totalElapsedMs: number;
  runs: D103CampaignResult[];
}
