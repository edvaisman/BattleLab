/** V4 Build III · Team 8 — Playable Command Post Integration Adapter for Helium.
 *
 * Wraps `@battlelab/simulation-core` v4/commandPost primitives behind a
 * DOM-independent, phone-first stateful controller suitable for both web UI
 * integration and Worker/headless verification.
 *
 * Core guarantees:
 * - Strict army-only fog-of-war by default; full observer view requires explicit opt-in.
 * - Zero `process.env` flags; ordinary V2/V3 simulation defaults untouched.
 * - Ordinary legal player overrides only (no private council injection).
 */
import type { ArmyId, Directive } from '@battlelab/scenario-schema';
import {
  applyLegalPlayerOverride,
  buildGuidedMissionSnapshot,
  buildWhyExplanation,
  compareOverrideBranches,
  deserializeFromWorker,
  formatConciseReceipt,
  HELIUM_REAL_DEVICE_CHECKLIST,
  instantiateOneTapPlan,
  INTENT_ONE_TAP_PLANS,
  IntentOrderBook,
  MAX_RECEIPTS_RETAINED,
  resolveSafeGroupFocus,
  restoreWhyCheckpoint,
  sanitizeRouteWaypoints,
  selectLayoutContract,
  serializeForWorker,
  type BattleSimulation,
  type BranchComparison,
  type CommandPostLayoutContract,
  type CommandPostReceipt,
  type CommandPostViewMode,
  type DelegationMode,
  type GuidedMissionSnapshot,
  type HeliumChecklistItem,
  type IntentCommandResult,
  type IntentOrderPatch,
  type IntentOrderSpec,
  type IntentOrderView,
  type IntentPlanId,
  type IntentPlanTemplate,
  type LegalOverrideResult,
  type RouteWaypoint,
  type SanitizedRoute,
  type SerializedWorkerMessage,
  type WhyCheckpoint,
  type WhyExplanation,
  type WorkerPayloadMetrics,
} from '@battlelab/simulation-core';

export interface S3CommandPostAdapterOptions {
  readonly side: ArmyId;
  /** Must be explicitly set to `true` by the user to enter observer mode. Default: `false`. */
  readonly initialObserverOptIn?: boolean;
}

export class S3CommandPostAdapter {
  private readonly side: ArmyId;
  private observerOptIn = false;
  private focusedGroupIndex: number | null = null;
  private readonly routesByGroup = new Map<number, readonly RouteWaypoint[]>();
  private readonly delegationByGroup = new Map<number, DelegationMode>();
  private readonly receipts: CommandPostReceipt[] = [];
  private readonly checkpoints = new Map<string, WhyCheckpoint>();
  private readonly intentBook: IntentOrderBook;
  private nextReceiptId = 1;

  constructor(options: S3CommandPostAdapterOptions) {
    this.side = options.side;
    this.observerOptIn = options.initialObserverOptIn === true;
    this.intentBook = new IntentOrderBook(this.side);
  }

  get activeSide(): ArmyId {
    return this.side;
  }

  get viewMode(): CommandPostViewMode {
    return this.observerOptIn ? 'observer' : 'army-fog';
  }

  get isObserverOptIn(): boolean {
    return this.observerOptIn;
  }

  /** Explicit opt-in switch for the full observer camera/data view. */
  setObserverOptIn(optIn: boolean): CommandPostViewMode {
    this.observerOptIn = optIn === true;
    return this.viewMode;
  }

  /** Focus a friendly formation only. Rejects enemy, dead, or invalid indices. */
  focusGroup(sim: BattleSimulation, groupIndex: number | null): number | null {
    this.focusedGroupIndex = resolveSafeGroupFocus(sim, this.side, groupIndex);
    return this.focusedGroupIndex;
  }

  getFocusedGroup(): number | null {
    return this.focusedGroupIndex;
  }

  /** Sanitize and store map-drawn route waypoints for a friendly formation. */
  drawWaypoints(
    sim: BattleSimulation,
    groupIndex: number,
    rawPoints: readonly RouteWaypoint[],
  ): SanitizedRoute | null {
    const sanitized = sanitizeRouteWaypoints(sim, this.side, groupIndex, rawPoints);
    if (!sanitized) return null;
    if (sanitized.waypoints.length === 0) {
      this.routesByGroup.delete(groupIndex);
    } else {
      this.routesByGroup.set(groupIndex, sanitized.waypoints);
    }
    return sanitized;
  }

