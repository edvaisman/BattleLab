/** Neon #164 Delivery 59 — Headless Command Room controller & view-model builder.
 *
 * Drives a real BattleSimulation with strict fog-of-war defaults (`army-fog`),
 * explicit opt-in spectator view (`spectator`), one-tap start, map orders,
 * clear objectives, dated messages, slow motion, next-decision stepping,
 * brief after-action report (AAR), equal-time branch comparison, short tutorial,
 * free battle editor, shareable challenge round-trip, and large-save serialization.
 *
 * Zero `process.env` flags, zero edits to existing files or V2/V3 defaults.
 */
import type { ArmyId, Directive } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { digestState } from '../../../digest.js';
import { deliveredContact } from '../../commandPost/playerFogView.js';
import {
  DESKTOP_1280_HEIGHT,
  DESKTOP_1280_WIDTH,
  MOBILE_320_HEIGHT,
  MOBILE_320_WIDTH,
  clampScrollBounds,
  computeLayoutContract,
  hitTestTapTarget,
  resolveKeyboardShortcut,
} from './layout.js';
import { createShareableChallenge } from './shareableChallenge.js';
import {
  advanceTutorialState,
  buildPresetScenario,
  buildScenarioFromEditor,
  createDefaultEditorConfig,
  createInitialTutorialState,
  skipTutorialState,
} from './tutorialAndEditor.js';
import {
  D59_SCHEMA_VERSION,
  SPEED_MULTIPLIERS,
  assertValidD59Seed,
  type ActivePanel,
  type AfterActionReport,
  type BattleEditorConfig,
  type BranchEqualTimeSnapshot,
  type CommandRoomViewModel,
  type ContactView,
  type DatedMessage,
  type DecisionPrompt,
  type DecisionReason,
  type EqualTimeComparison,
  type InputTapeEvent,
  type KeyboardShortcutAction,
  type LayoutRegionId,
  type LifecycleState,
  type MapOrder,
  type MapOrderKind,
  type MapWaypoint,
  type MessageChannel,
  type MessageSeverity,
  type ObjectiveStatus,
  type SavedSessionPayload,
  type ScenarioPresetId,
  type SerializationMetrics,
  type ShareableChallenge,
  type SpeedMode,
  type TutorialState,
  type UnitViewRow,
  type ViewMode,
} from './types.js';

export const TICKS_PER_SECOND = 20;
export const MAX_MESSAGES_RETAINED = 200;
export const MAX_ORDERS_RETAINED = 128;
export const MAX_WAYPOINTS = 16;
const BASE_CAMPAIGN_UTC_MS = Date.UTC(2026, 9, 1, 8, 0, 0);

export interface CommandRoomOptions {
  readonly presetId?: ScenarioPresetId;
  readonly seed: number;
  readonly playerSide?: ArmyId;
  readonly viewportWidthPx?: number;
  readonly viewportHeightPx?: number;
  readonly tutorialActive?: boolean;
  readonly recordHistory?: boolean;
}

