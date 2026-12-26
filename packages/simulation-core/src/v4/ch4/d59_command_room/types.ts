/** Neon #164 Delivery 59 — Command Room types & seed partition constants.
 *
 * Strictly additive headless view-model and controller contracts for BattleLab.
 * Zero `process.env` flags, zero edits to existing V2/V3/V4 defaults.
 */
import type { ArmyId, Directive, ScenarioV1 } from '@battlelab/scenario-schema';

export const D59_SCHEMA_VERSION = 'v4-ch4-d59-command-room-v1' as const;

/** Exclusive Neon #164 Delivery 59 seed partition: 127,000,000–127,999,999. */
export const D59_SEED_MIN = 127_000_000;
export const D59_SEED_MAX = 127_999_999;
/** Dev/selection split (85%): 127,000,000–127,849,999. */
export const D59_DEV_SEED_MAX = 127_849_999;
/** Final sealed split (15%): 127,850,000–127,999,999. */
export const D59_SEALED_SEED_MIN = 127_850_000;

export function isValidD59Seed(seed: number): boolean {
  return Number.isInteger(seed) && seed >= D59_SEED_MIN && seed <= D59_SEED_MAX;
}

export function isSealedD59Seed(seed: number): boolean {
  return Number.isInteger(seed) && seed >= D59_SEALED_SEED_MIN && seed <= D59_SEED_MAX;
}

export function assertValidD59Seed(seed: number): void {
  if (!isValidD59Seed(seed)) {
    throw new RangeError(
      `Seed ${seed} is outside Neon #164 Delivery 59 partition [${D59_SEED_MIN}, ${D59_SEED_MAX}]`,
    );
  }
}

export type LayoutBreakpoint = 'mobile-320' | 'desktop-1280';

export type LayoutRegionId =
  | 'header-objectives'
  | 'map-canvas'
  | 'action-bar'
  | 'messages-drawer'
  | 'decision-panel'
  | 'aar-panel'
  | 'editor-panel'
  | 'tutorial-overlay';