  clearWaypoints(groupIndex: number): void {
    this.routesByGroup.delete(groupIndex);
  }

  /** Set delegation mode for a friendly formation (army-only check). */
  setDelegation(sim: BattleSimulation, groupIndex: number, mode: DelegationMode): boolean {
    const f = sim.formations[groupIndex];
    if (!f || f.armyId !== this.side || f.aliveCount <= 0) return false;
    this.delegationByGroup.set(groupIndex, mode);
    return true;
  }

  getDelegation(groupIndex: number): DelegationMode | undefined {
    return this.delegationByGroup.get(groupIndex);
  }

  /** Issue an ordinary legal player order via `sim.mission.queue()` and record a concise receipt. */
  issueOrder(sim: BattleSimulation, groupIndex: number, order: Directive): CommandPostReceipt {
    const f = sim.formations[groupIndex];
    const id = this.nextReceiptId++;

    if (!f || f.armyId !== this.side) {
      return this.recordReceipt({
        id,
        tick: sim.tick,
        groupIndex,
        groupId: f?.id ?? 'unknown',
        order,
        status: 'rejected',
        reason: 'Target group is not under player army control.',
        origin: 'player',
      });
    }

    if (!sim.mission) {
      return this.recordReceipt({
        id,
        tick: sim.tick,
        groupIndex: f.index,
        groupId: f.id,
        order,
        status: 'rejected',
        reason: 'No active mission controller.',
        origin: 'player',
      });
    }

    const ok = sim.mission.queue(sim, f.index, order);
    return this.recordReceipt({
      id,
      tick: sim.tick,
      groupIndex: f.index,
      groupId: f.id,
      order,
      status: ok ? 'queued' : 'rejected',
      reason: ok ? 'Accepted for next tick execution.' : 'Order rejected by mission legality rules.',
      origin: 'player',
    });
  }

  getReceipts(): readonly CommandPostReceipt[] {
    return this.receipts.slice();
  }

  getConciseReceiptLines(limit = 5): readonly string[] {
    return this.receipts.slice(-Math.max(1, limit)).map(formatConciseReceipt);
  }

  /** Build the current Command Post snapshot (strictly army-fog unless observer opted in). */
  getSnapshot(sim: BattleSimulation): GuidedMissionSnapshot {
    return buildGuidedMissionSnapshot(sim, {
      side: this.side,
      observerOptIn: this.observerOptIn,
      focusedGroupIndex: this.focusedGroupIndex,
      routesByGroup: this.routesByGroup,
      delegationByGroup: this.delegationByGroup,
      receipts: this.receipts,
    });
  }

  /** Tap "Why" on a friendly group: returns last order, changed circumstance,
   * subordinate response, and stores a deterministic timeline jump checkpoint. */
  inspectWhy(sim: BattleSimulation, groupIndex: number): WhyExplanation | null {
    const explanation = buildWhyExplanation(sim, this.side, groupIndex);
    if (!explanation) return null;
    this.checkpoints.set(explanation.checkpoint.id, explanation.checkpoint);
    return explanation;
  }

  getCheckpoint(checkpointId: string): WhyCheckpoint | undefined {
    return this.checkpoints.get(checkpointId);
  }

  /** Jump the simulation back to the exact state captured when "Why" was tapped. */
  jumpToWhyCheckpoint(sim: BattleSimulation, checkpointId: string): boolean {
    const cp = this.checkpoints.get(checkpointId);
    if (!cp) return false;
    restoreWhyCheckpoint(sim, cp);
    return true;
  }

