import type { TerrainPreset } from '@battlelab/scenario-schema';

export const D99_SEED_MIN = 167_000_000;
export const D99_SEED_MAX = 167_999_999;
export const D99_SEALED_MIN = 167_850_000;
export const D99_ASTRA_FORBIDDEN_MIN = 67_000_000;
export const D99_ASTRA_FORBIDDEN_MAX = 69_999_999;

export type D99SeedSplit = 'dev' | 'sealed';

export type D99OpponentMode = 'rules_baseline' | 'neural_nemesis';
export type D99FriendlyOpsMode = 'rules_gate_no_rescue' | 'mlp_v4_plus_rescue_logistics';

export type D99DayId =
  | 'day1_river_crossing_bridge_repair'
  | 'day2_convoy_resupply_corridor'
  | 'day3_contested_ridge_rescue'
  | 'day4_final_breakout';

export interface D99DaySpec {
  readonly dayNumber: 1 | 2 | 3 | 4;
  readonly id: D99DayId;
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

export const D99_CAMPAIGN_DAYS: readonly D99DaySpec[] = [
  {
    dayNumber: 1,
    id: 'day1_river_crossing_bridge_repair',
    label: 'Day 1: River Crossing & Bridge Repair',
    terrainPreset: 'river_crossing',
    ticks: 90,
    decisionIntervalTicks: 15,
    enemyInitialCount: 240,
    hillHeight: 0.22,
    forestDensity: 0.14,
    riverWidth: 0.52,
    fortificationStrength: 0.2,
    xOffsetMeters: 52,
    baseStaminaMin: 0.24,
    baseStaminaMax: 0.42,
    baseCohesion: 0.46,
    baseMorale: -8,
    crossingPressureBonus: 0.26,
    refusalPullbackMeters: 16,
    dailyDemolitionTick: 18,
    dailyAmbushTick: 15,
  },
  {
    dayNumber: 2,
    id: 'day2_convoy_resupply_corridor',
    label: 'Day 2: Convoy Resupply Corridor',
    terrainPreset: 'open_plains',
    ticks: 90,
    decisionIntervalTicks: 15,
    enemyInitialCount: 220,
    hillHeight: 0.18,
    forestDensity: 0.1,
    riverWidth: 0,
    fortificationStrength: 0,
    xOffsetMeters: 54,
    baseStaminaMin: 0.28,
    baseStaminaMax: 0.46,
    baseCohesion: 0.5,
    baseMorale: -5,
    crossingPressureBonus: 0.18,
    refusalPullbackMeters: 14,
    dailyDemolitionTick: null,
    dailyAmbushTick: 20,
  },
  {
    dayNumber: 3,
    id: 'day3_contested_ridge_rescue',
    label: 'Day 3: Contested Ridge Counterattack & Rescue',
    terrainPreset: 'rolling_hills',
    ticks: 90,
    decisionIntervalTicks: 15,
    enemyInitialCount: 250,
    hillHeight: 0.42,
    forestDensity: 0.16,
    riverWidth: 0,
    fortificationStrength: 0.25,
    xOffsetMeters: 50,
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
    label: 'Day 4: Final Breakout',
    terrainPreset: 'hilltop_fortress',
    ticks: 90,
    decisionIntervalTicks: 15,
    enemyInitialCount: 260,
    hillHeight: 0.48,
    forestDensity: 0.12,
    riverWidth: 0,
    fortificationStrength: 0.55,
    xOffsetMeters: 52,
    baseStaminaMin: 0.25,
    baseStaminaMax: 0.44,
    baseCohesion: 0.45,
    baseMorale: -7,
    crossingPressureBonus: 0.22,
    refusalPullbackMeters: 16,
    dailyDemolitionTick: null,
    dailyAmbushTick: 16,
  },
];

export const D99_INITIAL_BLUE_ROSTER = 240;

export const D99_DEV_SEEDS: readonly number[] = [
  167_000_101,
  167_000_202,
  167_000_303,
  167_000_404,
  167_000_505,
  167_000_606,
];

export const D99_SEALED_SEEDS: readonly number[] = [
  167_850_101,
  167_850_202,
  167_850_303,
  167_850_404,
  167_850_505,
  167_850_606,
];

export type D99ResourceKind = 'ammo' | 'rations' | 'fuel' | 'medkits';

export interface D99SupplyBucket {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
}

export type D99SupplyLedger = Record<D99ResourceKind, D99SupplyBucket>;

export type D99BridgeStatus = 'intact' | 'demolished' | 'repairing' | 'repaired';

export interface D99BridgeState {
  bridgeId: string;
  status: D99BridgeStatus;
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

export interface D99RosterLedger {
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

export interface D99RefusalEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  armyId: 0 | 1;
  neuralAction: string;
  gateAction: string;
  refuseProb: number;
  appliedStance: string;
  pullbackAppliedMeters: number;
}

export interface D99RescueEvent {
  dayNumber: 1 | 2 | 3 | 4;
  tick: number;
  agentIndex: number;
  outcome: 'stabilized' | 'evacuated' | 'bleedout_kia';
  medkitsUsed: number;
}

export interface D99DayResult {
  dayNumber: 1 | 2 | 3 | 4;
  dayId: D99DayId;
  terrainPreset: TerrainPreset;
  ticksRun: number;
  blueStartAlive: number;
  blueEndAlive: number;
  blueSimDeaths: number;
  enemyStartAlive: number;
  enemyEndAlive: number;
  enemySimDeaths: number;
  downsThisDay: number;
  rescuesThisDay: number;
  evacuationsThisDay: number;
  bleedoutKiaThisDay: number;
  refusalsThisDay: number;
  decisionsThisDay: number;
  bridgeStatusEnd: D99BridgeStatus;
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
  dayDigest: string;
  rosterAfterDay: D99RosterLedger;
}

export interface D99CampaignConfig {
  seed: number;
  opponentMode: D99OpponentMode;
  friendlyOpsMode: D99FriendlyOpsMode;
  initialBlueRoster?: number;
}

export interface D99CampaignResult {
  seed: number;
  split: D99SeedSplit;
  opponentMode: D99OpponentMode;
  friendlyOpsMode: D99FriendlyOpsMode;
  days: D99DayResult[];
  finalRoster: D99RosterLedger;
  finalBridge: D99BridgeState;
  finalSupply: D99SupplyLedger;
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
  commanderWeightDigest: string;
  refusalGateCheckpointSha256: string;
  campaignDigest: string;
  refusalEventsSample: D99RefusalEvent[];
  rescueEventsSample: D99RescueEvent[];
}

export interface D99MatrixCellSummary {
  split: D99SeedSplit;
  opponentMode: D99OpponentMode;
  friendlyOpsMode: D99FriendlyOpsMode;
  runs: number;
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
  cellDigest: string;
}

export interface D99BenchmarkReport {
  seedPartition: { min: number; max: number; sealedMin: number };
  devSeeds: number[];
  sealedSeeds: number[];
  matrixSummary: D99MatrixCellSummary[];
  survivalLift: {
    devVsRulesBaselinePp: number;
    devVsNeuralNemesisPp: number;
    sealedVsRulesBaselinePp: number;
    sealedVsNeuralNemesisPp: number;
  };
  runs: D99CampaignResult[];
}