function formatSimTime(tick: number): string {
  const totalSec = Math.floor(Math.max(0, tick) / TICKS_PER_SECOND);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `T+${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatIsoDate(tick: number): string {
  const ms = BASE_CAMPAIGN_UTC_MS + Math.floor(Math.max(0, tick) / TICKS_PER_SECOND) * 1000;
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

export class CommandRoomController {
  readonly presetId: ScenarioPresetId;
  readonly seed: number;
  readonly playerSide: ArmyId;
  private sim: BattleSimulation;
  private viewportWidthPx: number;
  private viewportHeightPx: number;
  private lifecycle: LifecycleState = 'idle';
  private speedMode: SpeedMode = 'normal';
  private pausedByBackground = false;
  private viewMode: ViewMode = 'army-fog';
  private activePanel: ActivePanel = 'map';
  private tickAccumulator = 0;
  private orders: MapOrder[] = [];
  private messages: DatedMessage[] = [];
  private inputTape: InputTapeEvent[] = [];
  private latestDecision: DecisionPrompt | null = null;
  private decisionsEncountered = 0;
  private lastContactObservedTick: number | null = null;
  private tutorial: TutorialState;
  private editor: BattleEditorConfig;
  private scrollPositions: Record<LayoutRegionId, number> = {
    'header-objectives': 0,
    'map-canvas': 0,
    'action-bar': 0,
    'messages-drawer': 0,
    'decision-panel': 0,
    'aar-panel': 0,
    'editor-panel': 0,
    'tutorial-overlay': 0,
  };
  private seqCounter = 0;

  constructor(options: CommandRoomOptions) {
    assertValidD59Seed(options.seed);
    this.presetId = options.presetId ?? 'convoy-live-150';
    this.seed = options.seed;
    this.playerSide = options.playerSide ?? 0;
    this.viewportWidthPx = options.viewportWidthPx ?? MOBILE_320_WIDTH;
    this.viewportHeightPx = options.viewportHeightPx ?? MOBILE_320_HEIGHT;
    const scenario = buildPresetScenario(this.presetId, this.seed);
    this.sim = BattleSimulation.forV4(scenario, options.recordHistory ?? false);
    this.tutorial = createInitialTutorialState(options.tutorialActive ?? true);
    this.editor = createDefaultEditorConfig(this.presetId, this.seed, this.playerSide);
    this.logMessage(
      'system',
      'info',
      `Command Room ready (${this.presetId}, seed ${this.seed}, fog-of-war active).`,
    );
  }

  get simulation(): BattleSimulation {
    return this.sim;
  }

  get currentTick(): number {
    return this.sim.tick;
  }

  get currentViewMode(): ViewMode {
    return this.viewMode;
  }

  get currentSpeedMode(): SpeedMode {
    return this.speedMode;
  }

  get currentLifecycle(): LifecycleState {
    return this.lifecycle;
  }

  get isPausedByBackground(): boolean {
    return this.pausedByBackground;
  }

  get tape(): readonly InputTapeEvent[] {
    return this.inputTape;
  }

  private nextId(prefix: string): string {
    this.seqCounter += 1;
    return `${prefix}-${this.sim.tick}-${this.seqCounter}`;
  }

  private logMessage(channel: MessageChannel, severity: MessageSeverity, text: string): DatedMessage {
    const msg: DatedMessage = {
      id: this.nextId('msg'),
      tick: this.sim.tick,
      simTimeLabel: formatSimTime(this.sim.tick),
      isoDateLabel: formatIsoDate(this.sim.tick),
      channel,
      severity,
      text,
    };
    this.messages.push(msg);
    if (this.messages.length > MAX_MESSAGES_RETAINED) {
      this.messages.splice(0, this.messages.length - MAX_MESSAGES_RETAINED);
    }
    return msg;
  }

  setViewport(widthPx: number, heightPx: number): void {
    this.viewportWidthPx = Math.max(MOBILE_320_WIDTH, Math.round(widthPx));
    this.viewportHeightPx = Math.max(480, Math.round(heightPx));
  }

  setViewportPreset(preset: 'mobile-320' | 'desktop-1280'): void {
    if (preset === 'mobile-320') {
      this.setViewport(MOBILE_320_WIDTH, MOBILE_320_HEIGHT);
    } else {
      this.setViewport(DESKTOP_1280_WIDTH, DESKTOP_1280_HEIGHT);
    }
  }

  setActivePanel(panel: ActivePanel): void {
    this.activePanel = panel;
    if (panel === 'objectives') {
      this.tutorial = advanceTutorialState(this.tutorial, 'read-objectives');
    } else if (panel === 'aar') {
      this.tutorial = advanceTutorialState(this.tutorial, 'review-aar');
    }
  }

  /** One-tap battle start: immediately enters running state in strict army-fog mode. */
  oneTapStart(recordTape = true): void {
    if (this.lifecycle === 'idle' || this.lifecycle === 'paused') {
      this.lifecycle = 'running';
      this.pausedByBackground = false;
      if (this.speedMode === 'paused') this.speedMode = 'normal';
      this.tutorial = advanceTutorialState(this.tutorial, 'one-tap-start');
      if (recordTape) this.inputTape.push({ tick: this.sim.tick, kind: 'start' });
      this.logMessage('system', 'info', 'Battle started via one-tap command.');
    }
  }

  setSpeedMode(mode: SpeedMode, recordTape = true): void {
    this.speedMode = mode;
    if (mode === 'paused') {
      if (this.lifecycle === 'running') this.lifecycle = 'paused';
    } else if (this.lifecycle === 'paused') {
      this.lifecycle = 'running';
      this.pausedByBackground = false;
    }
    if (recordTape) this.inputTape.push({ tick: this.sim.tick, kind: 'speed', mode });
    this.logMessage('system', 'info', `Speed set to ${mode} (${SPEED_MULTIPLIERS[mode]}x).`);
  }

  togglePause(): void {
    if (this.lifecycle === 'running') {
      this.setSpeedMode('paused');
    } else if (this.lifecycle === 'paused' || this.lifecycle === 'backgrounded') {
      this.pausedByBackground = false;
      this.lifecycle = 'running';
      this.setSpeedMode('normal');
    } else if (this.lifecycle === 'idle') {
      this.oneTapStart();
    }
  }

  /** Backgrounding automatically pauses simulation; resuming restores explicitly. */
  handleVisibilityChange(state: 'hidden' | 'visible', recordTape = true): void {
    if (state === 'hidden') {
      if (this.lifecycle === 'running' || this.lifecycle === 'paused') {
        this.lifecycle = 'backgrounded';
        this.pausedByBackground = true;
        if (recordTape) this.inputTape.push({ tick: this.sim.tick, kind: 'pause-background' });
        this.logMessage('system', 'warning', 'App backgrounded — simulation paused safely.');
      }
    } else {
      if (this.lifecycle === 'backgrounded') {
        this.pausedByBackground = false;
        this.lifecycle = this.speedMode === 'paused' ? 'paused' : 'running';
        if (recordTape) this.inputTape.push({ tick: this.sim.tick, kind: 'resume-foreground' });
        this.logMessage('system', 'info', 'App foregrounded — simulation resumed.');
      }
    }
  }

  /** Explicit opt-in switch for spectator view. Default is strictly army-fog. */
  setSpectatorView(optIn: boolean, recordTape = true): ViewMode {
    const next: ViewMode = optIn ? 'spectator' : 'army-fog';
    if (this.viewMode !== next) {
      this.viewMode = next;
      if (recordTape) this.inputTape.push({ tick: this.sim.tick, kind: 'spectator', optIn });
      this.logMessage(
        'system',
        optIn ? 'warning' : 'info',
        optIn
          ? 'Spectator view explicitly enabled (fog-of-war lifted).'
          : 'Returned to fog-of-war army view.',
      );
    }
    return this.viewMode;
  }

  /** Advance simulation according to elapsed frame time and slow-motion multiplier. */
  tickFrame(dtMs: number): number {
    if (this.lifecycle !== 'running' || this.speedMode === 'paused') return 0;
    const clampedDtMs = Math.max(0, Math.min(250, dtMs));
    const multiplier = SPEED_MULTIPLIERS[this.speedMode];
    const ticksToAdd = (clampedDtMs / 1000) * TICKS_PER_SECOND * multiplier;
    this.tickAccumulator += ticksToAdd;
    let stepped = 0;
    while (this.tickAccumulator >= 1) {
      this.sim.step();
      this.tickAccumulator -= 1;
      stepped += 1;
      this.observeSimulationEvents();
    }
    return stepped;
  }

  /** Directly step N ticks (used by deterministic replay / tests). */
  stepTicks(count: number): void {
    const n = Math.max(0, Math.round(count));
    for (let i = 0; i < n; i++) {
      this.sim.step();
      this.observeSimulationEvents();
    }
  }

  private observeSimulationEvents(): void {
    const contact = deliveredContact(this.sim, this.playerSide);
    if (contact && contact.observedTick !== this.lastContactObservedTick) {
      this.lastContactObservedTick = contact.observedTick;
      this.logMessage(
        'contact',
        'warning',
        `Contact report received near (${contact.x.toFixed(0)}, ${contact.z.toFixed(0)}) — observed at T+${contact.observedTick}.`,
      );
    }
  }

  /** Issue a map order with clamped waypoints through ordinary legal APIs. */
  issueMapOrder(params: {
    groupIndex: number;
    kind: MapOrderKind;
    waypoints: readonly MapWaypoint[];
    directive?: Directive;
    recordTape?: boolean;
  }): MapOrder {
    const formation = this.sim.formations[params.groupIndex];
    if (!formation || formation.armyId !== this.playerSide) {
      const rejected: MapOrder = {
        id: this.nextId('ord'),
        tick: this.sim.tick,
        side: this.playerSide,
        groupIndex: params.groupIndex,
        groupId: formation?.id ?? `unknown-${params.groupIndex}`,
        kind: params.kind,
        directive: params.directive ?? null,
        waypoints: [],
        status: 'rejected',
        reason: 'Target formation is not under player command.',
      };
      this.orders.push(rejected);
      this.logMessage('order', 'warning', `Order rejected: ${rejected.reason}`);
      return rejected;
    }

    const half = Math.max(40, this.editor.arenaHalfSizeM);
    let wasClamped = false;
    const sanitized = params.waypoints.slice(0, MAX_WAYPOINTS).map((wp) => {
      const cx = Math.max(-half, Math.min(half, Number(wp.x.toFixed(1))));
      const cz = Math.max(-half, Math.min(half, Number(wp.z.toFixed(1))));
      if (cx !== wp.x || cz !== wp.z) wasClamped = true;
      return { x: cx, z: cz };
    });

    const mappedDirective: Directive =
      params.directive ??
      (params.kind === 'hold'
        ? 'hold'
        : params.kind === 'rally'
          ? 'return'
          : params.kind === 'withdraw'
            ? 'leave'
            : 'join');

    let status: MapOrder['status'] = wasClamped ? 'clamped' : 'queued';
    let reason = wasClamped ? 'Waypoints clamped to arena bounds.' : 'Queued via command channel.';

    if (this.sim.mission) {
      try {
        this.sim.mission.queue(this.sim, params.groupIndex, mappedDirective);
        if (!wasClamped) status = 'accepted';
        reason = `Legal directive '${mappedDirective}' queued via sim.mission.queue().`;
      } catch (err) {
        status = 'rejected';
        reason = err instanceof Error ? err.message : 'Rejected by mission rules.';
      }
    }

    const order: MapOrder = {
      id: this.nextId('ord'),
      tick: this.sim.tick,
      side: this.playerSide,
      groupIndex: params.groupIndex,
      groupId: formation.id,
      kind: params.kind,
      directive: mappedDirective,
      waypoints: sanitized,
      status,
      reason,
    };
    this.orders.push(order);
    if (this.orders.length > MAX_ORDERS_RETAINED) {
      this.orders.splice(0, this.orders.length - MAX_ORDERS_RETAINED);
    }
    this.tutorial = advanceTutorialState(this.tutorial, 'issue-map-order');
    if (params.recordTape !== false) {
      this.inputTape.push({
        tick: this.sim.tick,
        kind: 'map-order',
        groupIndex: params.groupIndex,
        orderKind: params.kind,
        directive: params.directive,
        waypoints: sanitized,
      });
    }
    this.logMessage(
      'order',
      status === 'rejected' ? 'warning' : 'info',
      `${formation.name}: ${params.kind} (${status}) — ${reason}`,
    );
    return order;
  }

  /** Step forward until the next meaningful decision point (or maxTicks cap). */
  advanceToNextDecision(maxTicks = 40, recordTape = true): DecisionPrompt {
    const startTick = this.sim.tick;
    const cap = Math.max(1, Math.min(200, Math.round(maxTicks)));
    let reason: DecisionReason = 'window-cap';
    let targetGroupIndex: number | null = null;
    let targetGroupId: string | null = null;
    let summary = `Advanced ${cap} ticks to next review window.`;

    const prevContactTick = deliveredContact(this.sim, this.playerSide)?.observedTick ?? null;

    for (let i = 0; i < cap; i++) {
      this.sim.step();
      this.observeSimulationEvents();

      const contact = deliveredContact(this.sim, this.playerSide);
      if (contact && contact.observedTick !== prevContactTick) {
        reason = 'new-contact';
        targetGroupIndex = contact.sourceFormationIndex;
        targetGroupId = this.sim.formations[contact.sourceFormationIndex]?.id ?? null;
        summary = `New contact delivered near (${contact.x.toFixed(0)}, ${contact.z.toFixed(0)}).`;
        break;
      }

      const routingUnit = this.sim.formations.find(
        (f) => f.armyId === this.playerSide && f.aliveCount > 0 && f.cohesion < 0.35,
      );
      if (routingUnit) {
        reason = 'unit-routing';
        targetGroupIndex = routingUnit.index;
        targetGroupId = routingUnit.id;
        summary = `${routingUnit.name} cohesion low (${Math.round(routingUnit.cohesion * 100)}%) — rally or withdraw.`;
        break;
      }

      const depletedUnit = this.sim.formations.find(
        (f) =>
          f.armyId === this.playerSide &&
          f.aliveCount > 0 &&
          f.aliveCount / Math.max(1, f.initialCount) < 0.5,
      );
      if (depletedUnit) {
        reason = 'unit-depleted';
        targetGroupIndex = depletedUnit.index;
        targetGroupId = depletedUnit.id;
        summary = `${depletedUnit.name} below 50% strength (${depletedUnit.aliveCount}/${depletedUnit.initialCount}).`;
        break;
      }

      if (this.sim.mission) {
        const contested = this.sim.mission.current.score.zones.find(
          (z) => z.inside[this.playerSide] > 0 && z.inside[this.playerSide === 0 ? 1 : 0] > 0,
        );
        if (contested && i >= 4) {
          reason = 'objective-contested';
          summary = `Objective zone is contested — commit support or hold.`;
          break;
        }
      }
    }

    const prompt: DecisionPrompt = {
      tick: this.sim.tick,
      simTimeLabel: formatSimTime(this.sim.tick),
      reason,
      groupIndex: targetGroupIndex,
      groupId: targetGroupId,
      summary,
      availableOptions: this.getRemainingOptions(),
    };
    this.latestDecision = prompt;
    this.decisionsEncountered += 1;
    this.tutorial = advanceTutorialState(this.tutorial, 'next-decision');
    if (recordTape) {
      this.inputTape.push({ tick: startTick, kind: 'advance-decision', maxTicks: cap });
    }
    this.logMessage('decision', reason === 'window-cap' ? 'info' : 'warning', prompt.summary);
    return prompt;
  }

  getRemainingOptions(): readonly MapOrderKind[] {
    const aliveFriendlies = this.sim.formations.filter(
      (f) => f.armyId === this.playerSide && f.aliveCount > 0,
    );
    if (aliveFriendlies.length === 0) return [];
    const options: MapOrderKind[] = ['hold', 'move-route', 'withdraw'];
    if (aliveFriendlies.length >= 2) options.push('flank');
    if (aliveFriendlies.some((f) => f.cohesion < 0.85)) options.push('rally');
    if (this.sim.mission) options.push('directive');
    return options;
  }

  getObjectives(): readonly ObjectiveStatus[] {
    const fogSafe = this.viewMode === 'army-fog';
    const enemySide: ArmyId = this.playerSide === 0 ? 1 : 0;
    const zones = this.sim.mission?.current.score.zones ?? [];
    if (zones.length === 0) {
      const aliveFriendly = this.sim.formations
        .filter((f) => f.armyId === this.playerSide)
        .reduce((s, f) => s + f.aliveCount, 0);
      const initFriendly = this.sim.formations
        .filter((f) => f.armyId === this.playerSide)
        .reduce((s, f) => s + f.initialCount, 0);
      return [
        {
          id: 'obj-preserve-force',
          label: 'Preserve Fighting Force',
          kind: 'survival',
          status: aliveFriendly > 0 ? 'held' : 'lost',
          progressPct: Math.round((aliveFriendly / Math.max(1, initFriendly)) * 100),
          friendlyInside: aliveFriendly,
          enemyInside: fogSafe
            ? null
            : this.sim.formations
                .filter((f) => f.armyId === enemySide)
                .reduce((s, f) => s + f.aliveCount, 0),
          detail: `${aliveFriendly}/${initFriendly} friendly troops active.`,
        },
      ];
    }
    return zones.map((z, idx) => {
      const fIn = z.inside[this.playerSide] ?? 0;
      const eIn = z.inside[enemySide] ?? 0;
      const status: ObjectiveStatus['status'] = fogSafe
        ? fIn > 0
          ? 'held'
          : 'pending'
        : fIn > 0 && eIn > 0
          ? 'contested'
          : fIn > 0
            ? 'held'
            : eIn > 0
              ? 'lost'
              : 'pending';
      return {
        id: `zone-${idx}`,
        label: `Objective Zone ${idx + 1}`,
        kind: 'zone',
        status,
        progressPct: fIn > 0 ? 100 : 0,
        friendlyInside: fIn,
        enemyInside: fogSafe ? null : eIn,
        detail: fogSafe
          ? `${fIn} friendly inside (enemy count hidden under fog-of-war).`
          : `${fIn} friendly / ${eIn} enemy inside.`,
      };
    });
  }

  private mapUnitRows(armyId: ArmyId): UnitViewRow[] {
    return this.sim.formations
      .filter((f) => f.armyId === armyId)
      .map((f) => ({
        index: f.index,
        id: f.id,
        name: f.name,
        armyId: f.armyId,
        x: Number(f.centroidX.toFixed(1)),
        z: Number(f.centroidZ.toFixed(1)),
        aliveCount: f.aliveCount,
        initialCount: f.initialCount,
        cohesion: Number(f.cohesion.toFixed(3)),
        isRouting: f.cohesion < 0.35 && f.aliveCount > 0,
        isStalled: f.aliveCount > 0 && Math.hypot(f.centroidX - f.movement.goalX, f.centroidZ - f.movement.goalZ) > 25 && f.cohesion < 0.6,
      }));
  }

  private getContactView(): ContactView | null {
    const r = deliveredContact(this.sim, this.playerSide);
    if (!r) return null;
    return {
      observedTick: r.observedTick,
      receivedTick: r.receivedTick,
      ageTicks: r.ageTicks,
      staleness: r.staleness,
      x: Number(r.x.toFixed(1)),
      z: Number(r.z.toFixed(1)),
      uncertaintyRadiusM: r.uncertaintyRadiusM,
      sourceName: r.sourceName,
    };
  }

  buildAfterActionReport(): AfterActionReport {
    const fogSafe = this.viewMode === 'army-fog';
    const enemySide: ArmyId = this.playerSide === 0 ? 1 : 0;
    const friendly = this.sim.formations.filter((f) => f.armyId === this.playerSide);
    const enemy = this.sim.formations.filter((f) => f.armyId === enemySide);
    const friendlyAlive = friendly.reduce((s, f) => s + f.aliveCount, 0);
    const friendlyInitial = friendly.reduce((s, f) => s + f.initialCount, 0);
    const enemyAlive = fogSafe ? null : enemy.reduce((s, f) => s + f.aliveCount, 0);
    const enemyInitial = fogSafe ? null : enemy.reduce((s, f) => s + f.initialCount, 0);
    const objectives = this.getObjectives();
    const objectivesHeld = objectives.filter((o) => o.status === 'held').length;
    const outcome: AfterActionReport['outcome'] =
      friendlyAlive === 0
        ? 'defeat'
        : !fogSafe && enemyAlive === 0
          ? 'victory'
          : objectivesHeld === objectives.length && objectives.length > 0 && this.sim.tick >= 100
            ? 'victory'
            : 'in-progress';
    return {
      generatedAtTick: this.sim.tick,
      durationLabel: formatSimTime(this.sim.tick),
      fogSafe,
      outcome,
      friendlyAlive,
      friendlyInitial,
      friendlySurvivalPct: Math.round((friendlyAlive / Math.max(1, friendlyInitial)) * 100),
      enemyAlive,
      enemyInitial,
      objectivesHeld,
      objectivesTotal: objectives.length,
      ordersIssued: this.orders.length,
      decisionsEncountered: this.decisionsEncountered,
      messagesLogged: this.messages.length,
      highlights: [
        `Friendly survival: ${friendlyAlive}/${friendlyInitial} (${Math.round((friendlyAlive / Math.max(1, friendlyInitial)) * 100)}%).`,
        `Objectives held: ${objectivesHeld}/${objectives.length}.`,
        `Orders issued: ${this.orders.length}, decisions stepped: ${this.decisionsEncountered}.`,
      ],
    };
  }

  captureEqualTimeSnapshot(label: string): BranchEqualTimeSnapshot {
    const fogSafe = this.viewMode === 'army-fog';
    const enemySide: ArmyId = this.playerSide === 0 ? 1 : 0;
    const friendly = this.sim.formations.filter((f) => f.armyId === this.playerSide);
    const survivors = friendly.map((f) => ({
      groupId: f.id,
      aliveCount: f.aliveCount,
      initialCount: f.initialCount,
      survived: f.aliveCount > 0,
      cohesion: Number(f.cohesion.toFixed(3)),
      isRouting: f.cohesion < 0.35 && f.aliveCount > 0,
    }));
    const objectives = this.getObjectives();
    const remainingOptions = this.getRemainingOptions();
    const snapBase = {
      label,
      tick: this.sim.tick,
      seed: this.seed,
      side: this.playerSide,
      survivors,
      friendlyAlive: friendly.reduce((s, f) => s + f.aliveCount, 0),
      friendlyInitial: friendly.reduce((s, f) => s + f.initialCount, 0),
      enemyAlive: fogSafe
        ? null
        : this.sim.formations
            .filter((f) => f.armyId === enemySide)
            .reduce((s, f) => s + f.aliveCount, 0),
      objectivesHeld: objectives.filter((o) => o.status === 'held').length,
      objectivesContested: objectives.filter((o) => o.status === 'contested').length,
      remainingOptions,
      activeUnitsCount: survivors.filter((u) => u.survived && !u.isRouting).length,
    };
    return { ...snapBase, digest: digestState(snapBase) };
  }

  static compareAtEqualTime(
    baseline: BranchEqualTimeSnapshot,
    candidate: BranchEqualTimeSnapshot,
  ): EqualTimeComparison {
    const baseSurv = baseline.survivors.filter((s) => s.survived).map((s) => s.groupId).sort();
    const candSurv = candidate.survivors.filter((s) => s.survived).map((s) => s.groupId).sort();
    const baseSurvSet = new Set(baseSurv);
    const candSurvSet = new Set(candSurv);
    const baseOpt = [...baseline.remainingOptions].sort();
    const candOpt = [...candidate.remainingOptions].sort();
    const baseOptSet = new Set(baseOpt);
    const candOptSet = new Set(candOpt);
    return {
      equalTick: baseline.tick,
      aligned: baseline.tick === candidate.tick,
      baselineLabel: baseline.label,
      candidateLabel: candidate.label,
      baselineSurvivors: baseSurv,
      candidateSurvivors: candSurv,
      onlyInBaselineSurvivors: baseSurv.filter((id) => !candSurvSet.has(id)),
      onlyInCandidateSurvivors: candSurv.filter((id) => !baseSurvSet.has(id)),
      baselineOptionsRemaining: baseOpt,
      candidateOptionsRemaining: candOpt,
      onlyInBaselineOptions: baseOpt.filter((o) => !candOptSet.has(o)),
      onlyInCandidateOptions: candOpt.filter((o) => !baseOptSet.has(o)),
      survivorDelta: candidate.friendlyAlive - baseline.friendlyAlive,
      optionCountDelta: candOpt.length - baseOpt.length,
      objectiveHeldDelta: candidate.objectivesHeld - baseline.objectivesHeld,
    };
  }

  applyEditorConfig(nextEditor: BattleEditorConfig): { applied: boolean; errors: readonly string[] } {
    const built = buildScenarioFromEditor(nextEditor);
    if (!built.validation.valid) {
      return { applied: false, errors: built.validation.errors };
    }
    this.editor = nextEditor;
    this.sim = BattleSimulation.forV4(built.scenario, false);
    this.orders = [];
    this.inputTape = [];
    this.lifecycle = 'idle';
    this.tickAccumulator = 0;
    this.latestDecision = null;
    this.logMessage('system', 'info', `Battle editor applied (${nextEditor.title}).`);
    return { applied: true, errors: [] };
  }

  skipTutorial(): void {
    this.tutorial = skipTutorialState(this.tutorial);
  }

  exportShareableChallenge(title?: string): ShareableChallenge {
    const vm = this.getViewModel();
    return createShareableChallenge({
      title: title ?? `${this.presetId} #${this.seed}`,
      presetId: this.presetId,
      seed: this.seed,
      playerSide: this.playerSide,
      endTick: this.sim.tick,
      inputTape: this.inputTape,
      outcomeDigest: vm.stateDigest,
    });
  }

  /** Replay a ShareableChallenge deterministically on a fresh controller and verify digest parity. */
  static replayChallenge(challenge: ShareableChallenge): {
    controller: CommandRoomController;
    matched: boolean;
    expectedDigest: string;
    actualDigest: string;
  } {
    const ctrl = new CommandRoomController({
      presetId: challenge.presetId,
      seed: challenge.seed,
      playerSide: challenge.playerSide,
      tutorialActive: false,
    });
    const byTick = new Map<number, InputTapeEvent[]>();
    for (const ev of challenge.inputTape) {
      const list = byTick.get(ev.tick) ?? [];
      list.push(ev);
      byTick.set(ev.tick, list);
    }

    const applyAtTick = (tick: number) => {
      const events = byTick.get(tick);
      if (!events) return;
      for (const ev of events) {
        switch (ev.kind) {
          case 'start':
            ctrl.oneTapStart(true);
            break;
          case 'speed':
            ctrl.setSpeedMode(ev.mode, true);
            break;
          case 'spectator':
            ctrl.setSpectatorView(ev.optIn, true);
            break;
          case 'map-order':
            ctrl.issueMapOrder({
              groupIndex: ev.groupIndex,
              kind: ev.orderKind,
              directive: ev.directive,
              waypoints: ev.waypoints,
              recordTape: true,
            });
            break;
          case 'advance-decision':
            ctrl.advanceToNextDecision(ev.maxTicks, true);
            break;
          case 'pause-background':
            ctrl.handleVisibilityChange('hidden', true);
            break;
          case 'resume-foreground':
            ctrl.handleVisibilityChange('visible', true);
            break;
        }
      }
    };

    applyAtTick(0);
    while (ctrl.currentTick < challenge.endTick) {
      ctrl.stepTicks(1);
      applyAtTick(ctrl.currentTick);
    }

    const actualDigest = ctrl.getViewModel().stateDigest;
    return {
      controller: ctrl,
      matched: actualDigest === challenge.outcomeDigest,
      expectedDigest: challenge.outcomeDigest,
      actualDigest,
    };
  }

  handleTap(x: number, y: number): { controlId: string | null; handled: boolean } {
    const layout = this.getViewModel().layout;
    const hit = hitTestTapTarget(layout, x, y);
    if (!hit) return { controlId: null, handled: false };
    switch (hit.controlId) {
      case 'one-tap-start':
        this.oneTapStart();
        break;
      case 'toggle-pause':
        this.togglePause();
        break;
      case 'toggle-slow':
        this.setSpeedMode(this.speedMode === 'slow' ? 'normal' : 'slow');
        break;
      case 'next-decision':
        this.advanceToNextDecision();
        break;
      case 'toggle-objectives':
        this.setActivePanel(this.activePanel === 'objectives' ? 'map' : 'objectives');
        break;
      case 'toggle-messages':
        this.setActivePanel(this.activePanel === 'messages' ? 'map' : 'messages');
        break;
      case 'toggle-spectator':
        this.setSpectatorView(this.viewMode !== 'spectator');
        break;
      case 'toggle-aar':
        this.setActivePanel(this.activePanel === 'aar' ? 'map' : 'aar');
        break;
      case 'toggle-editor':
        this.setActivePanel(this.activePanel === 'editor' ? 'map' : 'editor');
        break;
      case 'toggle-tutorial':
        this.setActivePanel(this.activePanel === 'tutorial' ? 'map' : 'tutorial');
        break;
    }
    return { controlId: hit.controlId, handled: true };
  }

  handleKeyDown(
    key: string,
    modifiers: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {},
  ): KeyboardShortcutAction {
    const res = resolveKeyboardShortcut(key, modifiers);
    if (!res.matched) return res;
    switch (res.action) {
      case 'one-tap-start':
        this.oneTapStart();
        break;
      case 'toggle-pause':
        this.togglePause();
        break;
      case 'speed-slow':
        this.setSpeedMode('slow');
        break;
      case 'speed-normal':
        this.setSpeedMode('normal');
        break;
      case 'speed-fast':
        this.setSpeedMode('fast');
        break;
      case 'next-decision':
        this.advanceToNextDecision();
        break;
      case 'toggle-objectives':
        this.setActivePanel(this.activePanel === 'objectives' ? 'map' : 'objectives');
        break;
      case 'toggle-messages':
        this.setActivePanel(this.activePanel === 'messages' ? 'map' : 'messages');
        break;
      case 'toggle-spectator':
        this.setSpectatorView(this.viewMode !== 'spectator');
        break;
      case 'toggle-aar':
        this.setActivePanel(this.activePanel === 'aar' ? 'map' : 'aar');
        break;
      case 'toggle-editor':
        this.setActivePanel(this.activePanel === 'editor' ? 'map' : 'editor');
        break;
      case 'toggle-tutorial':
        this.setActivePanel(this.activePanel === 'tutorial' ? 'map' : 'tutorial');
        break;
      case 'cancel-escape':
        this.setActivePanel('map');
        break;
    }
    return res;
  }

  handleScroll(regionId: LayoutRegionId, deltaY: number): ReturnType<typeof clampScrollBounds> {
    const contentHeights = this.computeContentHeights();
    const layout = computeLayoutContract(
      this.viewportWidthPx,
      this.viewportHeightPx,
      this.activePanel,
      this.scrollPositions,
      contentHeights,
    );
    const current = this.scrollPositions[regionId] ?? 0;
    const containerH = layout.regions[regionId].height;
    const contentH =
      regionId === 'messages-drawer'
        ? contentHeights.messages ?? containerH
        : regionId === 'header-objectives'
          ? contentHeights.objectives ?? containerH
          : regionId === 'decision-panel'
            ? contentHeights.decision ?? containerH
            : regionId === 'aar-panel'
              ? contentHeights.aar ?? containerH
              : regionId === 'editor-panel'
                ? contentHeights.editor ?? containerH
                : containerH;
    const next = clampScrollBounds(regionId, current + deltaY, contentH, containerH);
    this.scrollPositions[regionId] = next.scrollTop;
    return next;
  }

  private computeContentHeights() {
    return {
      messages: Math.max(120, this.messages.length * 44),
      objectives: Math.max(120, this.getObjectives().length * 64),
      decision: 220,
      aar: 280,
      editor: Math.max(240, this.editor.units.length * 52 + 80),
    };
  }

  getViewModel(): CommandRoomViewModel {
    const fogSafe = this.viewMode === 'army-fog';
    const enemySide: ArmyId = this.playerSide === 0 ? 1 : 0;
    const layout = computeLayoutContract(
      this.viewportWidthPx,
      this.viewportHeightPx,
      this.activePanel,
      this.scrollPositions,
      this.computeContentHeights(),
    );
    const objectives = this.getObjectives();
    const friendlyUnits = this.mapUnitRows(this.playerSide);
    const spectatorEnemies = fogSafe ? null : this.mapUnitRows(enemySide);
    const contact = this.getContactView();
    const aar = this.buildAfterActionReport();
    const coreState = {
      schemaVersion: D59_SCHEMA_VERSION,
      presetId: this.presetId,
      seed: this.seed,
      playerSide: this.playerSide,
      tick: this.sim.tick,
      lifecycle: this.lifecycle,
      speedMode: this.speedMode,
      pausedByBackground: this.pausedByBackground,
      viewMode: this.viewMode,
      fogSafe,
      objectives,
      friendlyUnits,
      spectatorEnemies,
      contact,
      ordersCount: this.orders.length,
    };
    return {
      schemaVersion: D59_SCHEMA_VERSION,
      presetId: this.presetId,
      seed: this.seed,
      playerSide: this.playerSide,
      tick: this.sim.tick,
      simTimeLabel: formatSimTime(this.sim.tick),
      isoDateLabel: formatIsoDate(this.sim.tick),
      lifecycle: this.lifecycle,
      speedMode: this.speedMode,
      speedMultiplier: SPEED_MULTIPLIERS[this.speedMode],
      pausedByBackground: this.pausedByBackground,
      viewMode: this.viewMode,
      fogSafe,
      activePanel: this.activePanel,
      layout,
      objectives,
      messages: [...this.messages],
      orders: [...this.orders],
      friendlyUnits,
      spectatorEnemies,
      contact,
      latestDecision: this.latestDecision,
      aar,
      tutorial: this.tutorial,
      editor: this.editor,
      inputTapeLength: this.inputTape.length,
      stateDigest: digestState(coreState),
    };
  }

  /** Serialize full session state (supports optional padding for large-save stress testing). */
  serializeSession(opts?: { includeSimSnapshot?: boolean; paddingNotesBytes?: number }): {
    json: string;
    payload: SavedSessionPayload;
    metrics: SerializationMetrics;
  } {
    const t0 = performance.now();
    const bodyBase = {
      schemaVersion: D59_SCHEMA_VERSION,
      savedAtTick: this.sim.tick,
      presetId: this.presetId,
      seed: this.seed,
      playerSide: this.playerSide,
      viewMode: this.viewMode,
      speedMode: this.speedMode,
      lifecycle: this.lifecycle,
      pausedByBackground: this.pausedByBackground,
      activePanel: this.activePanel,
      tickAccumulator: this.tickAccumulator,
      inputTape: [...this.inputTape],
      orders: [...this.orders],
      messages: [...this.messages],
      tutorial: this.tutorial,
      editor: this.editor,
      scrollPositions: { ...this.scrollPositions },
      ...(opts?.paddingNotesBytes && opts.paddingNotesBytes > 0
        ? { paddingNotes: 'x'.repeat(opts.paddingNotesBytes) }
        : {}),
    };
    const stateDigest = digestState(bodyBase);
    const payload: SavedSessionPayload = {
      ...bodyBase,
      stateDigest,
    };
    const json = JSON.stringify(payload);
    const t1 = performance.now();
    const parsed = JSON.parse(json) as SavedSessionPayload;
    const t2 = performance.now();
    const { stateDigest: parsedDigest, ...parsedBody } = parsed;
    const digestMatch = parsedDigest === stateDigest && digestState(parsedBody) === stateDigest;
    const jsonBytes = new TextEncoder().encode(json).byteLength;

    return {
      json,
      payload,
      metrics: {
        jsonBytes,
        serializeMs: Number((t1 - t0).toFixed(3)),
        deserializeMs: Number((t2 - t1).toFixed(3)),
        digestMatch,
        stateDigest,
      },
    };
  }

  /** Reload a serialized session JSON into a fresh CommandRoomController. */
  static reloadFromJson(json: string): CommandRoomController {
    const parsed = JSON.parse(json) as SavedSessionPayload;
    if (parsed.schemaVersion !== D59_SCHEMA_VERSION) {
      throw new Error(`Unsupported Command Room save schema: ${parsed.schemaVersion}`);
    }
    const { stateDigest, ...body } = parsed;
    const computed = digestState(body);
    if (computed !== stateDigest) {
      throw new Error(`Save integrity mismatch: expected ${stateDigest}, got ${computed}`);
    }
    const ctrl = new CommandRoomController({
      presetId: parsed.presetId,
      seed: parsed.seed,
      playerSide: parsed.playerSide,
      tutorialActive: parsed.tutorial.active,
    });
    while (ctrl.sim.tick < parsed.savedAtTick) {
      ctrl.sim.step();
    }
    ctrl.viewMode = parsed.viewMode;
    ctrl.speedMode = parsed.speedMode;
    ctrl.lifecycle = parsed.lifecycle;
    ctrl.pausedByBackground = parsed.pausedByBackground;
    ctrl.activePanel = parsed.activePanel;
    ctrl.tickAccumulator = parsed.tickAccumulator;
    ctrl.inputTape = [...parsed.inputTape];
    ctrl.orders = [...parsed.orders];
    ctrl.messages = [...parsed.messages];
    ctrl.tutorial = parsed.tutorial;
    ctrl.editor = parsed.editor;
    ctrl.scrollPositions = { ...parsed.scrollPositions };
    return ctrl;
  }
}
