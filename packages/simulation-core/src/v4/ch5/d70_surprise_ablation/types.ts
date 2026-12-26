import type { ArmyId, Directive, GeneralMode } from '@battlelab/scenario-schema';

export const D70_SEED_MIN = 138_000_000;
export const D70_SEED_MAX = 138_999_999;
export const D70_DEV_MAX = 138_849_999;
export const D70_SEALED_MIN = 138_850_000;

export type D70SeedPartition = 'dev' | 'sealed';

export function assertD70Seed(seed: number, partition: D70SeedPartition): void {
  if (!Number.isInteger(seed) || seed < D70_SEED_MIN || seed > D70_SEED_MAX) {
    throw new Error(
      `D70 seed ${seed} outside allowed range [${D70_SEED_MIN}, ${D70_SEED_MAX}]`,
    );
  }
  if (partition === 'dev' && seed > D70_DEV_MAX) {
    throw new Error(
      `D70 dev seed ${seed} exceeds dev ceiling ${D70_DEV_MAX}`,
    );
  }
  if (partition === 'sealed' && seed < D70_SEALED_MIN) {
    throw new Error(
      `D70 sealed seed ${seed} below sealed floor ${D70_SEALED_MIN}`,
    );
  }
}

export interface D70OrderStep {
  tick: number;
  formationId: string;
  order: Directive;
  decisiveTrigger?: boolean;
  note?: string;
}

export type D70VariantRole = 'baseline' | 'attribution' | 'ablation' | 'report_conditioned';

export interface D70SurpriseVariant {
  id: string;
  title: string;
  role: D70VariantRole;
  scenarioId: string;
  friendlyGeneral: GeneralMode;
  opponent: GeneralMode;
  seed: number;
  pauseTick: number;
  shortTermTick: number;
  horizonTick: number;
  keyFormationId: string;
  candidateOrders: D70OrderStep[];
  obviousAlternativeOrders: D70OrderStep[];
  reportConditioned?: boolean;
  rationale: string;
}

export interface D70BranchOutcome {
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

export interface D70RobustnessCheck {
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

export interface D70AntiExploitAudit {
  noScoringExploit: boolean;
  noHiddenKnowledge: boolean;
  noScriptedMoves: boolean;
  preDecisionDigestMatched: boolean;
  allOrdersLegalDirectives: boolean;
  ownSideOnlyTargets: boolean;
  fogViewVerified: boolean;
  flags: string[];
}

export type D70SurpriseVerdict = 'robust_surprise' | 'promising_partial' | 'fell_apart';

export interface D70VariantEvaluation {
  variantId: string;
  title: string;
  role: D70VariantRole;
  partition: D70SeedPartition;
  seed: number;
  pauseTick: number;
  shortTermTick: number;
  horizonTick: number;
  pausedStateDigest: string;
  shortTermDelta: number;
  terminalDelta: number;
  delayedPayoffSignature: boolean;
  checksPassed: number;
  checksTotal: number;
  verdict: D70SurpriseVerdict;
  elapsedMs: number;
  reportConditionApplied: boolean;
  reportSummary: string;
  honestAssessment: string;
  antiExploitAudit: D70AntiExploitAudit;
  checks: D70RobustnessCheck[];
  primaryCandidateOutcome: D70BranchOutcome;
  primaryAlternativeOutcome: D70BranchOutcome;
  sideTested: ArmyId;
}

export interface D70LeaveOneOutRow {
  droppedIndex: number;
  droppedTick: number;
  droppedFormationId: string;
  droppedOrder: Directive;
  terminalMarginWithout: number;
  terminalContribution: number;
  shortTermContribution: number;
  winnerChanged: boolean;
}

export interface D70PausingPuzzle {
  puzzleId: string;
  variantId: string;
  title: string;
  scenarioId: string;
  partition: D70SeedPartition;
  seed: number;
  decisionTick: number;
  shortTermTick: number;
  horizonTick: number;
  side: ArmyId;
  friendlyGeneral: GeneralMode;
  opponent: GeneralMode;
  pausedStateDigest: string;
  continuationRevealed: false;
  fogViewOk: boolean;
  visiblePrompt: string;
  visibleOwnCount: number;
  visibleOtherReportsCount: number;
  availableDirectives: readonly Directive[];
  /** Hidden behind continuationRevealed: false until the player commits. */
  sealedSolutionRef: {
    candidateOrders: D70OrderStep[];
    obviousAlternativeOrders: D70OrderStep[];
    expectedShortTermDelta: number;
    expectedTerminalDelta: number;
    expectedChecksPassed: number;
    expectedVerdict: D70SurpriseVerdict;
  };
}

export interface D70AblationReport {
  baseCommit: string;
  seedRange: {
    dev: [number, number];
    sealed: [number, number];
  };
  exactDevSeedsUsed: number[];
  exactSealedSeedsUsed: number[];
  leaveOneOutBaseline: D70LeaveOneOutRow[];
  devEvaluations: D70VariantEvaluation[];
  sealedEvaluations: D70VariantEvaluation[];
  bestDevVariantId: string;
  bestDevVerdict: D70SurpriseVerdict;
  bestSealedVerdict: D70SurpriseVerdict | null;
  puzzles: D70PausingPuzzle[];
  totalElapsedMs: number;
}
