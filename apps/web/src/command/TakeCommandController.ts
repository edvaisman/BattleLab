import {
  DIRECTIVES,
  PLAZA_ORDERS,
  type ArmyId,
  type Directive,
  type GeneralMode,
  type RecordedDirective,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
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
  queueOrder(groupIndex: number, order: Directive): boolean;
  setPaused?(paused: boolean): void;
  seekTick?(tick: number): void;
  loadScenario?(scenario: ScenarioV1): void;
}

/** Pure, typed Take Command controller & adapter reusable with any validated
 * V3 setup. Handles side control, additive multi-group selection, gesture
 * cancellation guards, receipt lifecycle, debrief, branching, and rematch. */
export class TakeCommandController {
  playMode: PlayControlMode = 'watch';
  aiMode: Exclude<GeneralMode, 'legacy'> = 'fair';
  readonly selectedIds = new Set<string>();
  readonly receipts: CommandReceipt[] = [];
  readonly transitions: ObjectiveTransition[] = [];
  readonly savedBranches: TimelineBranch[] = [];

  private nextReceiptId = 1;
  private lastLeader: -1 | 0 | 1 = -1;
  private lastClaims: [number, number] = [0, 0];
  private gestureActive = false;
  private gestureCanceled = false;
  private gesturePointers = new Set<number>();
  private gestureStartX = 0;
  private gestureStartY = 0;
  private memoryStore = new Map<string, string>();

  get controlledSide(): ArmyId | null {
    return this.playMode === 'play-0' ? 0 : this.playMode === 'play-1' ? 1 : null;
  }

  get opponentSide(): ArmyId | null {
    return this.playMode === 'play-0' ? 1 : this.playMode === 'play-1' ? 0 : null;
  }

  setPlayMode(mode: PlayControlMode, sim?: BattleSimulation): void {
    this.playMode = mode;
    this.selectedIds.clear();
    if (sim?.scenario.mission) {
      this.syncGeneralsOnMission(sim);
    }
  }

  takeOver(side: ArmyId, sim?: BattleSimulation): void {
    this.setPlayMode(side === 0 ? 'play-0' : 'play-1', sim);
  }

  setAiMode(mode: Exclude<GeneralMode, 'legacy'>, sim?: BattleSimulation): void {
    this.aiMode = mode;
    if (sim?.scenario.mission) {
      this.syncGeneralsOnMission(sim);
    }
  }

  private syncGeneralsOnMission(sim: BattleSimulation): void {
    const m = sim.scenario.mission;
    if (!m || m.engine !== 'command-v1') return;
    const prev: [GeneralMode, GeneralMode] = m.generals ?? ['legacy', 'legacy'];
    if (this.playMode === 'watch') {
      m.generals = [this.aiMode, this.aiMode];
    } else if (this.playMode === 'play-0') {
      m.generals = [prev[0] === 'legacy' ? 'legacy' : this.aiMode, this.aiMode];
    } else {
      m.generals = [this.aiMode, prev[1] === 'legacy' ? 'legacy' : this.aiMode];
    }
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
    this.gesturePointers.delete(pointerId);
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
    const kind = sim.scenario.mission?.kind;
    const base: Directive[] = ['join', 'hold', 'return', 'release'];
    if (kind === 'plazas') return [...base, ...PLAZA_ORDERS];
    return base;
  }

  /** Preview which currently selected groups will accept or decline an order. */
  previewOrder(sim: BattleSimulation, order: Directive): OrderPreview {
    const eligible: EligibilityEntry[] = [];
    const ineligible: EligibilityEntry[] = [];
    const m = sim.scenario.mission;

    for (const id of this.selectedIds) {
      const f = sim.formations.find((form) => form.id === id);
      if (!f) {
        ineligible.push({
          groupIndex: -1,
          groupId: id,
          groupName: id,
          eligible: false,
          reason: 'Stale group ID not in current setup',
        });
        continue;
      }
      if (!m || !sim.mission) {
        ineligible.push({
          groupIndex: f.index,
          groupId: f.id,
          groupName: f.name,
          eligible: false,
          reason: 'Requires an active V3 mission',
        });
        continue;
      }
      if (this.controlledSide !== null && f.armyId !== this.controlledSide) {
        ineligible.push({
          groupIndex: f.index,
          groupId: f.id,
          groupName: f.name,
          eligible: false,
          reason: 'Belongs to opposing side',
        });
        continue;
      }
      if (sim.winnerArmyId >= 0) {
        ineligible.push({
          groupIndex: f.index,
          groupId: f.id,
          groupName: f.name,
          eligible: false,
          reason: 'Match has already ended',
        });
        continue;
      }
      if (!f.aliveCount) {
        ineligible.push({
          groupIndex: f.index,
          groupId: f.id,
          groupName: f.name,
          eligible: false,
          reason: 'No remaining members',
        });
        continue;
      }
      if (f.isRouting) {
        ineligible.push({
          groupIndex: f.index,
          groupId: f.id,
          groupName: f.name,
          eligible: false,
          reason: 'Group is retreating or withdrawn',
        });
        continue;
      }
      if (!DIRECTIVES.includes(order)) {
        ineligible.push({
          groupIndex: f.index,
          groupId: f.id,
          groupName: f.name,
          eligible: false,
          reason: 'Unsupported directive',
        });
        continue;
      }
      if (order.startsWith('plaza-') && m.kind !== 'plazas') {
        ineligible.push({
          groupIndex: f.index,
          groupId: f.id,
          groupName: f.name,
          eligible: false,
          reason: 'Map has no plaza objectives',
        });
        continue;
      }
      eligible.push({
        groupIndex: f.index,
        groupId: f.id,
        groupName: f.name,
        eligible: true,
        reason: order === 'release' ? 'Returns group to AI general' : 'Ready to accept order',
      });
    }

    return { order, eligible, ineligible };
  }

