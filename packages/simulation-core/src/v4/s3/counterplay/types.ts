import type { ArmyId, Directive, GeneralMode } from '@battlelab/scenario-schema';

/** Strict seed partition for V4 Build III Team 9 (Counterplay Hunt). */
export const T9_SEED_MIN = 101_000_000;
export const T9_SEED_MAX = 101_999_999;
export const T9_DEV_SEED_MIN = 101_000_000;
export const T9_DEV_SEED_MAX = 101_849_999;
export const T9_SEALED_SEED_MIN = 101_850_000;
export const T9_SEALED_SEED_MAX = 101_999_999;

export const MIDPOINT_TICK = 1800;
export const DEFAULT_MAX_TICKS = 6000;

export type SeedSplit = 'dev' | 'sealed';

export type CounterplayArchetype = 'sacrificial_diversion' | 'delayed_reserve' | 'apparently_bad_retreat';

export type CheaperExplanationKind =
  | 'autonomous_baseline'
  | 'direct_greedy_commit'
  | 'simple_hold_no_counter';

export interface PlayerOrderStep {
  /** Tick at which the player clicks/issues the order (delivered at tick + 1 by mission.queue). */
  tick: number;
  /** Group index offset within the controlled side (0..9) or formation id. */
  formationId: string;
  /** Ordinary legal player directive from scenario-schema DIRECTIVES. */
  order: Directive;
  /** Human-readable intent for the clickable recipe. */
  note: string;
}

export interface CounterplayRecipe {
  id: string;
  label: string;
  archetype: CounterplayArchetype;
  scenarioId: 'v4_supply_lines';
  /** Frozen discovery seed (must be in dev partition). */
  devSeed: number;
  /** Side for which the orders are authored (0 or 1). */
  side: ArmyId;
  generals: [GeneralMode, GeneralMode];
  /** Legal player orders authored strictly from own-side state and static map knowledge. */
  orders: PlayerOrderStep[];
  /** Cheaper alternative explanation evaluated head-to-head. */
  cheaperAlternative: {
    kind: CheaperExplanationKind;
    label: string;
    orders: PlayerOrderStep[];
  };
  /** Whether this frozen recipe is designated a surprise or an instructive failure. */
  classification: 'surprise' | 'failure';
  hypothesis: string;
}

export interface OrderExecutionRecord {
  tick: number;
  formationId: string;
  order: Directive;
  accepted: boolean;
  reason?: string;
}

export interface BattleOutcomeSnapshot {
  tick: number;
  winner: number; // 0, 1, or -1 if unfinished
  reason: string | null;
  points: [number, number];
  controlTicks: [number, number];
  /** Control tick margin from the perspective of the controlled side: own - enemy. */
  controlMargin: number;
  /** Alive soldiers on field [side0, side1]. */
  alive: [number, number];
  digest: string;
}

export interface LeakageAudit {
  /** Pre-decision state digest matches bit-exactly across all branches. */
  preDecisionDigestMatched: boolean;
  /** Only ordinary legal directives from DIRECTIVES were queued. */
  allOrdersLegalDirectives: boolean;
  /** No private council override / injection callback was passed to BattleSimulation. */
  noCouncilInjection: boolean;
  /** No enemy-army formation id was targeted by any queued order. */
  ownSideOnlyTargets: boolean;
  /** Player fog view contains zero unspotted hidden enemy formation IDs among hidden group records. */
  fogViewVerified: boolean;
}

export interface PairedBranchResult {
  branchLabel: string;
  orders: OrderExecutionRecord[];
  acceptedCount: number;
  refusedCount: number;
  midpoint: BattleOutcomeSnapshot;
  terminal: BattleOutcomeSnapshot;
  reachedTerminal: boolean;
  /** Alive count of the primary acted-upon formation at terminal tick. */
  keyUnitAliveAtEnd: number | null;
}

export interface CounterplayEvaluation {
  recipeId: string;
  archetype: CounterplayArchetype;
  classification: 'surprise' | 'failure';
  scenarioId: string;
  seed: number;
  split: SeedSplit;
  side: ArmyId;
  roleSwapped: boolean;
  generals: [GeneralMode, GeneralMode];
  preDecisionTick: number;
  preDecisionDigest: string;
  baseline: PairedBranchResult;
  candidate: PairedBranchResult;
  cheaperExplanation: PairedBranchResult;
  /** Candidate minus baseline control-tick margin at tick 1,800. */
  midpointMarginDelta: number;
  /** Candidate minus baseline control-tick margin at terminal outcome. */
  terminalMarginDelta: number;
  /** Candidate minus cheaper-explanation control-tick margin at terminal outcome. */
  vsCheaperTerminalDelta: number;
  /** True when midpoint delta and terminal delta have opposite non-zero signs. */
  midpointToTerminalReversed: boolean;
  /** True when candidate flips the battle winner relative to baseline. */
  winnerFlippedVsBaseline: boolean;
  /** True when candidate beats baseline on terminal control margin AND no order was refused. */
  beatsBaseline: boolean;
  /** True when candidate beats the cheaper explanation on terminal control margin. */
  beatsCheaperExplanation: boolean;
  /** Either branch contains a rejected or unreached order. */
  hadRefusal: boolean;
  /** True when the battle ran to a true terminal ending (winner >= 0). */
  reachedTerminal: boolean;
  /** Overall success flag (false for refusals, non-terminal, or losing to baseline/cheaper). */
  succeeded: boolean;
  leakageAudit: LeakageAudit;
}

export interface CounterplaySummary {
  totalEvaluations: number;
  terminalCount: number;
  midpointToTerminalReversals: number;
  winnerFlips: number;
  refusals: number;
  failures: number;
  beatsBaselineCount: number;
  beatsCheaperCount: number;
  byArchetype: Record<
    CounterplayArchetype,
    {
      total: number;
      beatsBaseline: number;
      beatsCheaper: number;
      midpointToTerminalReversals: number;
      refusals: number;
      meanMidpointDelta: number;
      meanTerminalDelta: number;
      meanVsCheaperTerminalDelta: number;
    }
  >;
}

export function assertT9Seed(seed: number, split?: SeedSplit): void {
  if (!Number.isInteger(seed) || seed < T9_SEED_MIN || seed > T9_SEED_MAX) {
    throw new RangeError(`Seed ${seed} is outside Team 9 partition [${T9_SEED_MIN}, ${T9_SEED_MAX}]`);
  }
  if (split === 'dev' && (seed < T9_DEV_SEED_MIN || seed > T9_DEV_SEED_MAX)) {
    throw new RangeError(
      `Seed ${seed} is outside Team 9 dev partition [${T9_DEV_SEED_MIN}, ${T9_DEV_SEED_MAX}]`,
    );
  }
  if (split === 'sealed' && (seed < T9_SEALED_SEED_MIN || seed > T9_SEALED_SEED_MAX)) {
    throw new RangeError(
      `Seed ${seed} is outside Team 9 sealed partition [${T9_SEALED_SEED_MIN}, ${T9_SEALED_SEED_MAX}]`,
    );
  }
}

export function classifyT9Seed(seed: number): SeedSplit {
  assertT9Seed(seed);
  return seed <= T9_DEV_SEED_MAX ? 'dev' : 'sealed';
}