export interface RectPx {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ScrollBoundsState {
  readonly regionId: LayoutRegionId;
  readonly scrollTop: number;
  readonly maxScrollTop: number;
  readonly contentHeightPx: number;
  readonly containerHeightPx: number;
  readonly overflowY: boolean;
  readonly atTop: boolean;
  readonly atBottom: boolean;
  readonly clamped: boolean;
}

export interface TapTargetContract {
  readonly controlId: string;
  readonly label: string;
  readonly regionId: LayoutRegionId;
  readonly rect: RectPx;
  readonly minTouchPx: number;
}

export interface LayoutContract {
  readonly breakpoint: LayoutBreakpoint;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly minTapTargetPx: number;
  readonly horizontalOverflowPx: number;
  readonly safeAreaBottomPx: number;
  readonly regions: Readonly<Record<LayoutRegionId, RectPx>>;
  readonly scrollStates: Readonly<Record<LayoutRegionId, ScrollBoundsState>>;
  readonly tapTargets: readonly TapTargetContract[];
}

export type ViewMode = 'army-fog' | 'spectator';
export type SpeedMode = 'paused' | 'slow' | 'normal' | 'fast';
export type LifecycleState = 'idle' | 'running' | 'paused' | 'backgrounded' | 'ended';
export type ActivePanel = 'map' | 'objectives' | 'messages' | 'decision' | 'aar' | 'editor' | 'tutorial';

export const SPEED_MULTIPLIERS: Readonly<Record<SpeedMode, number>> = {
  paused: 0,
  slow: 0.25,
  normal: 1,
  fast: 2,
};

export type MapOrderKind = 'hold' | 'move-route' | 'flank' | 'rally' | 'withdraw' | 'directive';

export interface MapWaypoint {
  readonly x: number;
  readonly z: number;
}

export interface MapOrder {
  readonly id: string;
  readonly tick: number;
  readonly side: ArmyId;
  readonly groupIndex: number;
  readonly groupId: string;
  readonly kind: MapOrderKind;
  readonly directive: Directive | null;
  readonly waypoints: readonly MapWaypoint[];
  readonly status: 'queued' | 'accepted' | 'rejected' | 'clamped';
  readonly reason: string;
}

export interface ObjectiveStatus {
  readonly id: string;
  readonly label: string;
  readonly kind: 'zone' | 'convoy' | 'attrition' | 'survival';
  readonly status: 'pending' | 'contested' | 'held' | 'lost';
  readonly progressPct: number;
  readonly friendlyInside: number;
  /** Always null in army-fog mode; populated only in explicit spectator mode. */
  readonly enemyInside: number | null;
  readonly detail: string;
}

export type MessageChannel = 'system' | 'objective' | 'order' | 'contact' | 'decision' | 'tutorial' | 'aar';
export type MessageSeverity = 'info' | 'warning' | 'urgent';

export interface DatedMessage {
  readonly id: string;
  readonly tick: number;
  readonly simTimeLabel: string;
  readonly isoDateLabel: string;
  readonly channel: MessageChannel;
  readonly severity: MessageSeverity;
  readonly text: string;
}

export type DecisionReason =
  | 'new-contact'
  | 'unit-routing'
  | 'unit-depleted'
  | 'objective-contested'
  | 'order-followup'
  | 'window-cap';

export interface DecisionPrompt {
  readonly tick: number;
  readonly simTimeLabel: string;
  readonly reason: DecisionReason;
  readonly groupIndex: number | null;
  readonly groupId: string | null;
  readonly summary: string;
  readonly availableOptions: readonly MapOrderKind[];
}

export interface UnitViewRow {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly armyId: ArmyId;
  readonly x: number;
  readonly z: number;
  readonly aliveCount: number;
  readonly initialCount: number;
  readonly cohesion: number;
  readonly isRouting: boolean;
  readonly isStalled: boolean;
}

export interface ContactView {
  readonly observedTick: number;
  readonly receivedTick: number;
  readonly ageTicks: number;
  readonly staleness: 'fresh' | 'aging' | 'stale' | 'expired';
  readonly x: number;
  readonly z: number;
  readonly uncertaintyRadiusM: number;
  readonly sourceName: string;
}

export interface AfterActionReport {
  readonly generatedAtTick: number;
  readonly durationLabel: string;
  readonly fogSafe: boolean;
  readonly outcome: 'victory' | 'defeat' | 'draw' | 'in-progress';
  readonly friendlyAlive: number;
  readonly friendlyInitial: number;
  readonly friendlySurvivalPct: number;
  /** Null in army-fog mode; exact enemy alive count only in spectator mode. */
  readonly enemyAlive: number | null;
  readonly enemyInitial: number | null;
  readonly objectivesHeld: number;
  readonly objectivesTotal: number;
  readonly ordersIssued: number;
  readonly decisionsEncountered: number;
  readonly messagesLogged: number;
  readonly highlights: readonly string[];
}

export interface BranchEqualTimeSnapshot {
  readonly label: string;
  readonly tick: number;
  readonly seed: number;
  readonly side: ArmyId;
  readonly survivors: readonly {
    readonly groupId: string;
    readonly aliveCount: number;
    readonly initialCount: number;
    readonly survived: boolean;
    readonly cohesion: number;
    readonly isRouting: boolean;
  }[];
  readonly friendlyAlive: number;
  readonly friendlyInitial: number;
  readonly enemyAlive: number | null;
  readonly objectivesHeld: number;
  readonly objectivesContested: number;
  readonly remainingOptions: readonly string[];
  readonly activeUnitsCount: number;
  readonly digest: string;
}

export interface EqualTimeComparison {
  readonly equalTick: number;
  readonly aligned: boolean;
  readonly baselineLabel: string;
  readonly candidateLabel: string;
  readonly baselineSurvivors: readonly string[];
  readonly candidateSurvivors: readonly string[];
  readonly onlyInBaselineSurvivors: readonly string[];
  readonly onlyInCandidateSurvivors: readonly string[];
  readonly baselineOptionsRemaining: readonly string[];
  readonly candidateOptionsRemaining: readonly string[];
  readonly onlyInBaselineOptions: readonly string[];
  readonly onlyInCandidateOptions: readonly string[];
  readonly survivorDelta: number;
  readonly optionCountDelta: number;
  readonly objectiveHeldDelta: number;
}

export type TutorialStepId =
  | 'one-tap-start'
  | 'read-objectives'
  | 'issue-map-order'
  | 'next-decision'
  | 'review-aar';

export interface TutorialStep {
  readonly id: TutorialStepId;
  readonly order: number;
  readonly title: string;
  readonly instruction: string;
  readonly targetControlId: string;
}

export interface TutorialState {
  readonly active: boolean;
  readonly skipped: boolean;
  readonly completedStepIds: readonly TutorialStepId[];
  readonly currentStepIndex: number;
  readonly currentStep: TutorialStep | null;
  readonly completionPct: number;
}

export type ScenarioPresetId = 'convoy-live-150' | 'contested-ridge' | 'supply-lines';

export interface EditorUnitPlacement {
  readonly id: string;
  readonly name: string;
  readonly armyId: ArmyId;
  readonly unitClass: 'infantry' | 'cavalry' | 'archers';
  readonly count: number;
  readonly x: number;
  readonly z: number;
}

export interface BattleEditorConfig {
  readonly presetId: ScenarioPresetId;
  readonly title: string;
  readonly seed: number;
  readonly playerSide: ArmyId;
  readonly arenaHalfSizeM: number;
  readonly units: readonly EditorUnitPlacement[];
  readonly updatedAtTick: number;
}

export interface EditorValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export type InputTapeEvent =
  | { readonly tick: number; readonly kind: 'start' }
  | { readonly tick: number; readonly kind: 'speed'; readonly mode: SpeedMode }
  | { readonly tick: number; readonly kind: 'spectator'; readonly optIn: boolean }
  | {
      readonly tick: number;
      readonly kind: 'map-order';
      readonly groupIndex: number;
      readonly orderKind: MapOrderKind;
      readonly directive?: Directive;
      readonly waypoints: readonly MapWaypoint[];
    }
  | { readonly tick: number; readonly kind: 'advance-decision'; readonly maxTicks: number }
  | { readonly tick: number; readonly kind: 'pause-background' }
  | { readonly tick: number; readonly kind: 'resume-foreground' };

export interface ShareableChallenge {
  readonly schemaVersion: typeof D59_SCHEMA_VERSION;
  readonly id: string;
  readonly title: string;
  readonly presetId: ScenarioPresetId;
  readonly seed: number;
  readonly playerSide: ArmyId;
  readonly endTick: number;
  readonly inputTape: readonly InputTapeEvent[];
  readonly tapeDigest: string;
  readonly outcomeDigest: string;
}

export interface EncodedChallengeToken {
  readonly token: string;
  readonly byteLength: number;
  readonly checksum: string;
}

export interface KeyboardShortcutAction {
  readonly matched: boolean;
  readonly key: string;
  readonly action:
    | 'none'
    | 'one-tap-start'
    | 'toggle-pause'
    | 'speed-slow'
    | 'speed-normal'
    | 'speed-fast'
    | 'next-decision'
    | 'toggle-objectives'
    | 'toggle-messages'
    | 'toggle-spectator'
    | 'toggle-aar'
    | 'toggle-editor'
    | 'toggle-tutorial'
    | 'cancel-escape';
}

export interface SavedSessionPayload {
  readonly schemaVersion: typeof D59_SCHEMA_VERSION;
  readonly savedAtTick: number;
  readonly presetId: ScenarioPresetId;
  readonly seed: number;
  readonly playerSide: ArmyId;
  readonly viewMode: ViewMode;
  readonly speedMode: SpeedMode;
  readonly lifecycle: LifecycleState;
  readonly pausedByBackground: boolean;
  readonly activePanel: ActivePanel;
  readonly tickAccumulator: number;
  readonly inputTape: readonly InputTapeEvent[];
  readonly orders: readonly MapOrder[];
  readonly messages: readonly DatedMessage[];
  readonly tutorial: TutorialState;
  readonly editor: BattleEditorConfig;
  readonly scrollPositions: Readonly<Record<LayoutRegionId, number>>;
  readonly simSnapshotJson?: string;
  readonly paddingNotes?: string;
  readonly stateDigest: string;
}

export interface SerializationMetrics {
  readonly jsonBytes: number;
  readonly serializeMs: number;
  readonly deserializeMs: number;
  readonly digestMatch: boolean;
  readonly stateDigest: string;
}

export interface CommandRoomViewModel {
  readonly schemaVersion: typeof D59_SCHEMA_VERSION;
  readonly presetId: ScenarioPresetId;
  readonly seed: number;
  readonly playerSide: ArmyId;
  readonly tick: number;
  readonly simTimeLabel: string;
  readonly isoDateLabel: string;
  readonly lifecycle: LifecycleState;
  readonly speedMode: SpeedMode;
  readonly speedMultiplier: number;
  readonly pausedByBackground: boolean;
  readonly viewMode: ViewMode;
  readonly fogSafe: boolean;
  readonly activePanel: ActivePanel;
  readonly layout: LayoutContract;
  readonly objectives: readonly ObjectiveStatus[];
  readonly messages: readonly DatedMessage[];
  readonly orders: readonly MapOrder[];
  readonly friendlyUnits: readonly UnitViewRow[];
  /** Always null in army-fog mode; populated only when spectator opt-in is explicitly enabled. */
  readonly spectatorEnemies: readonly UnitViewRow[] | null;
  readonly contact: ContactView | null;
  readonly latestDecision: DecisionPrompt | null;
  readonly aar: AfterActionReport;
  readonly tutorial: TutorialState;
  readonly editor: BattleEditorConfig;
  readonly inputTapeLength: number;
  readonly stateDigest: string;
}

export interface ScenarioBuildResult {
  readonly scenario: ScenarioV1;
  readonly validation: EditorValidationResult;
}
