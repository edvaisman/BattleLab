import { storageKey } from '../storageKey.js';
import {
  DIRECTIVES,
  REINFORCE_ORDERS,
  supportsReinforcement,
  FIELD_REQUESTS,
  acceptsFieldRequests,
  isFieldRequest,
  requestReview,
  CROSSING_ORDERS,
  COVER_ORDERS,
  isCoverOrder,
  PLAZA_ORDERS,
  SUPPLY_ORDERS,
  parseScenarioJson,
  type ArmyId,
  type Directive,
  type RecordedDirective,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, reinforcementBlock } from '@battlelab/simulation-core';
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
  controlledSide?: ArmyId | null;
  selectedGroupIds?: string[];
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
  private nextBranch = 1;
  private uiState: ContinuityUiState = {
    selectedSide: null,
    selectedGroupId: null,
    paused: false,
    layout: 'compact',
  };

  getUiState(): ContinuityUiState {
    return structuredClone(this.uiState);
  }

  setUiState(patch: Partial<ContinuityUiState>): void {
    this.uiState = { ...this.uiState, ...structuredClone(patch) };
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

  // In the live UI the pause message checkpoints the actual Worker. Avoid
  // taking a second checkpoint from a partial, interpolated display copy.
  suspendGraphics() {
    this.graphicsLost = true;
    this.uiState.paused = true;
  }

  onGraphicsContextLost(sim: BattleSimulation): ContinuityResult<ContinuitySession> {
    this.suspendGraphics();
    if (sim.mission && sim.tick > 0 && sim.winnerArmyId < 0) {
      return this.saveCheckpoint(sim);
    }
    return { ok: true };
  }

  onGraphicsContextRestored(): void {
    this.graphicsLost = false;
  }

  /** Honest, typed capability matrix read strictly from validated setup + live state. */
  describeCapabilities(sim: BattleSimulation, last = sim.historyStats.last): MatchCapabilities {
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
    const canOrder = !ended && !this.graphicsLost;
    const orderReason = this.graphicsLost
      ? 'Graphics are unavailable'
      : ended
        ? 'Replay or branch before issuing orders'
        : 'Ready';

    const supportsZones = m.kind === 'plazas' || m.kind === 'occupation';
    const legalDirectives: Directive[] = ['join', 'hold', 'return', 'leave', 'release'];
    const directiveReasons: Partial<Record<Directive, string>> = {};
    if (m.traffic) legalDirectives.push(...CROSSING_ORDERS);
    if (m.traffic && m.convoyMission) legalDirectives.push(...COVER_ORDERS);
    if (m.supply) legalDirectives.push(...SUPPLY_ORDERS);
    if (supportsReinforcement(m)) legalDirectives.push(...REINFORCE_ORDERS);
    if (acceptsFieldRequests(m,0) || acceptsFieldRequests(m,1)) legalDirectives.push(...FIELD_REQUESTS);
    for (const p of PLAZA_ORDERS) {
      if (supportsZones) legalDirectives.push(p);
      else directiveReasons[p] = 'Unavailable: current map has no multi-zone plazas or wards';
    }

    return {
      isV3: true,
      isCommandTrial,
      canIssueOrders: { available: canOrder, reason: orderReason },
      canCheckpoint: {
        available: sim.tick > 0 && !ended && sim.tick >= last,
        reason:
          sim.tick < last
            ? 'Return to live play before saving a checkpoint'
            : ended
              ? 'A completed match can be saved as a replay'
              : sim.tick === 0
                ? 'Advance at least one tick before saving a live checkpoint'
                : 'Ready to save live checkpoint',
      },
      canFork: {
        available: sim.tick < last,
        reason:
          sim.tick < last
            ? 'Ready to fork a new timeline from tick ' + sim.tick
            : 'Scrub to an earlier tick in review before forking',
      },
      legalDirectives,
      directiveReasons,
    };
  }

  /** Identical preview and acceptance checks on the display copy and Worker.
   * A scrubbed history ignores orders that would be removed on acceptance. */
  reasonUnavailable(
    sim: BattleSimulation,
    groupId: string | null,
    order: Directive,
    last = sim.historyStats.last,
    controlledSide: ArmyId | null = null,
  ): string | null {
    const caps = this.describeCapabilities(sim, last);
    if (!caps.canIssueOrders.available) return caps.canIssueOrders.reason;
    if (!groupId) return 'No group selected';
    if (!DIRECTIVES.includes(order) || !caps.legalDirectives.includes(order))
      return caps.directiveReasons[order] ?? 'Unsupported order for this setup';
    const f = sim.formations.find((form) => form.id === groupId);
    if (!f) return 'Selected group not found in active setup';
    if (controlledSide !== null && f.armyId !== controlledSide) return 'Belongs to opposing side';
    if (!f.aliveCount) return 'No remaining members';
    if (f.isRouting) return 'Group is retreating or withdrawn';
    const mission = sim.mission!;
    if (mission.current.groups[f.index].rally?.phase === 'reforming') return 'Re-forming ranks';
    if (isFieldRequest(order)) {
      if (!acceptsFieldRequests(mission.spec, f.armyId)) return 'No field commanders on this side';
      if (requestReview(sim.tick+1)>mission.spec.seconds*20) return 'No review left';
      if (mission.current.groups[f.index].lock) return 'Hand back the formation first';
      const staff = mission.current.generalDecision?.sides[f.armyId].chain?.commanders;
      if (!staff?.some(c=>c.members.includes(f.index))) return 'Select a formation under a field commander';
    }
    if (isCoverOrder(order)) {
      if (!sim.convoy?.config.rearGuardGroupIds.includes(groupId)) return 'Only the rear guard can wait for cover';
      if (sim.convoy.current.phase === 'WITHDRAW_EVAC') return 'Cover complete. Choose a route now.';
      if (mission.current.groups[f.index].lock) return 'Hand back command before setting a plan';
    }
    const review = sim.tick < last;
    const orders = mission.spec.orders;
    const planError = reinforcementBlock(mission.spec, mission.current, f, sim.tick, order,
      review ? orders.slice(0, mission.current.delivered) : orders);
    if (planError) return planError;
    if ((review ? mission.current.delivered : orders.length) >= 512) return 'Replay limit reached';
    if (!review) {
      for (let i = orders.length - 1; i >= 0 && orders[i].tick > sim.tick; i--) {
        const pending = orders[i];
        if (pending.tick !== sim.tick + 1 || pending.group !== groupId) continue;
        if (pending.order === 'leave') return 'Withdrawal already ordered';
        if (isCoverOrder(order) && !isCoverOrder(pending.order)) return 'Immediate command pending';
        if (pending.order === order) return 'Duplicate order already queued for tick ' + (sim.tick + 1);
        break;
      }
    }
    return null;
  }

  issueOrder(
    sim: BattleSimulation,
    groupId: string | null,
    order: Directive,
  ): ContinuityResult<{ tick: number; groupId: string; order: Directive }> {
    const error = this.reasonUnavailable(
      sim,
      groupId,
      order,
      sim.historyStats.last,
      this.uiState.controlledSide,
    );
    if (error) return { ok: false, error };
    const f = sim.formations.find((form) => form.id === groupId)!;
    const review = sim.tick < sim.historyStats.last;
    const previous = review ? this.snapshotBranch(sim, 'Before order') : undefined;
    const accepted = sim.mission!.queue(sim, f.index, order);
    if (!accepted) return { ok: false, error: 'Order rejected by mission validator' };
    if (previous) this.retain(previous);
    // A batch may end with a different member than the one in focus.
    // Preserve the field/inspector selection when the live UI owns it.
    if (!this.uiState.selectedGroupIds) {
      this.uiState.selectedGroupId = f.id;
      this.uiState.selectedSide = f.armyId;
    }
    return { ok: true, value: { tick: sim.tick + 1, groupId: f.id, order } };
  }

  /** The live Worker uses Recovery's existing slot, with no second full-world
   * digest or localStorage copy on each periodic save. */
  capture(sim: BattleSimulation) {
    return checkpoint(sim, this.getUiState());
  }

  /** Save a live checkpoint (e.g. on tab hide / pause) without mutating simulation state.
   * Falls back cleanly to portable in-memory storage if browser storage refuses quota. */
  saveCheckpoint(sim: BattleSimulation): ContinuityResult<ContinuitySession> {
    const caps = this.describeCapabilities(sim);
    if (!caps.canCheckpoint.available) return { ok: false, error: caps.canCheckpoint.reason };
    const cp = this.capture(sim);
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
      if (sim.getStateDigest() !== session.digest || sim.mission!.spec.orders.length !== session.ordersCount)
        return { ok: false, error: 'Checkpoint and order tape do not describe the same game' };
      this.uiState = structuredClone(session.checkpoint.ui ?? session.ui);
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
  scrubToTick(
    sim: BattleSimulation,
    targetTick: number,
  ): ContinuityResult<{ tick: number; preservedOrders: number }> {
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
    const archived = this.snapshotBranch(sim, label);
    this.retain(archived);
    sim.branchHere();
    return { ok: true, value: archived };
  }

  private snapshotBranch(sim: BattleSimulation, label: string): ArchivedBranch {
    return {
      id: 'branch-' + this.nextBranch++ + '-t' + sim.tick,
      label,
      divergenceTick: sim.tick,
      createdAtTick: sim.historyStats.last,
      orders: structuredClone(sim.mission!.spec.orders),
      portableJson: this.exportPortableReplayJson(sim),
    };
  }

  private retain(archived: ArchivedBranch) {
    this.branches.push(archived);
    if (this.branches.length > MAX_RETAINED_BRANCHES) this.branches.shift();
  }

  safeWriteStorage(key: string, value: string): boolean {
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
        globalThis.localStorage.setItem(storageKey(key), value);
        this.memoryFallback.delete(key);
        return true;
      }
    } catch {
      // Quota or security refusal: portable in-memory fallback retained
    }
    this.memoryFallback.delete(key);
    if (this.memoryFallback.size >= MAX_RETAINED_BRANCHES)
      this.memoryFallback.delete(this.memoryFallback.keys().next().value!);
    this.memoryFallback.set(key, value);
    return false;
  }

  safeReadStorage(key: string): string | null {
    if (this.memoryFallback.has(key)) return this.memoryFallback.get(key)!;
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
        const v = globalThis.localStorage.getItem(storageKey(key));
        if (v !== null) return v;
      }
    } catch {
      // Fall back to in-memory store
    }
    return this.memoryFallback.get(key) ?? null;
  }
}
