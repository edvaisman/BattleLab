/**
 * BattleLab Delivery 89 — Ashford Valley 8-Day Campaign vs Trained Neural Nemesis + MLP v4 Refusal Gate.
 * Strictly additive on base commit 4597e50fd4ec96760b9542f9d4e8843af0b31740.
 * Zero environment flags. Zero V2/V3 default modifications.
 */

export const D89_SEED_MIN = 157_000_000;
export const D89_SEED_MAX = 157_999_999;
export const D89_DEV_SEED_MAX = 157_849_999;
export const D89_SEALED_SEED_MIN = 157_850_000;

export const ASTRA_FORBIDDEN_SEED_MIN = 67_000_000;
export const ASTRA_FORBIDDEN_SEED_MAX = 69_999_999;

export type D89SeedSplit = 'dev' | 'sealed';

export function assertD89Seed(seed: number, expectedSplit?: D89SeedSplit): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D89 seed must be an integer, got ${seed}`);
  }
  if (seed >= ASTRA_FORBIDDEN_SEED_MIN && seed <= ASTRA_FORBIDDEN_SEED_MAX) {
    throw new Error(`Forbidden Astra seed detected (${seed} in 67M-69.99M)`);
  }
  if (seed < D89_SEED_MIN || seed > D89_SEED_MAX) {
    throw new Error(`D89 seed ${seed} outside allowed range [${D89_SEED_MIN}, ${D89_SEED_MAX}]`);
  }
  if (expectedSplit === 'dev' && seed > D89_DEV_SEED_MAX) {
    throw new Error(`Expected dev seed <= ${D89_DEV_SEED_MAX}, got sealed seed ${seed}`);
  }
  if (expectedSplit === 'sealed' && seed < D89_SEALED_SEED_MIN) {
    throw new Error(`Expected sealed seed >= ${D89_SEALED_SEED_MIN}, got dev seed ${seed}`);
  }
}

export const D89_DEV_SEEDS: readonly number[] = [
  157_001_003,
  157_041_017,
  157_123_029,
  157_249_041,
  157_379_059,
  157_499_073,
  157_619_087,
  157_741_099,
];

export const D89_SEALED_SEEDS: readonly number[] = [
  157_851_019,
  157_873_031,
  157_897_047,
  157_919_061,
  157_943_079,
  157_967_093,
  157_981_107,
  157_993_121,
];

export type OpponentMode = 'scripted_opponent' | 'neural_nemesis';
export type GateMode = 'rules_gate' | 'mlp_v4_gate';

export type D89StandardAction =
  | 'execute'
  | 'hold_position'
  | 'redeploy_flank'
  | 'fall_back_reform'
  | 'request_relief'
  | 'refuse_with_reason';

export const D89_STANDARD_ACTIONS: readonly D89StandardAction[] = [
  'execute',
  'hold_position',
  'redeploy_flank',
  'fall_back_reform',
  'request_relief',
  'refuse_with_reason',
];

export type D89TheaterId = 'v3_contested_ridge' | 'v3_mixed_crossing' | 'v4_supply_lines';

export type D89NemesisAction =
  | 'hold_center'
  | 'push_center'
  | 'flank_left'
  | 'flank_right'
  | 'feint_and_probe'
  | 'screen_and_reserve'
  | 'interdict_supply'
  | 'coordinated_push';

export const D89_NEMESIS_ACTIONS: readonly D89NemesisAction[] = [
  'hold_center',
  'push_center',
  'flank_left',
  'flank_right',
  'feint_and_probe',
  'screen_and_reserve',
  'interdict_supply',
  'coordinated_push',
];

export type D89Sector = 'left' | 'center' | 'right';

export interface D89NeuralMlpWeights {
  readonly inputDim: number;
  readonly hiddenDim: number;
  readonly outputDim: number;
  readonly w1: readonly number[];
  readonly b1: readonly number[];
  readonly w2: readonly number[];
  readonly b2: readonly number[];
  readonly wc: readonly number[];
  readonly bc: number;
  readonly temperature: number;
}

export interface D89CalibrationStats {
  readonly trainSeed: number;
  readonly valSeed: number;
  readonly epochs: number;
  readonly trainSamples: number;
  readonly valSamples: number;
  readonly ridgeShare: number;
  readonly crossingShare: number;
  readonly supplyShare: number;
  readonly refuseShare: number;
  readonly rawArgmaxValF1: number;
  readonly calibratedThreshold: number;
  readonly calibratedValF1: number;
  readonly calibratedValPrecision: number;
  readonly calibratedValRecall: number;
  readonly valRidgeF1: number;
  readonly valCrossingF1: number;
  readonly valSupplyF1: number;
  readonly macroTheaterValF1: number;
}

export type AshfordSectorId =
  | 'home_depot'
  | 'west_woods'
  | 'old_mill'
  | 'west_ford'
  | 'central_bridge'
  | 'market_town'
  | 'north_ridge'
  | 'west_causeway'
  | 'east_depot'
  | 'rail_cut'
  | 'citadel_gate'
  | 'citadel_crest';

export type AshfordEngagementId =
  | 'eng-1-dusk-recon'
  | 'eng-2-stone-bridge'
  | 'eng-2-west-ford'
  | 'eng-3-market-square'
  | 'eng-3-fallback-woods'
  | 'eng-3-rally-mill'
  | 'eng-4-north-ridge'
  | 'eng-5-east-depot'
  | 'eng-5-west-flank'
  | 'eng-6-rail-cut'
  | 'eng-7-citadel-approach'
  | 'eng-8-decisive-finale';

export type SectorControl = 'friendly' | 'enemy' | 'contested';
export type BridgeStatus = 'intact' | 'damaged' | 'destroyed';

export interface AshfordSectorSpec {
  readonly id: AshfordSectorId;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly supplyValue: number;
  readonly defenseBonus: number;
  readonly initialControl: SectorControl;
  readonly adjacent: readonly AshfordSectorId[];
}

export interface AshfordEngagementSpec {
  readonly id: AshfordEngagementId;
  readonly day: number;
  readonly label: string;
  readonly sectorId: AshfordSectorId;
  readonly theaterId: D89TheaterId;
  readonly variant: 'fair' | 'assault' | 'evacuation';
  readonly restRecovery: number;
  readonly baseResupplyRatio: number;
  readonly fatigueDelta: number;
  readonly crossingRisk: number;
  readonly isRecoveryPath?: 'rearguard_woods' | 'rally_mill';
  readonly isFinale?: boolean;
  readonly nextOnWin: readonly AshfordEngagementId[];
  readonly nextOnDefeat: readonly AshfordEngagementId[];
}

export interface D89SupplyRouteSpec {
  readonly id: string;
  readonly from: AshfordSectorId;
  readonly to: AshfordSectorId;
  readonly via: readonly AshfordSectorId[];
  readonly capacity: number;
  readonly requiresBridge: boolean;
}

/**
 * Per-squad persistent soldier conservation state.
 * Invariant enforced at every phase and day boundary:
 *   alive + killed + wounded + evacuated === initialSize
 */
export interface VeteranSquadState {
  readonly id: string;
  readonly label: string;
  readonly initialSize: number;
  alive: number;
  killed: number;
  wounded: number;
  evacuated: number;
  morale: number;
  cohesion: number;
  stamina: number;
  fatigue: number;
  veterancy: number; // starts at 0.20, grows with survival & combat
  isRouting: boolean;
}

/**
 * Strictly lawful fog-isolated observation handed to the opposing commander.
 * Contains NO exact friendly HP/morale/positions and NO future-day RNG/outcomes.
 */
export interface D89LawfulSightingReport {
  readonly sector: D89Sector;
  readonly estimatedStrength: number;
  readonly decayedConfidence: number;
  readonly ageTicks: number;
}

export interface D89LawfulNemesisObservation {
  readonly day: number;
  readonly phase: number;
  readonly theater: 'contested_ridge' | 'river_crossing' | 'supply_lines';
  readonly theaterPhase: 'opening' | 'mid' | 'endgame';
  readonly own: {
    readonly totalAlive: number;
    readonly alive: { readonly left: number; readonly center: number; readonly right: number };
    readonly supply: number;
    readonly morale: number;
    readonly objectiveControl: number;
    readonly routing: number;
    readonly reserveReady: number;
  };
  readonly objectiveDelta: number;
  readonly reports: readonly D89LawfulSightingReport[];
}

export interface D89NemesisMemory {
  lastAction: D89NemesisAction | null;
  recentThreatBySector: { left: number; center: number; right: number };
  reportHistory: Array<{
    tick: number;
    left: number;
    center: number;
    right: number;
    objectiveDelta: number;
  }>;
  crossDayPressure: { left: number; center: number; right: number };
  crossDayWinStreak: number;
  crossDayLossStreak: number;
  turnsSeen: number;
  daysSeen: number;
}

export interface ConservationSnapshot {
  readonly day: number;
  readonly initialRoster: number;
  readonly alive: number;
  readonly killed: number;
  readonly wounded: number;
  readonly evacuated: number;
  readonly drift: number;
}

export interface GatePhaseAudit {
  readonly day: number;
  readonly phase: number;
  readonly squadId: string;
  readonly oracleShouldRefuse: boolean;
  readonly oracleReason: string;
  readonly gateRefused: boolean;
  readonly gateAction: D89StandardAction;
  readonly refuseProb?: number;
  readonly casualtiesTaken: number;
  readonly suicidalLossPrevented: number;
}

export interface DaySummary {
  readonly day: number;
  readonly engagementId: AshfordEngagementId;
  readonly sectorId: AshfordSectorId;
  readonly theaterId: D89TheaterId;
  readonly outcome: 'win' | 'loss';
  readonly friendlyScore: number;
  readonly enemyScore: number;
  readonly supplyThroughput: number;
  readonly bridgeStatus: BridgeStatus;
  readonly enemyActionCounts: Readonly<Record<D89NemesisAction, number>>;
  readonly meanEnemyCommitment: number;
  readonly refusalsTriggered: number;
  readonly oracleSuicidalOrders: number;
  readonly suicidalLossesPrevented: number;
  readonly friendlyLossesToday: number;
  readonly enemyLossesToday: number;
  readonly conservation: ConservationSnapshot;
  readonly fogLeaksToday: number;
}

export interface CampaignRunResult {
  readonly seed: number;
  readonly split: D89SeedSplit;
  readonly opponentMode: OpponentMode;
  readonly gateMode: GateMode;
  readonly outcome: 'victory' | 'defeat';
  readonly defeatReason?: 'army_destroyed' | 'finale_defeated' | 'supply_collapse' | 'consec_defeats_home_lost';
  readonly daysPlayed: number;
  readonly daysWon: number;
  readonly initialRoster: number;
  readonly finalAlive: number;
  readonly finalKilled: number;
  readonly finalWounded: number;
  readonly finalEvacuated: number;
  readonly maxConservationDrift: number;
  readonly veteranSurvivalRate: number;
  readonly meanVeteranVeterancy: number;
  readonly fogLeakCount: number;
  readonly tp: number;
  readonly fp: number;
  readonly tn: number;
  readonly fn: number;
  readonly refusalPrecision: number;
  readonly refusalRecall: number;
  readonly refusalF1: number;
  readonly suicidalLossesPrevented: number;
  readonly enemyRemainingStrength: number;
  readonly days: readonly DaySummary[];
  readonly digest: string;
  readonly nemesisWeightDigest: string;
  readonly gateCheckpointSha256: string;
}

export interface MatrixCellSummary {
  readonly split: D89SeedSplit;
  readonly opponentMode: OpponentMode;
  readonly gateMode: GateMode;
  readonly campaigns: number;
  readonly victories: number;
  readonly victoryRate: number;
  readonly meanDaysWon: number;
  readonly meanFinalAlive: number;
  readonly meanFinalKilled: number;
  readonly meanFinalWounded: number;
  readonly meanFinalEvacuated: number;
  readonly veteranSurvivalRate: number;
  readonly maxConservationDrift: number;
  readonly totalFogLeaks: number;
  readonly tp: number;
  readonly fp: number;
  readonly tn: number;
  readonly fn: number;
  readonly refusalPrecision: number;
  readonly refusalRecall: number;
  readonly refusalF1: number;
  readonly totalSuicidalLossesPrevented: number;
  readonly meanSuicidalLossesPrevented: number;
  readonly splitDigest: string;
}

export interface D89BenchmarkReport {
  readonly delivery: 'D89';
  readonly baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740';
  readonly seedRange: string;
  readonly devSeeds: readonly number[];
  readonly sealedSeeds: readonly number[];
  readonly nemesisModel: 'attention_memory_trained';
  readonly nemesisParams: number;
  readonly nemesisWeightDigest: string;
  readonly gateModel: 'MlpRefusalGateV4';
  readonly gateParams: number;
  readonly gateThreshold: number;
  readonly gateCheckpointSha256: string;
  readonly gateCalibration: D89CalibrationStats;
  readonly envFlagsUsed: 0;
  readonly v2v3DefaultsModified: false;
  readonly totalCampaigns: number;
  readonly totalDaysSimulated: number;
  readonly maxConservationDrift: number;
  readonly totalFogLeaks: number;
  readonly determinismVerified: boolean;
  readonly devDeterminismDigest: string;
  readonly sealedDeterminismDigest: string;
  readonly matrix: readonly MatrixCellSummary[];
  readonly runs: readonly CampaignRunResult[];
}
