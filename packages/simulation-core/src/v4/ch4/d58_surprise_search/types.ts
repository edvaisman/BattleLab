import type { ArmyId, Directive, GeneralMode } from '@battlelab/scenario-schema';

/**
 * Strict seed partition for Neon #164 Delivery 58 ("Search for a surprise").
 * NEVER touch Astra's 67,000,000–69,999,999 partition.
 */
export const D58_SEED_MIN = 126_000_000;
export const D58_SEED_MAX = 126_999_999;
export const D58_DEV_SEED_MIN = 126_000_000;
export const D58_DEV_SEED_MAX = 126_849_999;
export const D58_SEALED_SEED_MIN = 126_850_000;
export const D58_SEALED_SEED_MAX = 126_999_999;

export const D58_DEFAULT_HORIZON_TICKS = 6000;
export const D58_DEFAULT_SHORT_TERM_OFFSET_TICKS = 600;

export type D58SeedSplit = 'dev' | 'sealed';

export type LeagueCategory = 'current' | 'retired' | 'unorthodox';

export type SurpriseCategory =
  | 'sacrificial_diversion'
  | 'delayed_reserve'
  | 'strategic_pullback';

export type SurpriseVerdict =
  | 'robust_surprise'
  | 'fragile_surprise'
  | 'fell_apart';

export type RobustnessCheckName =
  | 'obvious_alternative_same_state'
  | 'remove_decisive_report'
  | 'reverse_seats'
  | 'perturb_terrain'
  | 'nearby_starts';

export type ExcludedExploitKind =
  | 'scoring_exploit'
  | 'hidden_knowledge'
  | 'scripted_moves';

export interface LeagueOpponent {
  readonly mode: GeneralMode;
  readonly category: LeagueCategory;
  readonly label: string;
  readonly traitSummary: string;
}

export interface LeagueScenario {
  readonly id: string;
  readonly label: string;
  readonly unusual: boolean;
  readonly tacticalPressure: string;
}

export interface ExcludedMechanicRecord {
  readonly kind: ExcludedExploitKind;
  readonly rule: string;
  readonly enforcement: string;
}

export interface OrderStep {
  readonly tick: number;
  readonly formationId: string;
  readonly order: Directive;
  readonly note: string;
}

export interface SurpriseCandidate {
  readonly id: string;
  readonly label: string;
  readonly category: SurpriseCategory;
  readonly opponentCategory: LeagueCategory;
  readonly scenarioId: string;
  readonly seed: number;
  readonly side: ArmyId;
  readonly generals: readonly [GeneralMode, GeneralMode];
  readonly decisionTick: number;
  readonly shortTermCheckTick: number;
  readonly horizonTicks: number;
  readonly candidateOrders: readonly OrderStep[];
  readonly obviousAlternative: {
    readonly label: string;
    readonly orders: readonly OrderStep[];
  };
  readonly keyFormationId: string;
  readonly hypothesis: string;
  readonly exclusionsChecked: readonly ExcludedExploitKind[];
}

export interface BranchOutcome {
  readonly label: string;
  readonly tick: number;
  readonly winner: number;
  readonly reachedTerminal: boolean;
  readonly controlTicks: readonly [number, number];
  readonly controlMargin: number;
  readonly alive: readonly [number, number];
  readonly keyFormationAlive: number | null;
  readonly acceptedCount: number;
  readonly refusedCount: number;
  readonly digest: string;
}

export interface AntiExploitAudit {
  readonly noScoringExploit: boolean;
  readonly noHiddenKnowledge: boolean;
  readonly noScriptedMoves: boolean;
  readonly preDecisionDigestMatched: boolean;
  readonly allOrdersLegalDirectives: boolean;
  readonly ownSideOnlyTargets: boolean;
  readonly fogViewVerified: boolean;
  readonly flags: readonly string[];
}

export interface RobustnessCheckResult {
  readonly checkName: RobustnessCheckName;
  readonly passed: boolean;
  readonly candidateShortTermMargin: number;
  readonly alternativeShortTermMargin: number;
  readonly shortTermDelta: number;
  readonly candidateTerminalMargin: number;
  readonly alternativeTerminalMargin: number;
  readonly terminalDelta: number;
  readonly winnerFlipped: boolean;
  readonly detail: string;
  readonly subChecks?: readonly {
    readonly label: string;
    readonly passed: boolean;
    readonly shortTermDelta: number;
    readonly terminalDelta: number;
    readonly winnerFlipped: boolean;
  }[];
}

