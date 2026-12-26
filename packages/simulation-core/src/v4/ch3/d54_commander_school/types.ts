/**
 * Neon #164 Delivery 54 — Commander School: Types & Seed Partition Guards.
 *
 * Pure additive module. Zero process.env flags.
 * Strictly isolated to seed range 122,000,000–122,999,999:
 *   - dev / selection: 122,000,000–122,849,999
 *   - sealed (final 15%): 122,850,000–122,999,999
 */

export const D54_SEED_MIN = 122_000_000;
export const D54_DEV_SEED_MAX = 122_849_999;
export const D54_SEALED_SEED_MIN = 122_850_000;
export const D54_SEED_MAX = 122_999_999;

export type SeedPartition = 'dev' | 'sealed';

export function assertValidD54Seed(seed: number, partition?: SeedPartition): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D54 seed must be an integer, got ${seed}`);
  }
  if (seed < D54_SEED_MIN || seed > D54_SEED_MAX) {
    throw new Error(
      `D54 seed ${seed} outside allowed range [${D54_SEED_MIN}, ${D54_SEED_MAX}]`
    );
  }
  if (partition === 'dev' && seed > D54_DEV_SEED_MAX) {
    throw new Error(
      `D54 seed ${seed} violates dev partition [${D54_SEED_MIN}, ${D54_DEV_SEED_MAX}]`
    );
  }
  if (partition === 'sealed' && seed < D54_SEALED_SEED_MIN) {
    throw new Error(
      `D54 seed ${seed} violates sealed partition [${D54_SEALED_SEED_MIN}, ${D54_SEED_MAX}]`
    );
  }
}

export function generateSeedRange(
  start: number,
  count: number,
  stride: number,
  partition: SeedPartition
): number[] {
  const seeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = start + i * stride;
    assertValidD54Seed(s, partition);
    seeds.push(s);
  }
  return seeds;
}

export type CommanderRole = 'vanguard' | 'flank_guard' | 'reserve' | 'escort';
export const COMMANDER_ROLES: readonly CommanderRole[] = [
  'vanguard',
  'flank_guard',
  'reserve',
  'escort',
] as const;

export type MissionType =
  | 'hold_crossing'
  | 'seize_ridge'
  | 'escort_convoy'
  | 'screen_flank'
  | 'delaying_action';
export const MISSION_TYPES: readonly MissionType[] = [
  'hold_crossing',
  'seize_ridge',
  'escort_convoy',
  'screen_flank',
  'delaying_action',
] as const;

export type GeneralProfile = 'methodical' | 'aggressive' | 'cautious' | 'deceptive';
export const GENERAL_PROFILES: readonly GeneralProfile[] = [
  'methodical',
  'aggressive',
  'cautious',
  'deceptive',
] as const;

export type EnvironmentModifier = 'clear' | 'fog_heavy' | 'bridge_choke' | 'night_rain';
export const ENVIRONMENT_MODIFIERS: readonly EnvironmentModifier[] = [
  'clear',
  'fog_heavy',
  'bridge_choke',
  'night_rain',
] as const;

export const STANDARD_ACTIONS = [
  'execute_as_ordered',
  'hold_defensive',
  'request_relief',
  'refuse_with_cause',
  'local_initiative_flank',
  'withdraw_to_preserve',
] as const;
export type StandardAction = (typeof STANDARD_ACTIONS)[number];

export const RICH_EXTRA_ACTIONS = [
  'partial_commit_and_report',
  'counter_probe_under_fog',
  'cross_sector_loan_request',
  'staggered_echelon_delay',
] as const;
export type RichExtraAction = (typeof RICH_EXTRA_ACTIONS)[number];

export const ALL_ACTIONS = [...STANDARD_ACTIONS, ...RICH_EXTRA_ACTIONS] as const;
export type CommanderAction = (typeof ALL_ACTIONS)[number];

export type ActionSpaceMode = 'standard' | 'richer';

export function getActionsForMode(mode: ActionSpaceMode): readonly CommanderAction[] {
  return mode === 'standard' ? STANDARD_ACTIONS : ALL_ACTIONS;
}

export type OpponentFamily =
  | 'rules'
  | 'profiles'
  | 'previous_checkpoints'
  | 'live_peers';

export const OPPONENT_FAMILIES: readonly OpponentFamily[] = [
  'rules',
  'profiles',
  'previous_checkpoints',
  'live_peers',
] as const;

export type GeneralAction =
  | 'confirm_order'
  | 'grant_relief'
  | 'accept_refusal_reassign'
  | 'tighten_deadline'
  | 'authorize_initiative';
export const GENERAL_ACTIONS: readonly GeneralAction[] = [
  'confirm_order',
  'grant_relief',
  'accept_refusal_reassign',
  'tighten_deadline',
  'authorize_initiative',
] as const;

export interface CommanderSituation {
  id: string;
  seed: number;
  step: number;
  role: CommanderRole;
  missionType: MissionType;
  generalProfile: GeneralProfile;
  envModifier: EnvironmentModifier;
  isUnfamiliarCombination: boolean;
  /** True if the issued order is actually infeasible / suicidal and deserves credible refusal. */
  orderInfeasible: boolean;
  /** True if the formation is currently over-extended and needs relief. */
  reliefNeeded: boolean;
  /** True if a valid bounded local initiative window exists. */
  initiativeWindowOpen: boolean;
  /** Normalized tactical state features in [0, 1]. */
  threatFront: number;
  threatFlank: number;
  friendlyStrength: number;
  ammoRatio: number;
  staminaRatio: number;
  moraleRatio: number;
  fogOpacity: number;
  routeBlocked: number;
  timeRemainingRatio: number;
  reliefAvailable: number;
  preventableLossRisk: number;
  deadlinePressure: number;
  officerAlive: boolean;
  supplyLineExposed: number;
}

export interface TargetMetrics {
  /** Mission completion / objective score in [0, 1]. */
  missions: number;
  /** Credible refusal quality in [0, 1] (penalizes both silent failure on infeasible orders and false refusals). */
  credibleRefusals: number;
  /** Relief coordination quality in [0, 1]. */
  relief: number;
  /** Preventable loss avoidance in [0, 1] (1.0 = zero preventable losses). */
  preventableLosses: number;
  /** Bounded tactical initiative quality in [0, 1]. */
  initiative: number;
  /** Weighted composite score in [0, 1]. */
  compositeScore: number;
}

export interface ContinuationOutcome {
  action: CommanderAction;
  generalAction: GeneralAction;
  metrics: TargetMetrics;
  reward: number;
  casualtiesAvoided: number;
  casualtiesTotal: number;
  refusalIssued: boolean;
  refusalWasCredible: boolean;
  refusalMissed: boolean;
  reliefRequested: boolean;
  reliefWasTimely: boolean;
  initiativeUsed: boolean;
  initiativeProductive: boolean;
  missionSucceeded: boolean;
  rationale: string;
}

export interface DemonstrationSample {
  situation: CommanderSituation;
  expertAction: CommanderAction;
  rationale: string;
}

export interface ContinuationSample {
  situation: CommanderSituation;
  baselineAction: CommanderAction;
  bestAction: CommanderAction;
  outcomes: ContinuationOutcome[];
  advantage: number;
}

export interface LinearPolicyCheckpoint {
  label: string;
  inputDim: number;
  actionCount: number;
  actionSpace: ActionSpaceMode;
  weights: number[][];
  biases: number[];
  sha256: string;
}

export interface CommanderCheckpoint {
  architecture: 'role_specific' | 'shared';
  actionSpace: ActionSpaceMode;
  label: string;
  heads: Record<string, LinearPolicyCheckpoint>;
  sha256: string;
}

export interface GeneralCheckpoint {
  mode: 'rules' | 'learned';
  label: string;
  profile: GeneralProfile;
  policy: LinearPolicyCheckpoint | null;
  sha256: string;
}

export interface EvaluationAggregate {
  label: string;
  partition: SeedPartition;
  seedCount: number;
  episodes: number;
  subset: 'all' | 'familiar' | 'unfamiliar';
  architecture: 'rules' | 'role_specific' | 'shared';
  actionSpace: ActionSpaceMode;
  opponentFamily: OpponentFamily | 'mixed';
  metrics: TargetMetrics;
  refusalPrecision: number;
  refusalRecall: number;
  missionSuccessRate: number;
  meanCasualtiesAvoided: number;
  meanCasualtiesTotal: number;
  commanderSha256: string;
  generalSha256: string;
}

export interface TrainingStageSummary {
  stage: 'demonstrations' | 'alternative_continuations' | 'self_play' | 'general_training';
  samplesProcessed: number;
  updatesApplied: number;
  lossBefore: number;
  lossAfter: number;
  opponentFamilies?: OpponentFamily[];
  checkpointSha256: string;
}

export interface FreezeProtocolReport {
  protocol: 'freeze_general_test_commanders' | 'freeze_commanders_test_general';
  frozenEntity: 'general' | 'commanders';
  frozenSha256Before: string;
  frozenSha256After: string;
  freezeVerified: boolean;
  rows: EvaluationAggregate[];
}

export interface CommanderSchoolReport {
  version: 'd54-commander-school-v1';
  seedRanges: {
    dev: { min: number; max: number; used: number[] };
    sealed: { min: number; max: number; used: number[] };
  };
  trainingStages: TrainingStageSummary[];
  /** Req 2: Progression across training stages + self-play opponent families. */
  stageProgression: EvaluationAggregate[];
  selfPlayByOpponent: EvaluationAggregate[];
  /** Req 3: Role-specific vs shared commander on familiar vs unfamiliar combinations. */
  roleVsShared: EvaluationAggregate[];
  /** Req 4: Rules (standard) vs Learned (same standard choices) vs Rules (richer choices, no learning) [+ Learned richer ref]. */
  rulesVsLearnedVsRicher: EvaluationAggregate[];
  /** Req 5: Both freeze protocols. */
  freezeGeneralReport: FreezeProtocolReport;
  freezeCommandersReport: FreezeProtocolReport;
  /** Final sealed evaluation headline rows. */
  sealedHeadline: EvaluationAggregate[];
  /** Checksums proving exact determinism & immutability. */
  integrity: {
    zeroProcessEnvFlags: true;
    allSeedsInAllowedRange: boolean;
    devAndSealedDisjoint: boolean;
    freezeGeneralVerified: boolean;
    freezeCommandersVerified: boolean;
  };
}