  /** Apply an ordinary legal player override at a Why checkpoint (no private council injection). */
  applyOverrideAtCheckpoint(
    sim: BattleSimulation,
    checkpointId: string,
    groupIndex: number,
    order: Directive,
  ): LegalOverrideResult | null {
    const cp = this.checkpoints.get(checkpointId);
    if (!cp) return null;
    const result = applyLegalPlayerOverride(sim, cp, this.side, groupIndex, order);
    this.recordReceipt({
      id: this.nextReceiptId++,
      tick: cp.tick,
      groupIndex,
      groupId: result.groupId,
      order,
      status: result.accepted ? 'queued' : 'rejected',
      reason: result.accepted
        ? 'Override queued from Why checkpoint.'
        : result.reason,
      origin: 'player',
    });
    return result;
  }

  /** Compare a baseline simulation continuation against an override continuation from the same checkpoint. */
  compareBranches(
    baselineSim: BattleSimulation,
    overrideSim: BattleSimulation,
    checkpointId: string,
    overrideOrder: Directive,
    overrideAccepted: boolean,
  ): BranchComparison | null {
    const cp = this.checkpoints.get(checkpointId);
    if (!cp) return null;
    return compareOverrideBranches(baselineSim, overrideSim, cp, overrideOrder, overrideAccepted);
  }

  exportWorkerPayload(sim: BattleSimulation): {
    message: SerializedWorkerMessage;
    metrics: WorkerPayloadMetrics;
  } {
    return serializeForWorker(this.getSnapshot(sim));
  }

  importWorkerPayload(message: SerializedWorkerMessage): GuidedMissionSnapshot {
    return deserializeFromWorker(message);
  }

  getLayoutContract(viewportWidthPx: number): CommandPostLayoutContract {
    return selectLayoutContract(viewportWidthPx);
  }

  getDeviceChecklist(): readonly HeliumChecklistItem[] {
    return HELIUM_REAL_DEVICE_CHECKLIST;
  }

  /** Built-in one-tap intent order templates (Delivery 45). */
  getIntentPlans(): readonly IntentPlanTemplate[] {
    return INTENT_ONE_TAP_PLANS;
  }

  /** Instantiate and submit one of the three built-in one-tap intent plans. */
  submitOneTapIntentPlan(
    sim: BattleSimulation,
    planId: IntentPlanId,
    overrides: Partial<IntentOrderSpec> = {},
  ): IntentCommandResult {
    const spec = instantiateOneTapPlan(sim, this.side, planId, overrides);
    if (!spec) {
      return {
        ok: false,
        changed: false,
        noOpReason: `Unable to instantiate plan '${planId}' from current friendly state.`,
        response: null,
        orderId: null,
        order: null,
        engineEvent: null,
        reason: `No eligible friendly formation available for plan '${planId}'.`,
      };
    }
    return this.intentBook.submitIntentOrder(sim, spec);
  }

  /** Submit a structured intent order backed by real engine events. */
  submitIntentOrder(sim: BattleSimulation, spec: IntentOrderSpec): IntentCommandResult {
    return this.intentBook.submitIntentOrder(sim, spec);
  }

  /** Amend an active intent order; returns an explicit no-op for unknown/terminal orders. */
  amendIntentOrder(
    sim: BattleSimulation,
    orderId: string,
    patch: IntentOrderPatch,
  ): IntentCommandResult {
    return this.intentBook.amendIntentOrder(sim, orderId, patch);
  }

  /** Cancel an active intent order and report physical cost already incurred vs stopping cleanly. */
  cancelIntentOrder(sim: BattleSimulation, orderId: string): IntentCommandResult {
    return this.intentBook.cancelIntentOrder(sim, orderId);
  }

  /** Refresh live progress and auto-resolve fulfilled/failed/fallback intent orders. */
  refreshIntentOrders(sim: BattleSimulation): readonly IntentOrderView[] {
    return this.intentBook.refresh(sim);
  }

  getIntentOrders(sim: BattleSimulation): readonly IntentOrderView[] {
    return this.intentBook.getOrderViews(sim);
  }

  getIntentOrder(sim: BattleSimulation, orderId: string): IntentOrderView | null {
    return this.intentBook.getOrderView(sim, orderId);
  }

  private recordReceipt(receipt: CommandPostReceipt): CommandPostReceipt {
    this.receipts.push(receipt);
    if (this.receipts.length > MAX_RECEIPTS_RETAINED) {
      this.receipts.splice(0, this.receipts.length - MAX_RECEIPTS_RETAINED);
    }
    return receipt;
  }
}
