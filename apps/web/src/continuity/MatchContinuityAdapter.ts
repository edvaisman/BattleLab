import {
  DIRECTIVES,
  PLAZA_ORDERS,
  parseScenarioJson,
  type ArmyId,
  type Directive,
  type RecordedDirective,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { checkpoint, validCheckpoint, type Checkpoint } from '../recovery.js';

export type ReentryMode = 'checkpoint' | 'replay' | 'recording';

export interface ReentryDescriptor {
  mode: ReentryMode;
  label: 'Continue' | 'Replay' | 'Watch recording';
  detail: string;
}

export const REENTRY_DESCRIPTORS: Record<ReentryMode, ReentryDescriptor> = {
  checkpoint: {
    mode: 'checkpoint',
    label: 'Continue',
    detail: 'Loads the saved live checkpoint with exact tick, selection, scores, and next decision.',
  },
  replay: {
    mode: 'replay',
    label: 'Replay',
    detail: 'Runs the validated setup and dated orders deterministically from tick 0.',
  },
  recording: {
    mode: 'recording',
    label: 'Watch recording',
    detail: 'Plays recorded read-only observations without issuing live orders.',
  },
};

export interface ActionCapability {
  available: boolean;
  reason: string;
}

export interface MatchCapabilities {
  isV3: boolean;
  isCommandTrial: boolean;
  canIssueOrders: ActionCapability;
  canCheckpoint: ActionCapability;
  canFork: ActionCapability;
  legalDirectives: Directive[];
  directiveReasons: Partial<Record<Directive, string>>;
}

export interface ContinuityUiState {
  selectedSide: ArmyId | null;
  selectedGroupId: string | null;
  paused: boolean;
  layout: 'compact' | 'full';
}

export interface ContinuitySession {
  mode: 'checkpoint';
  checkpoint: Checkpoint;
  ui: ContinuityUiState;
  digest: string;
  ordersCount: number;
}

export interface ArchivedBranch {
  id: string;
  label: string;
  divergenceTick: number;
  createdAtTick: number;
  orders: RecordedDirective[];
  portableJson: string;
}

export interface ContinuityResult<T = void> {
  ok: boolean;
  value?: T;
  error?: string;
}

export const MAX_RETAINED_BRANCHES = 8;

/** Shared typed capability, command, and session-continuity adapter for V3 matches.
 * Reuses existing recovery.ts checkpoints and BattleSimulation history without
 * adding a second simulation loop or silently converting between re-entry modes. */
export class MatchContinuityAdapter {
  private lastValidSession: ContinuitySession | null = null;
  private readonly branches: ArchivedBranch[] = [];
  private readonly memoryFallback = new Map<string, string>();
  private graphicsLost = false;
  private uiState: ContinuityUiState = {
    selectedSide: null,
    selectedGroupId: null,
    paused: false,
    layout: 'compact',
  };

  getUiState(): ContinuityUiState {
    return { ...this.uiState };
  }

  setUiState(patch: Partial<ContinuityUiState>): void {
    this.uiState = { ...this.uiState, ...patch };
  }

  getLastValidSession(): ContinuitySession | null {
    return this.lastValidSession;
  }

  getArchivedBranches(): readonly ArchivedBranch[] {
    return this.branches;
  }

  isGraphicsContextLost(): boolean {
    return this.graphicsLost;
  }

  onGraphicsContextLost(sim: BattleSimulation): ContinuityResult<ContinuitySession> {
    this.graphicsLost = true;
    this.uiState.paused = true;
    if (sim.mission && sim.tick > 0 && sim.winnerArmyId < 0) {
      return this.saveCheckpoint(sim);
    }
    return { ok: true };
  }

  onGraphicsContextRestored(): void {
    this.graphicsLost = false;
  }

  /** Honest, typed capability matrix read strictly from validated setup + live state. */
  describeCapabilities(sim: BattleSimulation): MatchCapabilities {
    const m = sim.scenario.mission;
    const isV3 = !!m && !!sim.mission;
    const isCommandTrial = isV3 && m.engine === 'command-v1';

    if (!isV3) {
      return {
        isV3: false,
        isCommandTrial: false,
        canIssueOrders: { available: false, reason: 'Legacy V2.1 setup does not support V3 dated orders' },
        canCheckpoint: { available: false, reason: 'V3 live checkpoints require a V3 mission setup' },
        canFork: { available: false, reason: 'Timeline forking requires a V3 mission setup' },
        legalDirectives: [],
        directiveReasons: {
          hold: 'Requires V3 mission rules',
          join: 'Requires V3 mission rules',
        },
      };
    }

    const ended = sim.winnerArmyId >= 0;
    const canOrder = !ended;
    const orderReason = ended ? 'Match has ended; start a replay or branch to issue new orders' : 'Ready';

    const supportsZones = m.kind === 'plazas' || m.kind === 'occupation';
    const legalDirectives: Directive[] = ['join', 'hold', 'return', 'leave', 'release'];
    const directiveReasons: Partial<Record<Directive, string>> = {};
    for (const p of PLAZA_ORDERS) {
      if (supportsZones) legalDirectives.push(p);
      else directiveReasons[p] = 'Unavailable: current map has no multi-zone plazas or wards';
    }

    return {
      isV3: true,
      isCommandTrial,
      canIssueOrders: { available: canOrder, reason: orderReason },
      canCheckpoint: {
        available: sim.tick > 0 && !ended,
        reason: ended
          ? 'Completed match is saved as a replay rather than a live checkpoint'
          : sim.tick === 0
            ? 'Advance at least one tick before saving a live checkpoint'
            : 'Ready to save live checkpoint',
      },
      canFork: {
        available: sim.tick < sim.historyStats.last,
        reason:
          sim.tick < sim.historyStats.last
            ? 'Ready to fork a new timeline from tick ' + sim.tick
            : 'Scrub to an earlier tick in review before forking',
      },
      legalDirectives,
      directiveReasons,
    };
  }

  /** Issue an ordinary dated order with duplicate-input, empty-selection, and withdrawn guards. */
  issueOrder(
    sim: BattleSimulation,
    groupId: string | null,
    order: Directive,
  ): ContinuityResult<{ tick: number; groupId: string; order: Directive }> {
    const caps = this.describeCapabilities(sim);
    if (!caps.canIssueOrders.available) return { ok: false, error: caps.canIssueOrders.reason };
    if (!groupId) return { ok: false, error: 'No group selected' };
    if (!DIRECTIVES.includes(order) || !caps.legalDirectives.includes(order)) {
      return { ok: false, error: caps.directiveReasons[order] ?? 'Unsupported order for this setup' };
    }
    const f = sim.formations.find((form) => form.id === groupId);
    if (!f) return { ok: false, error: 'Selected group not found in active setup' };
    if (!f.aliveCount) return { ok: false, error: 'Selected group has no remaining members (withdrawn/defeated)' };
    if (f.isRouting) return { ok: false, error: 'Selected group is retreating and cannot accept orders' };

    // Deduplicate identical pending order on the very same next tick
    const duplicate = sim.mission!.spec.orders.some(
      (o) => o.tick === sim.tick + 1 && o.group === f.id && o.order === order,
    );
    if (duplicate) {
      return { ok: false, error: 'Duplicate order already queued for tick ' + (sim.tick + 1) };
    }

    const accepted = sim.mission!.queue(sim, f.index, order);
    if (!accepted) return { ok: false, error: 'Order rejected by mission validator' };
    this.uiState.selectedGroupId = f.id;
    this.uiState.selectedSide = f.armyId;
    return { ok: true, value: { tick: sim.tick + 1, groupId: f.id, order } };
  }

  /** Save a live checkpoint (e.g. on tab hide / pause) without mutating simulation state.
   * Falls back cleanly to portable in-memory storage if browser storage refuses quota. */
  saveCheckpoint(sim: BattleSimulation): ContinuityResult<ContinuitySession> {
    const caps = this.describeCapabilities(sim);
    if (!caps.canCheckpoint.available) return { ok: false, error: caps.canCheckpoint.reason };
    const cp = checkpoint(sim);
    const session: ContinuitySession = {
      mode: 'checkpoint',
      checkpoint: cp,
      ui: this.getUiState(),
      digest: sim.getStateDigest(),
      ordersCount: sim.mission!.spec.orders.length,
    };
    this.lastValidSession = session;
    this.safeWriteStorage('battlelab:continuity:portable', this.exportPortableReplayJson(sim));
    return { ok: true, value: session };
  }

  /** Continue from a saved checkpoint. Never silently converts a checkpoint into a replay. */
  continueFromCheckpoint(session: ContinuitySession): ContinuityResult<{
    mode: 'checkpoint';
    sim: BattleSimulation;
    ui: ContinuityUiState;
  }> {
    if (session?.mode !== 'checkpoint' || !validCheckpoint(session.checkpoint)) {
      return { ok: false, error: 'Invalid or incompatible checkpoint; running session preserved' };
    }
    try {
      const sim = new BattleSimulation(structuredClone(session.checkpoint.scenario), false);
      sim.resumeMission(session.checkpoint.snapshot);
      this.uiState = { ...session.ui };
      return { ok: true, value: { mode: 'checkpoint', sim, ui: this.getUiState() } };
    } catch (err) {
      return {
        ok: false,
        error: 'Checkpoint restore failed: ' + (err instanceof Error ? err.message : String(err)),
      };
    }
  }

  /** Replay a portable setup + dated orders JSON from tick 0.
   * Never mutates an active game on failure and never silently upgrades a legacy V2.1 save. */
  openReplayFromJson(rawJson: string): ContinuityResult<{
    mode: 'replay';
    sim: BattleSimulation;
    isLegacyV2: boolean;
  }> {
    if (typeof rawJson !== 'string' || !rawJson.trim()) {
      return { ok: false, error: 'Import failed (running game preserved): empty or non-string payload' };
    }
    const parsed = parseScenarioJson(rawJson);
    if (!parsed.ok || !parsed.value) {
      return {
        ok: false,
        error: 'Import failed (running game preserved): ' + (parsed.errors[0] ?? 'Invalid JSON'),
      };
    }
    const scenario = parsed.value;
    const isLegacyV2 = !scenario.mission;
    const sim = new BattleSimulation(scenario, false);
    return { ok: true, value: { mode: 'replay', sim, isLegacyV2 } };
  }

  /** Export portable setup + dated orders JSON (works even when localStorage is blocked). */
  exportPortableReplayJson(sim: BattleSimulation): string {
    const scenario: ScenarioV1 = {
      ...structuredClone(sim.scenario),
      ...(sim.mission ? { mission: structuredClone(sim.mission.spec) } : {}),
    };
    return JSON.stringify(scenario);
  }

  /** Non-destructive scrub to an earlier tick in history (preserves future orders and history). */
  scrubToTick(sim: BattleSimulation, targetTick: number): ContinuityResult<{ tick: number; preservedOrders: number }> {
    if (!sim.mission) return { ok: false, error: 'Scrubbing requires a V3 mission' };
    const ordersBefore = sim.mission.spec.orders.length;
    try {
      sim.seek(targetTick);
    } catch {
      return { ok: false, error: 'Requested tick is outside recorded history window' };
    }
    return { ok: true, value: { tick: sim.tick, preservedOrders: ordersBefore } };
  }

  /** Deliberate fork at the current scrubbed tick: archives previous branch with exact
   * divergence tick (bounded to MAX_RETAINED_BRANCHES) before trimming future history. */
  forkAtCurrentTick(sim: BattleSimulation, label = 'Previous timeline'): ContinuityResult<ArchivedBranch> {
    if (!sim.mission) return { ok: false, error: 'Forking requires a V3 mission' };
    if (sim.tick >= sim.historyStats.last) {
      return { ok: false, error: 'Scrub to an earlier tick before forking' };
    }
    const archived: ArchivedBranch = {
      id: 'branch-' + (this.branches.length + 1) + '-t' + sim.tick,
      label,
      divergenceTick: sim.tick,
      createdAtTick: sim.historyStats.last,
      orders: structuredClone(sim.mission.spec.orders),
      portableJson: this.exportPortableReplayJson(sim),
    };
    this.branches.push(archived);
    if (this.branches.length > MAX_RETAINED_BRANCHES) this.branches.shift();
    sim.branchHere();
    return { ok: true, value: archived };
  }

  safeWriteStorage(key: string, value: string): boolean {
    this.memoryFallback.set(key, value);
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
        globalThis.localStorage.setItem(key, value);
        return true;
      }
    } catch {
      // Quota or security refusal: portable in-memory fallback retained
    }
    return false;
  }

  safeReadStorage(key: string): string | null {
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
        const v = globalThis.localStorage.getItem(key);
        if (v !== null) return v;
      }
    } catch {
      // Fall back to in-memory store
    }
    return this.memoryFallback.get(key) ?? null;
  }
}
