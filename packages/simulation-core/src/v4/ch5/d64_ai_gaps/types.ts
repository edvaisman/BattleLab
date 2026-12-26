import type { ArmyId, Directive, GeneralMode } from '@battlelab/scenario-schema';

/** Delivery 64 seed partition: 132,000,000–132,999,999 ONLY (never Astra's 67M–69.99M). */
export const D64_SEED_MIN = 132_000_000;
export const D64_DEV_MAX = 132_849_999;
export const D64_SEALED_MIN = 132_850_000;
export const D64_SEED_MAX = 132_999_999;

export type D64SeedSplit = 'dev' | 'sealed';

export function classifyD64Seed(seed: number): D64SeedSplit {
  if (!Number.isInteger(seed) || seed < D64_SEED_MIN || seed > D64_SEED_MAX) {
    throw new RangeError(
      `D64 seed ${seed} is outside allowed range [${D64_SEED_MIN}, ${D64_SEED_MAX}]`,
    );
  }
  return seed <= D64_DEV_MAX ? 'dev' : 'sealed';
}

export function assertD64Seed(seed: number, expectedSplit?: D64SeedSplit): void {
  const actual = classifyD64Seed(seed);
  if (expectedSplit && actual !== expectedSplit) {
    throw new RangeError(
      `D64 seed ${seed} belongs to '${actual}' split, expected '${expectedSplit}'`,
    );
  }
}

// ---------------------------------------------------------------------------
// Part 1: D54 Gap — Disjunctive Refusal Capacity (MLP vs Linear vs Rules)
// ---------------------------------------------------------------------------

export const D64_STANDARD_ACTIONS = [
  'hold_ground',
  'press_attack',
  'safe_retreat',
  'request_relief',
  'refuse_with_reason',
  'hold_reserve',
] as const;

export type D64StandardAction = (typeof D64_STANDARD_ACTIONS)[number];

export type D64Role = 'vanguard' | 'flank_guard' | 'reserve' | 'escort';
export type D64MissionType =
  | 'hold_crossing'
  | 'seize_ridge'
  | 'screen_flank'
  | 'escort_convoy'
  | 'delaying_action';

export interface D64TacticalSituation {
  seed: number;
  split: D64SeedSplit;
  index: number;
  role: D64Role;
  missionType: D64MissionType;
  /** 12 normalized tactical features in [0, 1] or [-1, 1]. */
  features: number[];
  /** Human-readable flags for disjunctive feasibility audit. */
  infeasible: boolean;
  disjunctiveBranch: 'none' | 'ammo_and_artillery' | 'morale_and_outnumbered' | 'supply_and_terrain';
  needsRelief: boolean;
  enemyThreat: number;
  ownStrength: number;
  fatigue: number;
  ammo: number;
  morale: number;
  outnumbered: boolean;
  artilleryExposed: boolean;
  supplyCut: boolean;
  terrainSteep: boolean;
  /** Expert teacher target action on the 6 standard choices. */
  teacherAction: D64StandardAction;
  /** Per-action outcome rewards in [0, 1]. */
  actionUtilities: Record<D64StandardAction, {
    mission: number;
    credibleRefusal: number; // 1 if true positive refusal, 0 otherwise
    falseRefusal: number;    // 1 if false positive refusal
    missedRefusal: number;   // 1 if infeasible order not refused
    relief: number;
    preventableLossSaved: number; // 1 = no preventable loss, 0 = severe preventable loss
    initiative: number;
  }>;
}

export type D64ActorKind =
  | 'rules_standard_6'
  | 'linear_softmax_6'
  | 'mlp_tanh_6'
  | 'mlp_relu_6';

export interface D64TrainingSummary {
  actor: D64ActorKind;
  architecture: string;
  parameterCount: number;
  epochs: number;
  samplesProcessed: number;
  lossBefore: number;
  lossAfter: number;
  checkpointSha256: string;
}

export interface D64ActorEvalRow {
  actor: D64ActorKind;
  split: D64SeedSplit;
  situations: number;
  missions: number;
  credibleRefusals: number;
  credibleRefusalPrecision: number;
  credibleRefusalRecall: number;
  falseRefusalRate: number;
  missedRefusalRate: number;
  relief: number;
  preventableLosses: number; // fraction of preventable losses avoided (higher = better)
  initiative: number;
  compositeScore: number;
  disjunctiveBreakdown: {
    ammo_and_artillery: number;
    morale_and_outnumbered: number;
    supply_and_terrain: number;
  };
}

export interface D64MlpRefusalReport {
  devSeeds: number[];
  sealedSeeds: number[];
  situationsPerSeed: number;
  training: D64TrainingSummary[];
  devResults: D64ActorEvalRow[];
  sealedResults: D64ActorEvalRow[];
  deltasOnSealed: {
    mlpTanhVsRules: { credibleRefusals: number; preventableLosses: number; compositeScore: number };
    mlpReluVsRules: { credibleRefusals: number; preventableLosses: number; compositeScore: number };
    mlpTanhVsLinear: { credibleRefusals: number; preventableLosses: number; compositeScore: number };
    mlpReluVsLinear: { credibleRefusals: number; preventableLosses: number; compositeScore: number };
  };
}

// ---------------------------------------------------------------------------
// Part 2: D55 Gap — Adaptive Entropy-Gated tailWeight
// ---------------------------------------------------------------------------

