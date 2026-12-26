import {
  isFieldRequest,
  isReinforcement,
  requestReview,
  PLAZA_ORDERS,
  SUPPLY_ORDERS,
  SUPPLY_POSTS,
  type ArmyId,
  type Directive,
  type RecordedDirective,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { MatchContinuityAdapter, MAX_RETAINED_BRANCHES } from '../continuity/index.js';
import { describeCall } from './reinforcement.js';
import { describeReply } from './fieldReply.js';
import type { BattleSimulation } from '@battlelab/simulation-core';

export type PlayControlMode = 'watch' | 'play-0' | 'play-1';

export type ReceiptStatus = 'pending' | 'accepted' | 'rejected' | 'superseded' | 'achieved';

export interface CommandReceipt {
  id: number;
  issuedTick: number;
  effectiveTick: number;
  groupIndex: number;
  groupId: string;
  groupName: string;
  order: Directive;
  status: ReceiptStatus;
  // Used to discard future outcomes if the user rewinds and then branches.
  resolvedTick?: number;
  reason: string;
}

export interface EligibilityEntry {
  groupIndex: number;
  groupId: string;
  groupName: string;
  eligible: boolean;
  reason: string;
}

export interface OrderPreview {
  order: Directive;
  eligible: EligibilityEntry[];
  ineligible: EligibilityEntry[];
}

export interface ObjectiveTransition {
  tick: number;
  leader: -1 | 0 | 1;
  claims: [number, number];
  inside: [number, number];
}

export interface TimelineBranch {
  id: string;
  label: string;
  createdAtTick: number;
  divergedFromTick: number | null;
  scenarioJson: string;
  orders: RecordedDirective[];
  winnerArmyId: number;
}

export interface MatchDebrief {
  winnerArmyId: number;
  endTick: number;
  reason: string;
  totalReceipts: number;
  acceptedCount: number;
  rejectedCount: number;
  achievedCount: number;
  transitions: ObjectiveTransition[];
  decisionTicks: number[];
}

export interface TakeCommandHost {
  queueOrder(groupIndex: number, order: Directive, receiptId: number): boolean | 'sent';
  setPaused?(paused: boolean): void;
  seekTick?(tick: number): void;
  loadScenario?(scenario: ScenarioV1): void;
}

/** Pure, typed Take Command controller & adapter reusable with any validated
 * V3 setup. Handles side control, additive multi-group selection, gesture
 * cancellation guards, receipt lifecycle, debrief, branching, and rematch. */
export class TakeCommandController {
  playMode: PlayControlMode = 'watch';
  readonly selectedIds = new Set<string>();
  readonly receipts: CommandReceipt[] = [];
  readonly transitions: ObjectiveTransition[] = [];
  readonly savedBranches: TimelineBranch[] = [];

  private nextReceiptId = 1;
  private nextBranch = 1;
  private lastLeader: -1 | 0 | 1 = -1;
  private lastClaims: [number, number] = [0, 0];
  private gestureActive = false;
  private gestureCanceled = false;
  private gesturePointers = new Set<number>();
  private gestureStartX = 0;
  private gestureStartY = 0;
  constructor(readonly continuity = new MatchContinuityAdapter()) {}
  private readonly waiting = new Set<number>();

  reset(mode: PlayControlMode = 'watch') {
    this.setPlayMode(mode);
    this.receipts.length = this.transitions.length = 0;
    this.waiting.clear();
    this.lastLeader = -1;
    this.lastClaims = [0, 0];
    this.cancelPointer();
  }

  branch(tick: number) {
    // Pending receipts for this divergence belong to the next branch.
    const retain = this.receipts.filter((r) => r.effectiveTick <= tick || this.waiting.has(r.id));
    this.receipts.splice(0, this.receipts.length, ...retain);
    // "Achieved" and "superseded" describe what happened later on the old
    // tape. Reconcile with the restored locks instead of leaking that future.
    for (const r of retain)
      if (r.resolvedTick !== undefined && r.resolvedTick > tick) {
        r.status = 'pending';
        r.reason = 'Checking restored order';
        delete r.resolvedTick;
      }
    while (this.transitions.length && this.transitions.at(-1)!.tick > tick) this.transitions.pop();
    this.lastLeader = this.transitions.at(-1)?.leader ?? -1;
    this.lastClaims = this.transitions.at(-1)?.claims ?? [0, 0];
  }

  get controlledSide(): ArmyId | null {
    return this.playMode === 'play-0' ? 0 : this.playMode === 'play-1' ? 1 : null;
  }

  get opponentSide(): ArmyId | null {
    return this.playMode === 'play-0' ? 1 : this.playMode === 'play-1' ? 0 : null;
  }

  /** Taking the controls changes input permissions only. The validated
   * mission owns the AI configuration for the entire replay. */
  setPlayMode(mode: PlayControlMode, _sim?: BattleSimulation): void {
    this.playMode = mode;
    this.selectedIds.clear();
  }

  takeOver(side: ArmyId, sim?: BattleSimulation): void {
    this.setPlayMode(side === 0 ? 'play-0' : 'play-1', sim);
  }

  /** Gesture guard: a pinch, pan, twist, or canceled pointer must never queue an order. */
  beginPointer(pointerId: number, x: number, y: number): void {
    this.gesturePointers.add(pointerId);
    if (this.gesturePointers.size > 1) {
      this.gestureCanceled = true;
      return;
    }
    this.gestureActive = true;
    this.gestureCanceled = false;
    this.gestureStartX = x;
    this.gestureStartY = y;
  }

  movePointer(pointerId: number, x: number, y: number): void {
    if (!this.gestureActive || !this.gesturePointers.has(pointerId)) return;
    if (this.gesturePointers.size > 1 || Math.hypot(x - this.gestureStartX, y - this.gestureStartY) > 10) {
      this.gestureCanceled = true;
    }
  }

  cancelPointer(pointerId?: number): void {
    if (pointerId !== undefined) this.gesturePointers.delete(pointerId);
    else this.gesturePointers.clear();
    this.gestureCanceled = true;
    if (this.gesturePointers.size === 0) this.gestureActive = false;
  }

  endPointerIsCleanTap(pointerId: number): boolean {
    if (!this.gesturePointers.delete(pointerId)) return false;
    const clean = this.gestureActive && !this.gestureCanceled && this.gesturePointers.size === 0;
    if (this.gesturePointers.size === 0) {
      this.gestureActive = false;
      this.gestureCanceled = false;
    }
    return clean;
  }

  /** Additive or exclusive selection, automatically filtering to controlled side if active. */
  selectGroup(groupId: string, additive: boolean, sim: BattleSimulation): boolean {
    const f = sim.formations.find((form) => form.id === groupId);
    if (!f) return false;
    if (this.controlledSide !== null && f.armyId !== this.controlledSide) return false;
    if (!additive) this.selectedIds.clear();
    if (additive && this.selectedIds.has(groupId)) this.selectedIds.delete(groupId);
    else this.selectedIds.add(groupId);
    return true;
  }

  /** Resolve the last reviewed roster against current availability. Between
   * reviews a player can lock a unit, or a formation can be knocked out.
   * Selection captures these IDs once. Later transfers never silently change
   * the groups that the player is about to command. */
  commandMembers(slot: number, sim: BattleSimulation): number[] {
    const side = this.controlledSide;
    const state = sim.mission?.current;
    if (side === null || !state) return [];
    const roster = state.generalDecision?.sides[side].chain?.commanders[slot];
    if (!roster || roster.slot !== slot) return [];
    return roster.members.filter((j) => {
      const f = sim.formations[j], g = state.groups[j];
      return f?.armyId === side && f.aliveCount > 0 && !f.isRouting && g.released &&
        !g.lock && (!g.rally || g.rally.phase === 'none');
    });
  }

  selectCommand(slot: number, sim: BattleSimulation): number | undefined {
    const members = this.commandMembers(slot, sim);
    if (!members.length) return;
    this.clearSelection();
    for (const j of members) this.selectedIds.add(sim.formations[j].id);
    return members[0];
  }

  clearSelection(): void {
    this.selectedIds.clear();
  }

  /** Prune stale IDs (groups that no longer exist in the current scenario). */
  pruneStaleSelection(sim: BattleSimulation): string[] {
    const valid = new Set(sim.formations.map((f) => f.id));
    const removed: string[] = [];
    for (const id of [...this.selectedIds]) {
      if (!valid.has(id)) {
        this.selectedIds.delete(id);
        removed.push(id);
      }
    }
    return removed;
  }

  /** Legal directives for the current mission (never exposes plaza orders on non-plaza maps). */
  legalDirectives(sim: BattleSimulation): Directive[] {
    return this.continuity.describeCapabilities(sim).legalDirectives;
  }

  previewOrder(sim: BattleSimulation, order: Directive, last = sim.historyStats.last): OrderPreview {
    const eligible: EligibilityEntry[] = [];
    const ineligible: EligibilityEntry[] = [];
    for (const id of this.selectedIds) {
      const f = sim.formations.find((form) => form.id === id);
      const reason = this.continuity.reasonUnavailable(sim, id, order, last, this.controlledSide);
      (reason ? ineligible : eligible).push({
        groupIndex: f?.index ?? -1,
        groupId: id,
        groupName: f?.name ?? id,
        eligible: !reason,
        reason: reason ?? (order === 'release' ? 'Return to general' : 'Ready'),
      });
    }
    return { order, eligible, ineligible };
  }

  /** Dispatch a batch order through the validated Worker/sim queue path.
   * Handles mixed eligibility and stale IDs cleanly, recording distinct receipts. */
  issueOrder(
    sim: BattleSimulation,
    order: Directive,
    host: TakeCommandHost,
    last = sim.historyStats.last,
  ): CommandReceipt[] {
    const preview = this.previewOrder(sim, order, last);
    const created: CommandReceipt[] = [];

    for (const bad of preview.ineligible) {
      const rec: CommandReceipt = {
        id: this.nextReceiptId++,
        issuedTick: sim.tick,
        effectiveTick: sim.tick + 1,
        groupIndex: bad.groupIndex,
        groupId: bad.groupId,
        groupName: bad.groupName,
        order,
        status: 'rejected',
        reason: bad.reason,
      };
      this.receipts.push(rec);
      created.push(rec);
    }

    for (const good of preview.eligible) {
      const queued = host.queueOrder(good.groupIndex, order, this.nextReceiptId);
      const rec: CommandReceipt = {
        id: this.nextReceiptId++,
        issuedTick: sim.tick,
        effectiveTick: sim.tick + 1,
        groupIndex: good.groupIndex,
        groupId: good.groupId,
        groupName: good.groupName,
        order,
        status: queued ? 'pending' : 'rejected',
        reason: queued ? 'Queued for tick ' + (sim.tick + 1) : 'Rejected by mission queue validator',
      };
      this.receipts.push(rec);
      created.push(rec);
      if (queued === 'sent') this.waiting.add(rec.id);
      else if (queued) this.acknowledge(rec.id, sim.tick + 1);
    }
    if (this.receipts.length > 512) this.receipts.splice(0, this.receipts.length - 512);
    return created;
  }

  /** Receipt of an authoritative next-tick command, possibly after a slow frame. */
  acknowledge(id: number, tick: number, error?: string) {
    this.waiting.delete(id);
    const rec = this.receipts.find((r) => r.id === id);
    if (!rec) return;
    if (error) {
      rec.status = 'rejected';
      rec.reason = error;
      return;
    }
    rec.effectiveTick = tick;
    rec.issuedTick = tick - 1;
    rec.reason = 'Queued for tick ' + tick;
    for (const prev of this.receipts) {
      if (
        prev.id < id &&
        prev.groupId === rec.groupId &&
        (prev.status === 'pending' || prev.status === 'accepted')
      ) {
        prev.status = 'superseded';
        prev.resolvedTick = tick;
        prev.reason = 'Superseded by ' + rec.order + ' at tick ' + rec.issuedTick;
      }
    }
  }

  /** Synchronize receipt outcomes and objective transitions from real simulation state. */
  sync(sim: BattleSimulation): void {
    const m = sim.mission;
    if (!m) return;
    const s = m.current;

    // Track real objective transitions
    const leader = s.score.leader;
    const claims: [number, number] = [s.score.claims[0], s.score.claims[1]];
    if (
      this.transitions.length === 0 ||
      leader !== this.lastLeader ||
      claims[0] !== this.lastClaims[0] ||
      claims[1] !== this.lastClaims[1]
    ) {
      this.transitions.push({
        tick: sim.tick,
        leader,
        claims: [...claims] as [number, number],
        inside: [s.score.inside[0], s.score.inside[1]],
      });
      if (this.transitions.length > 256) this.transitions.shift();
      this.lastLeader = leader;
      this.lastClaims = claims;
    }

    // Update pending/accepted receipts from authoritative group state
    for (const rec of this.receipts) {
      if (rec.status !== 'pending' && rec.status !== 'accepted') continue;
      if (this.waiting.has(rec.id)) continue;
      if (rec.groupIndex < 0 || rec.groupIndex >= sim.formations.length) continue;
      const f = sim.formations[rec.groupIndex];
      const g = s.groups[rec.groupIndex];

      if (isReinforcement(rec.order)) {
        if (sim.tick < rec.effectiveTick) continue;
        const r = s.reinforcements?.find((item) => {
          const source = m.spec.orders[item.source];
          return item.unit === f.index && source?.tick === rec.effectiveTick && source.order === rec.order;
        });
        if (!r) {
          rec.status = 'rejected';
          rec.resolvedTick = sim.tick;
          rec.reason = 'No record of this plan';
          continue;
        }
        rec.reason = describeCall(sim, f.armyId, r);
        if (r.status === 'waiting' || r.status === 'called' || r.status === 'sent') {
          rec.status = r.status === 'sent' ? 'accepted' : 'pending';
        } else {
          rec.resolvedTick = r.at;
          rec.status = r.status === 'arrived' || r.status === 'covered' ? 'achieved' :
            r.status === 'cancelled' || r.status === 'interrupted' ? 'superseded' : 'rejected';
        }
        continue;
      }
      if (isFieldRequest(rec.order)) {
        const review = requestReview(rec.effectiveTick);
        const received = s.fieldOrders?.slice().reverse().find(r=>r.unit===f.index && r.tick===review && r.request===rec.order);
        if (received) {
          rec.status = received.status==='accepted'?'achieved':received.status==='superseded'?'superseded':'rejected';
          rec.resolvedTick = review;
          rec.reason = describeReply(sim, f.armyId, received);
        } else if (sim.tick>=review || sim.winnerArmyId>=0) {
          rec.status = 'rejected';
          rec.resolvedTick = sim.tick;
          rec.reason = 'No commander receipt available';
        } else if (sim.tick >= rec.effectiveTick) {
          rec.reason = 'Awaiting commander review at tick ' + review;
        }
        continue;
      }
      const targetPost = s.score.supply
        ? SUPPLY_ORDERS.findIndex(o => o === rec.order)
        : PLAZA_ORDERS.findIndex(o => o === rec.order);
      const matchesLock = g.lock === rec.order || (targetPost >= 0 && g.lock === 'join' && g.post === targetPost);
      if (rec.status === 'pending' && sim.tick >= rec.effectiveTick) {
        if (rec.order === 'release') {
          if (g.lock === null) {
            rec.status = 'achieved';
            rec.resolvedTick = sim.tick;
            rec.reason = 'Handed back at tick ' + sim.tick;
          }
        } else if (matchesLock) {
          rec.status = 'accepted';
          rec.reason = 'Manual control from tick ' + rec.effectiveTick;
        }
        if (rec.status === 'pending') {
          rec.status = 'rejected';
          rec.resolvedTick = sim.tick;
          rec.reason =
            !f.aliveCount || f.isRouting
              ? 'Group became unavailable before delivery'
              : 'Order no longer active at delivery';
        }
      }

      if (rec.status === 'accepted') {
        if (!matchesLock) {
          // A manual change through Mission or a dated replay order can also
          // replace a command. Do not report a later arrival as its success.
          rec.status = 'superseded';
          rec.resolvedTick = sim.tick;
          rec.reason = 'Control changed by tick ' + sim.tick;
        } else if (targetPost >= 0) {
          const zone = s.score.zones[targetPost];
          if (
            zone &&
            g.post === targetPost &&
            (zone.ward ? g.presence?.ward === targetPost : (g.field?.inside ?? 0) > 0)
          ) {
            rec.status = 'achieved';
            rec.resolvedTick = sim.tick;
            rec.reason =
              'Reached ' + (s.score.supply ? SUPPLY_POSTS[targetPost].name :
                (zone.ward ? 'ward ' : 'square ') + 'ABCD'[targetPost]) + ' at tick ' + sim.tick;
          }
        } else if (rec.order === 'return') {
          if (Math.hypot(f.centroidX - g.homeX, f.centroidZ - g.homeZ) <= 14) {
            rec.status = 'achieved';
            rec.resolvedTick = sim.tick;
            rec.reason = 'Returned to starting ground at tick ' + sim.tick;
          }
        }
      }
    }
  }

  /** Build a factual debrief strictly from real command receipts and objective transitions. */
  buildDebrief(sim: BattleSimulation): MatchDebrief {
    const decisionTicks = Array.from(
      new Set(this.receipts.filter((r) => r.status !== 'rejected').map((r) => r.issuedTick)),
    ).sort((a, b) => a - b);
    return {
      winnerArmyId: sim.winnerArmyId,
      endTick: sim.tick,
      reason: sim.mission?.current.score.reason ?? 'in_progress',
      totalReceipts: this.receipts.length,
      acceptedCount: this.receipts.filter(
        (r) => r.status === 'accepted' || r.status === 'achieved' || r.status === 'superseded',
      ).length,
      rejectedCount: this.receipts.filter((r) => r.status === 'rejected').length,
      achievedCount: this.receipts.filter((r) => r.status === 'achieved').length,
      transitions: [...this.transitions],
      decisionTicks,
    };
  }

  /** Save current timeline branch before forking at an earlier decision tick. */
  saveCurrentBranch(
    sim: BattleSimulation,
    label: string,
    divergedFromTick: number | null = null,
  ): TimelineBranch {
    const orders = structuredClone(sim.mission?.spec.orders ?? []);
    const exportScenario: ScenarioV1 = {
      ...structuredClone(sim.scenario),
      ...(sim.mission ? { mission: { ...structuredClone(sim.mission.spec), orders } } : {}),
    };
    const branch: TimelineBranch = {
      id: 'branch-' + this.nextBranch++,
      label,
      createdAtTick: sim.tick,
      divergedFromTick,
      scenarioJson: JSON.stringify(exportScenario),
      orders,
      winnerArmyId: sim.winnerArmyId,
    };
    this.savedBranches.push(branch);
    if (this.savedBranches.length > MAX_RETAINED_BRANCHES) this.savedBranches.shift();
    this.safeSaveStorage('battlelab:last-branch', branch.scenarioJson);
    return branch;
  }

  /** Fork at a previous decision tick: saves current timeline first, then returns
   * a fresh scenario trimmed to orders strictly before `branchTick`. */
  createBranchedScenario(
    sim: BattleSimulation,
    branchTick: number,
    label = 'Previous timeline',
  ): {
    savedPrevious: TimelineBranch;
    branchedScenario: ScenarioV1;
  } {
    const savedPrevious = this.saveCurrentBranch(sim, label, branchTick);
    const trimmedOrders = (sim.mission?.spec.orders ?? []).filter((o) => o.tick <= branchTick);
    const branchedScenario: ScenarioV1 = {
      ...structuredClone(sim.scenario),
      ...(sim.mission ? { mission: { ...structuredClone(sim.mission.spec), orders: trimmedOrders } } : {}),
    };
    return { savedPrevious, branchedScenario };
  }

  /** Build a same-seed rematch scenario with sides swapped (and orders cleared). */
  createSwappedRematch(sim: BattleSimulation): ScenarioV1 {
    const s = structuredClone(sim.scenario);
    if (s.mission) {
      s.mission.orders = [];
      if (s.mission.generals) {
        s.mission.generals = [s.mission.generals[1], s.mission.generals[0]];
      }
    }
    this.reset(this.playMode === 'play-0' ? 'play-1' : this.playMode === 'play-1' ? 'play-0' : 'watch');
    return s;
  }

  safeSaveStorage(key: string, value: string): boolean {
    return this.continuity.safeWriteStorage(key, value);
  }
  safeLoadStorage(key: string) {
    return this.continuity.safeReadStorage(key);
  }
}