export interface SurpriseEvaluation {
  readonly candidateId: string;
  readonly label: string;
  readonly category: SurpriseCategory;
  readonly opponentCategory: LeagueCategory;
  readonly scenarioId: string;
  readonly seed: number;
  readonly split: D58SeedSplit;
  readonly side: ArmyId;
  readonly generals: readonly [GeneralMode, GeneralMode];
  readonly decisionTick: number;
  readonly shortTermCheckTick: number;
  readonly horizonTicks: number;
  readonly pausedStateDigest: string;
  readonly decisiveReportPresentAtPause: boolean;
  readonly decisiveReportSummary: string | null;
  readonly candidateShortTerm: BranchOutcome;
  readonly alternativeShortTerm: BranchOutcome;
  readonly candidateTerminal: BranchOutcome;
  readonly alternativeTerminal: BranchOutcome;
  readonly shortTermDelta: number;
  readonly terminalDelta: number;
  readonly delayedPayoffSignature: boolean;
  readonly checks: readonly RobustnessCheckResult[];
  readonly checksPassed: number;
  readonly checksTotal: number;
  readonly antiExploitAudit: AntiExploitAudit;
  readonly verdict: SurpriseVerdict;
  readonly honestAssessment: string;
}

export interface PuzzleOption {
  readonly optionId: 'A' | 'B';
  readonly label: string;
  readonly orders: readonly OrderStep[];
}

export interface PlayablePuzzle {
  readonly id: string;
  readonly title: string;
  readonly difficulty: 'tactical' | 'operational' | 'contrarian';
  readonly category: SurpriseCategory;
  readonly scenarioId: string;
  readonly seed: number;
  readonly split: D58SeedSplit;
  readonly side: ArmyId;
  readonly generals: readonly [GeneralMode, GeneralMode];
  readonly pauseTick: number;
  readonly pausedStateDigest: string;
  readonly playerBriefing: string;
  readonly fogSummary: {
    readonly ownAlive: number;
    readonly ownFormations: number;
    readonly hasDeliveredReport: boolean;
    readonly reportSummary: string | null;
    readonly controlTicksAtPause: readonly [number, number];
  };
  readonly legalOptions: readonly [PuzzleOption, PuzzleOption];
  readonly continuationRevealed: false;
  readonly surpriseVerdictPreview: 'pending_reveal';
}

export interface RevealedPuzzleContinuation {
  readonly puzzleId: string;
  readonly continuationRevealed: true;
  readonly surpriseOptionId: 'A' | 'B';
  readonly obviousOptionId: 'A' | 'B';
  readonly shortTermDelta: number;
  readonly terminalDelta: number;
  readonly verdict: SurpriseVerdict;
  readonly checksPassed: number;
  readonly checksTotal: number;
  readonly checks: readonly RobustnessCheckResult[];
  readonly honestAssessment: string;
}

export function assertD58Seed(seed: number, split?: D58SeedSplit): void {
  if (!Number.isInteger(seed) || seed < D58_SEED_MIN || seed > D58_SEED_MAX) {
    throw new RangeError(
      `Seed ${seed} is outside D58 partition [${D58_SEED_MIN}, ${D58_SEED_MAX}]`,
    );
  }
  if (split === 'dev' && (seed < D58_DEV_SEED_MIN || seed > D58_DEV_SEED_MAX)) {
    throw new RangeError(
      `Seed ${seed} is outside D58 dev partition [${D58_DEV_SEED_MIN}, ${D58_DEV_SEED_MAX}]`,
    );
  }
  if (split === 'sealed' && (seed < D58_SEALED_SEED_MIN || seed > D58_SEALED_SEED_MAX)) {
    throw new RangeError(
      `Seed ${seed} is outside D58 sealed partition [${D58_SEALED_SEED_MIN}, ${D58_SEALED_SEED_MAX}]`,
    );
  }
}

export function classifyD58Seed(seed: number): D58SeedSplit {
  assertD58Seed(seed);
  return seed <= D58_DEV_SEED_MAX ? 'dev' : 'sealed';
}