export type D64MemoryModelKind = 'recurrent_gru_lite' | 'attention_window';
export type D64TailMode = 'fixed' | 'adaptive_entropy_gated';
export type D64ThreatAxis = 'left' | 'center' | 'right' | 'rear';
export type D64OpponentArchetype =
  | 'steady_flank_build'
  | 'feint_right_to_left'
  | 'delay_and_push_center'
  | 'double_envelopment'
  | 'supply_raid_left'
  | 'pincer_stall_rear'; // unseen sealed-only

export type D64PlanAction =
  | 'commit_left'
  | 'commit_center'
  | 'commit_right'
  | 'commit_rear'
  | 'counter_feint_right_to_left'
  | 'probe_and_hedge';

export interface D64ForesightConfig {
  memoryModel: D64MemoryModelKind;
  tailMode: D64TailMode;
  continuationsK: 1 | 4 | 16;
  budgetMsPerReview: number;
}

export interface D64ForesightAggregateRow {
  split: D64SeedSplit;
  scope: 'all' | 'steady_flank_build' | 'pincer_stall_rear';
  memoryModel: D64MemoryModelKind;
  tailMode: D64TailMode;
  continuationsK: 1 | 4 | 16;
  episodes: number;
  meanTotalScore: number;
  meanObjectiveControlRate: number;
  meanThreatInterceptRate: number;
  totalMistakes: number;
  meanMistakesPerEpisode: number;
  meanCoordinationChurnRate: number;
  meanTailWeight: number;
  meanSearchMs: number;
  p95SearchMs: number;
  totalTimeouts: number;
}

export interface D64AdaptiveForesightReport {
  devSeeds: number[];
  sealedSeeds: number[];
  budgetMsPerReview: number;
  fixedTailWeights: Record<1 | 4 | 16, number>;
  adaptiveGateParams: {
    entropyThreshold: number;
    entropySlope: number;
    stalenessBoost: number;
    maxTailWeightByK: Record<1 | 4 | 16, number>;
  };
  overallRows: D64ForesightAggregateRow[];
  steadyThreatRows: D64ForesightAggregateRow[];
  unseenPincerRows: D64ForesightAggregateRow[];
  k16VsK1Deltas: {
    fixedSteadySealedDelta: number;
    adaptiveSteadySealedDelta: number;
    fixedUnseenPincerSealedDelta: number;
    adaptiveUnseenPincerSealedDelta: number;
    adaptiveSteadyChurnReduction: number;
  };
}

// ---------------------------------------------------------------------------
// Part 3: D58 Gap — Deeper Surprise Robustness (4,000–6,000 ticks)
// ---------------------------------------------------------------------------

export interface D64OrderStep {
  tick: number;
  formationId: string;
  order: Directive;
  decisiveTrigger?: boolean;
}

export interface D64SurpriseCandidate {
  id: string;
  title: string;
  category: 'sacrificial_diversion' | 'delayed_reserve_commit' | 'supply_cutoff_trap' | 'cross_axis_counter';
  scenarioId: string;
  opponent: GeneralMode;
  friendlyGeneral: GeneralMode;
  seed: number;
  pauseTick: number;
  shortTermTick: number;
  horizonTick: number;
  keyFormationId: string;
  candidateOrders: D64OrderStep[];
  obviousAlternativeOrders: D64OrderStep[];
  removeReportDropTick?: number;
}

export interface D64BranchOutcome {
  label: string;
  tick: number;
  winner: number;
  reachedTerminal: boolean;
  controlTicks: [number, number];
  controlMargin: number;
  alive: [number, number];
  keyFormationAlive: number | null;
  acceptedCount: number;
  refusedCount: number;
  digest: string;
}

export interface D64RobustnessCheck {
  checkName:
    | 'obvious_alternative_same_state'
    | 'remove_decisive_report'
    | 'reverse_seats'
    | 'perturb_terrain'
    | 'nearby_starts';
  passed: boolean;
  shortTermDelta: number;
  terminalDelta: number;
  winnerFlipped: boolean;
  detail: string;
}

export interface D64AntiExploitAudit {
  noScoringExploit: boolean;
  noHiddenKnowledge: boolean;
  noScriptedMoves: boolean;
  preDecisionDigestMatched: boolean;
  allOrdersLegalDirectives: boolean;
  ownSideOnlyTargets: boolean;
  fogViewVerified: boolean;
  flags: string[];
}

export type D64SurpriseVerdict = 'robust_surprise' | 'promising_partial' | 'fell_apart';

export interface D64SurpriseEvaluation {
  candidateId: string;
  title: string;
  category: D64SurpriseCandidate['category'];
  scenarioId: string;
  opponent: GeneralMode;
  seed: number;
  pauseTick: number;
  shortTermTick: number;
  horizonTick: number;
  pausedStateDigest: string;
  shortTermDelta: number;
  terminalDelta: number;
  delayedPayoffSignature: boolean;
  checksPassed: number;
  checksTotal: 5;
  verdict: D64SurpriseVerdict;
  elapsedMs: number;
  honestAssessment: string;
  antiExploitAudit: D64AntiExploitAudit;
  checks: D64RobustnessCheck[];
  primaryCandidateOutcome: D64BranchOutcome;
  primaryAlternativeOutcome: D64BranchOutcome;
}

export interface D64DeepSurpriseReport {
  horizonRangeTicks: [number, number];
  exactSeedsUsed: number[];
  sealedSeedsTouched: false;
  robustSurpriseCount: number;
  promisingPartialCount: number;
  fellApartCount: number;
  evaluations: D64SurpriseEvaluation[];
  totalElapsedMs: number;
  sideTested: ArmyId;
}