  /** Dispatch a batch order through the validated Worker/sim queue path.
   * Handles mixed eligibility and stale IDs cleanly, recording distinct receipts. */
  issueOrder(sim: BattleSimulation, order: Directive, host: TakeCommandHost): CommandReceipt[] {
    const preview = this.previewOrder(sim, order);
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
      // Mark any prior pending/accepted receipt for this group as superseded
      for (const prev of this.receipts) {
        if (prev.groupId === good.groupId && (prev.status === 'pending' || prev.status === 'accepted')) {
          prev.status = 'superseded';
          prev.reason = 'Superseded by ' + order + ' at tick ' + sim.tick;
        }
      }
      const queued = host.queueOrder(good.groupIndex, order);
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
    }

    return created;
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
      this.lastLeader = leader;
      this.lastClaims = claims;
    }

    // Update pending/accepted receipts from authoritative group state
    for (const rec of this.receipts) {
      if (rec.groupIndex < 0 || rec.groupIndex >= sim.formations.length) continue;
      const f = sim.formations[rec.groupIndex];
      const g = s.groups[rec.groupIndex];

      if (rec.status === 'pending' && sim.tick >= rec.effectiveTick) {
        if (rec.order === 'release') {
          if (g.lock === null) {
            rec.status = 'achieved';
            rec.reason = 'Released back to AI general at tick ' + sim.tick;
          }
        } else if (g.lock === rec.order || (rec.order.startsWith('plaza-') && g.lock === 'join')) {
          rec.status = 'accepted';
          rec.reason = 'Accepted & locked at tick ' + sim.tick;
        } else if (!f.aliveCount || f.isRouting) {
          rec.status = 'rejected';
          rec.reason = 'Group became unavailable before delivery';
        }
      }

      if (rec.status === 'accepted') {
        if (rec.order.startsWith('plaza-')) {
          const targetPost = PLAZA_ORDERS.indexOf(rec.order as (typeof PLAZA_ORDERS)[number]);
          const zone = s.score.zones[targetPost];
          if (zone && Math.hypot(f.centroidX - zone.x, f.centroidZ - zone.z) <= zone.radius) {
            rec.status = 'achieved';
            rec.reason = 'Reached Plaza ' + 'ABCD'[targetPost] + ' at tick ' + sim.tick;
          }
        } else if (rec.order === 'return') {
          if (Math.hypot(f.centroidX - g.homeX, f.centroidZ - g.homeZ) <= 14) {
            rec.status = 'achieved';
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
      acceptedCount: this.receipts.filter((r) => r.status === 'accepted' || r.status === 'achieved' || r.status === 'superseded').length,
      rejectedCount: this.receipts.filter((r) => r.status === 'rejected').length,
      achievedCount: this.receipts.filter((r) => r.status === 'achieved').length,
      transitions: [...this.transitions],
      decisionTicks,
    };
  }

  /** Save current timeline branch before forking at an earlier decision tick. */
  saveCurrentBranch(sim: BattleSimulation, label: string, divergedFromTick: number | null = null): TimelineBranch {
    const orders = structuredClone(sim.mission?.spec.orders ?? []);
    const exportScenario: ScenarioV1 = {
      ...structuredClone(sim.scenario),
      ...(sim.mission ? { mission: { ...structuredClone(sim.mission.spec), orders } } : {}),
    };
    const branch: TimelineBranch = {
      id: 'branch-' + (this.savedBranches.length + 1),
      label,
      createdAtTick: sim.tick,
      divergedFromTick,
      scenarioJson: JSON.stringify(exportScenario),
      orders,
      winnerArmyId: sim.winnerArmyId,
    };
    this.savedBranches.push(branch);
    this.safeSaveStorage('battlelab:last-branch', branch.scenarioJson);
    return branch;
  }

  /** Fork at a previous decision tick: saves current timeline first, then returns
   * a fresh scenario trimmed to orders strictly before `branchTick`. */
  createBranchedScenario(sim: BattleSimulation, branchTick: number, label = 'Previous timeline'): {
    savedPrevious: TimelineBranch;
    branchedScenario: ScenarioV1;
  } {
    const savedPrevious = this.saveCurrentBranch(sim, label, branchTick);
    const trimmedOrders = (sim.mission?.spec.orders ?? []).filter((o) => o.tick < branchTick);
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
    this.playMode = this.playMode === 'play-0' ? 'play-1' : this.playMode === 'play-1' ? 'play-0' : 'watch';
    this.selectedIds.clear();
    this.receipts.length = 0;
    this.transitions.length = 0;
    this.lastLeader = -1;
    this.lastClaims = [0, 0];
    return s;
  }

  /** Storage wrapper that degrades cleanly when localStorage is blocked or throws QuotaExceededError. */
  safeSaveStorage(key: string, value: string): boolean {
    this.memoryStore.set(key, value);
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
        globalThis.localStorage.setItem(key, value);
        return true;
      }
    } catch {
      // Blocked storage: keep portable in-memory fallback
    }
    return false;
  }

  safeLoadStorage(key: string): string | null {
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
        const v = globalThis.localStorage.getItem(key);
        if (v !== null) return v;
      }
    } catch {
      // Fall back to in-memory store
    }
    return this.memoryStore.get(key) ?? null;
  }
}
