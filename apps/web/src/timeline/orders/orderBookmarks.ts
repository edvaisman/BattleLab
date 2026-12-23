import { describeCall } from '../../command/reinforcement.js';
import { isReinforcement, FIELD_REQUESTS, fieldRequest, isNeonTeam, neonTeamLabels } from '@battlelab/scenario-schema';
import {
  intentLabel,
  labels as INTENT_LABELS,
  taskNames,
  type BattleSimulation,
  type Intent,
} from '@battlelab/simulation-core';
import type { CommandReceipt } from '../../command/TakeCommandController.js';
import { chainLabel, sectorName } from '../../command/commandTree.js';
import type {
  OrderBookmark,
  OrderBookmarkBuildOptions,
  OrderBookmarkCollection,
  OrderBookmarkCounts,
  OrderBookmarkFilter,
  OrderBookmarkInspectResult,
  OrderBookmarkInspectorHooks,
  OrderBookmarkSource,
  OrderBookmarkStatus,
  OrderBookmarkStepResult,
  OrderMomentStep,
  OrderReplayAvailability,
  UnavailableMoment,
} from './types.js';

export const DEFAULT_MAX_ORDER_BOOKMARKS = 240;
const MAX_OBSERVER_CHAIN = 240;
const MAX_OBSERVER_ENTRIES = 240;
const MAX_OBSERVER_FIELD_EVENTS = 240;
const MAX_OBSERVER_TAPE = 240;
const MAX_OBSERVER_CANCELED = 120;
const TICKS_PER_SECOND = 20;
const PHYSICAL_DISPLACEMENT_M = 1.5;

const DIRECTIVE_LABELS: Record<string, string> = {
  join: 'Advance',
  hold: 'Hold here',
  return: 'Return',
  release: 'Hand back',
  leave: 'Withdraw',
  'plaza-a': 'Square A',
  'plaza-b': 'Square B',
  'plaza-c': 'Square C',
  'plaza-d': 'Square D',
  'cross-west': 'Cross via west ford',
  'cross-bridge': 'Cross via bridge',
  'cross-east': 'Cross via east ford',
  'after-cover-west': 'After cover, take the west ford',
  'after-cover-bridge': 'After cover, take the bridge',
  'after-cover-east': 'After cover, take the east ford',
  ...Object.fromEntries(FIELD_REQUESTS.map(o=>[o,'Commander · '+fieldRequest[o].label])),
  'reinforce-west': 'Help west on losses',
  'reinforce-center': 'Help center on losses',
  'reinforce-east': 'Help east on losses',
  'supply-west': 'West',
  'supply-center': 'Center',
  'supply-east': 'East',
  'supply-south': 'South depot',
  'supply-north': 'North depot',
};

const SOURCE_LABELS: Record<OrderBookmarkSource, string> = {
  tape: 'Order record',
  chain: 'Command chain',
  'runtime-entry': 'Battle log',
  'command-history': 'Field command log',
  receipt: 'Player order',
  branch: 'Branched timeline',
};

const SOURCE_RANK: Record<OrderBookmarkSource, number> = {
  tape: 0,
  receipt: 1,
  branch: 2,
  chain: 3,
  'runtime-entry': 4,
  'command-history': 5,
};

function fmtTimeSec(tick: number): string {
  return (Math.max(0, tick) / TICKS_PER_SECOND).toFixed(1);
}

export function formatHumanOrderName(code: string, opts?: { town?: boolean; deathmatch?: boolean }): string {
  if (code in DIRECTIVE_LABELS) return DIRECTIVE_LABELS[code];
  if (code in taskNames) return taskNames[code as keyof typeof taskNames];
  if (code in INTENT_LABELS) {
    return intentLabel(code as Intent, Boolean(opts?.town), Boolean(opts?.deathmatch));
  }
  return code;
}

function sideLabelFor(side: 0 | 1 | -1): string {
  if (side === 0) return 'Side A';
  if (side === 1) return 'Side B';
  return 'Neutral';
}

function groupByIdOrIndex(sim: BattleSimulation, groupId?: string, groupIndex?: number) {
  if (groupIndex !== undefined && groupIndex >= 0 && groupIndex < sim.formations.length) {
    const f = sim.formations[groupIndex];
    if (!groupId || f.id === groupId) return f;
  }
  if (groupId) {
    const match = sim.formations.find((f) => f.id === groupId);
    if (match) return match;
  }
  return undefined;
}

function sideAllowed(side: 0 | 1 | -1, visibleSide: 0 | 1 | 'all'): boolean {
  if (visibleSide === 'all') return true;
  return side === visibleSide;
}

// The simulation increments its cursor before it checks the command.
// Align actual player outcomes per formation and tick. A policy update on
// that tick is not a receipt. If the bounded history cuts through a batch,
// don't try to guess which identical request was accepted or rejected.
type RuntimeEvidence = { tick: number; groupId: string; kind: string; text: string };
function deliveries<T extends RuntimeEvidence>(
  tape: readonly { tick: number; group: string; order: string }[],
  log: Iterable<T>,
) {
  const batches = new Map<string, { ids: number[]; events: T[] }>();
  const key = (tick: number, id: string, release: boolean) => String(tick) + (release ? 'R' : 'P') + id;
  for (const e of log) {
    const release = e.text === 'Local control restored';
    if (
      e.kind !== 'reject' &&
      !(
        e.kind === 'order' &&
        (release || e.text.endsWith(' · Player order') || e.text.includes(' · Player selected '))
      )
    )
      continue;
    const k = key(e.tick, e.groupId, release);
    let batch = batches.get(k);
    if (!batch) batches.set(k, (batch = { ids: [], events: [] }));
    batch.events.push(e);
  }
  for (let i = 0; i < tape.length; i++) {
    const o = tape[i];
    // A standing instruction has its own dated evidence. It must never
    // consume a same-tick manual order entry intended for a different row.
    if (isReinforcement(o.order)) continue;
    batches.get(key(o.tick, o.group, o.order === 'release'))?.ids.push(i);
  }
  const matched = new Map<number, T>();
  for (const { ids, events } of batches.values()) {
    if (ids.length !== events.length) continue;
    ids.forEach((idx, i) => matched.set(idx, events[i]));
  }
  return matched;
}

// Count occurrences from the end of each tick. A full tick is recorded
// atomically and the log later discards its oldest entries from the front.
function entryKeys(entries: readonly { tick: number; group: number; kind: string; text: string }[]) {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  for (let j = entries.length - 1; j >= 0; j--) {
    const e = entries[j],
      base = e.tick + ':' + e.group + ':' + e.kind + ':' + e.text;
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    keys[j] = n + ':' + base;
  }
  return keys;
}

function scenarioSignature(sim: BattleSimulation): string {
  const m = sim.mission;
  const gens = m?.spec.generals?.join('|') ?? 'none';
  const kind = m?.spec.kind ?? 'v2';
  const formKey = sim.formations.map((f) => `${f.id}:${f.armyId}`).join(',');
  return `${sim.scenario.id}|${sim.scenario.seed}|${kind}|${gens}|${formKey}`;
}

interface GroupPhysicalBaseline {
  sampledAt: number;
  anchorX: number;
  anchorZ: number;
  centroidX: number;
  centroidZ: number;
  aliveCount: number;
  phase: string;
  engagedCount: number;
  facing: number;
  isRouting: boolean;
}

function captureBaseline(sim: BattleSimulation, groupIndex: number): GroupPhysicalBaseline | null {
  const f = sim.formations[groupIndex];
  if (!f) return null;
  return {
    sampledAt: sim.tick,
    anchorX: f.anchorX,
    anchorZ: f.anchorZ,
    centroidX: f.centroidX,
    centroidZ: f.centroidZ,
    aliveCount: f.aliveCount,
    phase: f.movement?.phase ?? 'waiting',
    engagedCount: f.engagedCount,
    facing: f.facing,
    isRouting: f.isRouting,
  };
}

function detectPhysicalDifference(
  sim: BattleSimulation,
  groupIndex: number,
  sinceTick: number,
  baseline: GroupPhysicalBaseline | null,
): string | null {
  if (sim.tick <= sinceTick) return null;
  const f = sim.formations[groupIndex];
  if (!f || !baseline || sim.tick <= baseline.sampledAt) return null;
  const dxA = f.anchorX - baseline.anchorX;
  const dzA = f.anchorZ - baseline.anchorZ;
  const dxC = f.centroidX - baseline.centroidX;
  const dzC = f.centroidZ - baseline.centroidZ;
  const disp = Math.max(Math.hypot(dxA, dzA), Math.hypot(dxC, dzC));
  const deltaTicks = sim.tick - sinceTick;
  const deltaSec = fmtTimeSec(deltaTicks);
  if (disp >= PHYSICAL_DISPLACEMENT_M) {
    return `Group shifted ${disp.toFixed(1)}m (${deltaSec}s after order)`;
  }
  if (f.engagedCount > 0 && baseline.engagedCount === 0) {
    return `Entered melee contact (${deltaSec}s after order)`;
  }
  if (f.aliveCount < baseline.aliveCount) {
    return `First casualties ${baseline.aliveCount - f.aliveCount} (${deltaSec}s after order)`;
  }
  if (f.isRouting && !baseline.isRouting) {
    return `Started withdrawing (${deltaSec}s after order)`;
  }
  const curPhase = f.movement?.phase ?? 'waiting';
  if (curPhase !== baseline.phase && curPhase !== 'waiting') {
    return `Movement shifted to ${curPhase} (${deltaSec}s after order)`;
  }
  if (Math.abs(f.facing - baseline.facing) >= 0.35) {
    return `Turned facing (${deltaSec}s after order)`;
  }
  return null;
}

export interface ObservedChainRecord {
  key: string;
  side: 0 | 1;
  mode: string;
  sector?: string;
  tick: number;
  slot: number;
  sequenceIndex: number;
  groupIndex: number;
  groupId: string;
  groupName: string;
  task: string;
  post: number;
  accepted: boolean;
  reason: string;
  baseline: GroupPhysicalBaseline | null;
  physicalTick?: number;
  physicalSummary?: string;
}

export interface ObservedRuntimeEntry {
  key: string;
  tick: number;
  group: number;
  groupId: string;
  kind: string;
  text: string;
  sequenceIndex: number;
}

export interface ObservedFieldEvent {
  key: string;
  tick: number;
  group: number;
  groupId: string;
  kind: string;
  text: string;
  sequenceIndex: number;
}

export interface ObservedTapeConfirmation {
  tapeKey: string;
  groupIndex: number;
  tick: number;
  status: 'applied' | 'rejected';
  reason?: string;
  baseline: GroupPhysicalBaseline | null;
  physicalTick?: number;
  physicalSummary?: string;
}

export interface CanceledBranchOrderRecord {
  key: string;
  branchLabel: string;
  divergenceTick: number;
  tick: number;
  sequenceIndex: number;
  side: 0 | 1 | -1;
  groupIndex: number;
  groupId: string;
  groupName: string;
  order: string;
}

/**
 * Bounded, read-only session observer capturing runtime chain orders, runtime entries,
 * delivery outcomes, branch cancellations, and multi-interval (>5s) physical effects
 * before fixed-size simulation buffers roll over. Never mutates BattleSimulation.
 */
export class OrderBookmarkObserver {
  private signature = '';
  private lastObservedDelivered = 0;
  private readonly chainByKey = new Map<string, ObservedChainRecord>();
  private readonly entryByKey = new Map<string, ObservedRuntimeEntry>();
  private readonly fieldByKey = new Map<string, ObservedFieldEvent>();
  private readonly tapeConfirmations = new Map<string, ObservedTapeConfirmation>();
  private readonly canceledByKey = new Map<string, CanceledBranchOrderRecord>();
  private earliestChainTick: number | null = null;
  private earliestEntryTick: number | null = null;
  private evictedChainCount = 0;
  private evictedEntryCount = 0;

  reset(): void {
    this.signature = '';
    this.lastObservedDelivered = 0;
    this.chainByKey.clear();
    this.entryByKey.clear();
    this.fieldByKey.clear();
    this.tapeConfirmations.clear();
    this.canceledByKey.clear();
    this.earliestChainTick = null;
    this.earliestEntryTick = null;
    this.evictedChainCount = 0;
    this.evictedEntryCount = 0;
  }

  private ensureSignature(sim: BattleSimulation): void {
    const sig = scenarioSignature(sim);
    if (this.signature && this.signature !== sig) {
      this.reset();
    }
    this.signature = sig;
  }

  observe(sim: BattleSimulation, _receipts?: readonly CommandReceipt[]): void {
    this.ensureSignature(sim);
    const m = sim.mission;
    if (!m) return;
    const s = m.current;

    // 1. Capture mission runtime entries before capped at 80
    const entrySeqByTick = new Map<number, number>();
    const keys = entryKeys(s.entries);
    for (const [index, e] of s.entries.entries()) {
      const seq = entrySeqByTick.get(e.tick) ?? 0;
      entrySeqByTick.set(e.tick, seq + 1);
      const f = e.group >= 0 ? sim.formations[e.group] : undefined;
      const groupId = f?.id ?? (e.group >= 0 ? `g${e.group}` : 'neutral');
      const key = keys[index];
      if (!this.entryByKey.has(key)) {
        this.entryByKey.set(key, {
          key,
          tick: e.tick,
          group: e.group,
          groupId,
          kind: e.kind,
          text: e.text,
          sequenceIndex: seq,
        });
        while (this.entryByKey.size > MAX_OBSERVER_ENTRIES) {
          const oldest = this.entryByKey.keys().next().value;
          if (!oldest) break;
          const dropped = this.entryByKey.get(oldest);
          this.entryByKey.delete(oldest);
          this.evictedEntryCount++;
          if (dropped) {
            this.earliestEntryTick = Math.max(this.earliestEntryTick ?? 0, dropped.tick + 1);
          }
        }
      }
    }

    // 2. Capture field command history before capped at 48
    if (s.command?.history) {
      const fieldSeqByTick = new Map<number, number>();
      for (const ev of s.command.history) {
        const seq = fieldSeqByTick.get(ev.tick) ?? 0;
        fieldSeqByTick.set(ev.tick, seq + 1);
        const f = ev.group >= 0 ? sim.formations[ev.group] : undefined;
        const groupId = f?.id ?? `g${ev.group}`;
        const key = `${ev.tick}:${groupId}:${ev.kind}:${ev.text}`;
        if (!this.fieldByKey.has(key)) {
          this.fieldByKey.set(key, {
            key,
            tick: ev.tick,
            group: ev.group,
            groupId,
            kind: ev.kind,
            text: ev.text,
            sequenceIndex: seq,
          });
          while (this.fieldByKey.size > MAX_OBSERVER_FIELD_EVENTS) {
            const oldest = this.fieldByKey.keys().next().value;
            if (!oldest) break;
            this.fieldByKey.delete(oldest);
          }
        }
      }
    }

    // 3. Capture trained-team / general chain orders before capped at 12
    const sides = s.generalDecision?.sides;
    if (sides) {
      for (const side of [0, 1] as const) {
        const mem = sides[side];
        const lastOrders = mem?.chain?.lastOrders;
        if (!lastOrders?.length) continue;
        const seqByTick = new Map<number, number>();
        for (const rec of lastOrders) {
          const seq = seqByTick.get(rec.tick) ?? 0;
          seqByTick.set(rec.tick, seq + 1);
          const key = `${side}:${rec.tick}:${rec.slot}:${rec.groupId}:${rec.task}:${rec.post}:${rec.accepted}`;
          if (!this.chainByKey.has(key)) {
            this.chainByKey.set(key, {
              key,
              side,
              mode: mem.mode,
              sector: sectorName(sim, side, rec.slot),
              tick: rec.tick,
              slot: rec.slot,
              sequenceIndex: seq,
              groupIndex: rec.groupIndex,
              groupId: rec.groupId,
              groupName: rec.name,
              task: rec.task,
              post: rec.post,
              accepted: rec.accepted,
              reason: rec.reason,
              baseline: captureBaseline(sim, rec.groupIndex),
            });
            while (this.chainByKey.size > MAX_OBSERVER_CHAIN) {
              const oldest = this.chainByKey.keys().next().value;
              if (!oldest) break;
              const dropped = this.chainByKey.get(oldest);
              this.chainByKey.delete(oldest);
              this.evictedChainCount++;
              if (dropped) {
                this.earliestChainTick = Math.max(this.earliestChainTick ?? 0, dropped.tick + 1);
              }
            }
          }
        }
      }
    }

    // The delivery count is an index, not a successful outcome.
    const tape = m.spec.orders;
    if (s.delivered > this.lastObservedDelivered) {
      const matches = deliveries(tape, this.entryByKey.values());
      const seqAtTick = new Map<number, number>();
      for (let i = 0; i < s.delivered && i < tape.length; i++) {
        const ord = tape[i];
        const seq = seqAtTick.get(ord.tick) ?? 0;
        seqAtTick.set(ord.tick, seq + 1);
        if (i < this.lastObservedDelivered) continue;
        const tapeKey = ord.tick + ':seq' + seq + ':' + ord.group + ':' + ord.order;
        const e = matches.get(i);
        if (!e || this.tapeConfirmations.has(tapeKey)) continue;
        this.tapeConfirmations.set(tapeKey, {
          tapeKey,
          groupIndex: e.group,
          tick: ord.tick,
          status: e.kind === 'reject' ? 'rejected' : 'applied',
          ...(e.kind === 'reject' ? { reason: e.text } : {}),
          baseline: captureBaseline(sim, e.group),
        });
        if (this.tapeConfirmations.size > MAX_OBSERVER_TAPE) {
          const oldest = this.tapeConfirmations.keys().next().value;
          if (oldest) this.tapeConfirmations.delete(oldest);
        }
      }
    }
    this.lastObservedDelivered = s.delivered;

    // 5. Track first physical difference on observed orders (> 5s later included!)
    for (const chainRec of this.chainByKey.values()) {
      if (!chainRec.accepted || chainRec.physicalTick !== undefined) continue;
      if (sim.tick <= chainRec.tick) continue;
      if (chainRec.baseline && chainRec.baseline.sampledAt > sim.tick)
        chainRec.baseline = captureBaseline(sim, chainRec.groupIndex);
      const summary = detectPhysicalDifference(sim, chainRec.groupIndex, chainRec.tick, chainRec.baseline);
      if (summary) {
        chainRec.physicalTick = sim.tick;
        chainRec.physicalSummary = summary;
        continue;
      }
      // Also check field 'act' / 'effect' events after chain order tick
      for (const fe of this.fieldByKey.values()) {
        if (
          fe.tick > chainRec.tick &&
          fe.tick <= sim.tick &&
          fe.group === chainRec.groupIndex &&
          (fe.kind === 'act' || fe.kind === 'effect')
        ) {
          chainRec.physicalTick = fe.tick;
          chainRec.physicalSummary = `${fe.text} (${fmtTimeSec(fe.tick - chainRec.tick)}s after order)`;
          break;
        }
      }
    }

    for (const conf of this.tapeConfirmations.values()) {
      if (conf.status !== 'applied' || conf.physicalTick !== undefined) continue;
      if (sim.tick <= conf.tick) continue;
      if (conf.baseline && conf.baseline.sampledAt > sim.tick)
        conf.baseline = captureBaseline(sim, conf.groupIndex);
      const summary = detectPhysicalDifference(sim, conf.groupIndex, conf.tick, conf.baseline);
      if (summary) {
        conf.physicalTick = sim.tick;
        conf.physicalSummary = summary;
      }
    }
  }

  recordBranchCancellation(
    divergenceTick: number,
    previousOrders: readonly { tick: number; group: string; order: string }[],
    branchLabel: string,
    sim?: BattleSimulation,
  ): void {
    if (sim) this.ensureSignature(sim);
    const seqAtTick = new Map<number, number>();
    for (const ord of previousOrders) {
      const seq = seqAtTick.get(ord.tick) ?? 0;
      seqAtTick.set(ord.tick, seq + 1);
      // branchHere retains every order delivered through the selected tick.
      if (ord.tick <= divergenceTick) continue;
      const f = sim ? groupByIdOrIndex(sim, ord.group) : undefined;
      const side: 0 | 1 | -1 = f ? (f.armyId === 0 ? 0 : 1) : -1;
      const key = `${branchLabel}:${divergenceTick}:${ord.tick}:seq${seq}:${ord.group}:${ord.order}`;
      if (!this.canceledByKey.has(key)) {
        this.canceledByKey.set(key, {
          key,
          branchLabel,
          divergenceTick,
          tick: ord.tick,
          sequenceIndex: seq,
          side,
          groupIndex: f ? f.index : -1,
          groupId: ord.group,
          groupName: f ? f.name : ord.group,
          order: ord.order,
        });
        while (this.canceledByKey.size > MAX_OBSERVER_CANCELED) {
          const oldest = this.canceledByKey.keys().next().value;
          if (!oldest) break;
          this.canceledByKey.delete(oldest);
        }
      }
    }
    // Prune active observations strictly past divergenceTick on abandoned timeline
    for (const [k, rec] of this.chainByKey) {
      if (rec.tick > divergenceTick) this.chainByKey.delete(k);
      else if (rec.physicalTick !== undefined && rec.physicalTick > divergenceTick) {
        delete rec.physicalTick;
        delete rec.physicalSummary;
      }
    }
    for (const [k, rec] of this.entryByKey) {
      if (rec.tick > divergenceTick) this.entryByKey.delete(k);
    }
    for (const [k, rec] of this.fieldByKey) {
      if (rec.tick > divergenceTick) this.fieldByKey.delete(k);
    }
    for (const [k, rec] of this.tapeConfirmations) {
      if (rec.tick > divergenceTick) this.tapeConfirmations.delete(k);
      else if (rec.physicalTick !== undefined && rec.physicalTick > divergenceTick) {
        delete rec.physicalTick;
        delete rec.physicalSummary;
      }
    }
    this.lastObservedDelivered = previousOrders.filter((o) => o.tick <= divergenceTick).length;
  }

  getChainRecords(): readonly ObservedChainRecord[] {
    return Array.from(this.chainByKey.values());
  }

  getEntries(): readonly ObservedRuntimeEntry[] {
    return Array.from(this.entryByKey.values());
  }

  getFieldEvents(): readonly ObservedFieldEvent[] {
    return Array.from(this.fieldByKey.values());
  }

  getTapeConfirmation(tapeKey: string): ObservedTapeConfirmation | undefined {
    return this.tapeConfirmations.get(tapeKey);
  }

  getCanceledBranchOrders(): readonly CanceledBranchOrderRecord[] {
    return Array.from(this.canceledByKey.values());
  }

  getEvictionInfo() {
    return {
      evictedChainCount: this.evictedChainCount,
      earliestChainTick: this.earliestChainTick,
      evictedEntryCount: this.evictedEntryCount,
      earliestEntryTick: this.earliestEntryTick,
    };
  }
}

function buildWindowAvailability(
  targetTick: number,
  window: { firstTick: number; lastTick: number; currentTick: number; resultTick: number | null },
): {
  availability: OrderReplayAvailability;
  beforeTick: number | null;
  eventTick: number | null;
  afterTick: number | null;
  unavailableMoments: UnavailableMoment[];
} {
  const unavailableMoments: UnavailableMoment[] = [];

  const checkTick = (t: number): { ok: boolean; reason?: string; avail?: OrderReplayAvailability } => {
    if (t < 0) {
      return { ok: false, reason: 'No tick exists before tick 0.', avail: 'evicted-before-window' };
    }
    if (t < window.firstTick) {
      return {
        ok: false,
        reason: `Tick ${t} was evicted (retained replay starts at tick ${window.firstTick}).`,
        avail: 'evicted-before-window',
      };
    }
    if (window.resultTick !== null && t > window.resultTick && t > window.lastTick) {
      return {
        ok: false,
        reason: `Tick ${t} is beyond match result at tick ${window.resultTick}.`,
        avail: 'beyond-result',
      };
    }
    if (t > window.lastTick) {
      return {
        ok: false,
        reason: `Tick ${t} is ahead of current playhead tick ${window.lastTick}.`,
        avail: 'beyond-current-tick',
      };
    }
    return { ok: true };
  };

  const eventCheck = checkTick(targetTick);
  const beforeCheck = checkTick(targetTick - 1);
  const afterCheck = checkTick(targetTick + 1);

  if (!beforeCheck.ok && beforeCheck.reason) {
    unavailableMoments.push({
      moment: 'before',
      tick: Math.max(0, targetTick - 1),
      reason: beforeCheck.reason,
    });
  }
  if (!eventCheck.ok && eventCheck.reason) {
    unavailableMoments.push({
      moment: 'event',
      tick: targetTick,
      reason: eventCheck.reason,
    });
  }
  if (!afterCheck.ok && afterCheck.reason) {
    unavailableMoments.push({
      moment: 'after',
      tick: targetTick + 1,
      reason: afterCheck.reason,
    });
  }

  return {
    availability: eventCheck.ok ? 'available' : (eventCheck.avail ?? 'evicted-before-window'),
    beforeTick: beforeCheck.ok ? targetTick - 1 : null,
    eventTick: eventCheck.ok ? targetTick : null,
    afterTick: afterCheck.ok ? targetTick + 1 : null,
    unavailableMoments,
  };
}

function emptyCounts(): OrderBookmarkCounts {
  return {
    scheduled: 0,
    applied: 0,
    'canceled-by-branch': 0,
    rejected: 0,
    'tape-only': 0,
    'unavailable-history': 0,
    total: 0,
    unavailableMoments: 0,
  };
}

function countBookmarks(bookmarks: readonly OrderBookmark[]): OrderBookmarkCounts {
  const counts = emptyCounts();
  counts.total = bookmarks.length;
  for (const b of bookmarks) {
    counts[b.status]++;
    if (b.unavailableMoments.length > 0 || !b.historyAvailable) {
      counts.unavailableMoments++;
    }
  }
  return counts;
}

export function buildOrderBookmarks(opts: OrderBookmarkBuildOptions): OrderBookmarkCollection {
  const { sim, visibleSide = 'all', receipts = [], branches = [], observer } = opts;
  const maxBookmarks = Math.max(0, Math.floor(opts.maxBookmarks ?? DEFAULT_MAX_ORDER_BOOKMARKS));
  const fallbackHistory = (
    sim as { historyStats?: { first: number; last: number; checkpoints: number; bytes?: number } }
  ).historyStats ?? {
    first: 0,
    last: sim.tick,
    checkpoints: 1,
  };
  const hist = opts.history ?? fallbackHistory;
  const resultTick =
    opts.resultTick !== undefined ? opts.resultTick : sim.winnerArmyId >= 0 ? sim.tick : null;
  const window = {
    firstTick: Math.max(0, hist.first),
    lastTick: Math.max(hist.first, hist.last),
    currentTick: sim.tick,
    resultTick,
  };

  const m = sim.mission;
  if (!m) {
    return {
      bookmarks: [],
      saveNotice: 'Legacy V2.1 scenario — no mission order tape or command chain history.',
      supportsCommands: false,
      supportsChain: false,
      counts: emptyCounts(),
      window,
      visibleSide,
    };
  }

  const town = m.spec.kind === 'occupation';
  const deathmatch = m.spec.kind === 'deathmatch';
  const s = m.current;
  const supportsChain = Boolean(
    m.spec.engine === 'command-v1' || s.generalDecision?.sides?.some((sd) => Boolean(sd?.chain)),
  );
  const saveNotice =
    m.spec.engine !== 'command-v1' && !supportsChain
      ? 'Pre-chain V3 scenario — dated order tape only; no general or commander chain.'
      : undefined;

  const bookmarks: OrderBookmark[] = [];
  const consumedReceipts = new Set<number>();
  const consumedEntryKeys = new Set<string>();

  // Gather combined runtime entries (observer buffer + current mission entries) preserving FIFO order
  const runtimeEntries: Array<{
    key: string;
    tick: number;
    group: number;
    groupId: string;
    kind: string;
    text: string;
    seq: number;
  }> = [];
  const entrySeen = new Set<string>();
  if (observer) {
    for (const oe of observer.getEntries()) {
      entrySeen.add(oe.key);
      runtimeEntries.push({
        key: oe.key,
        tick: oe.tick,
        group: oe.group,
        groupId: oe.groupId,
        kind: oe.kind,
        text: oe.text,
        seq: oe.sequenceIndex,
      });
    }
  }
  const curEntrySeq = new Map<number, number>();
  const keys = entryKeys(s.entries);
  for (const [index, e] of s.entries.entries()) {
    const seq = curEntrySeq.get(e.tick) ?? 0;
    curEntrySeq.set(e.tick, seq + 1);
    const f = e.group >= 0 ? sim.formations[e.group] : undefined;
    const groupId = f?.id ?? (e.group >= 0 ? `g${e.group}` : 'neutral');
    const key = keys[index];
    if (!entrySeen.has(key)) {
      entrySeen.add(key);
      runtimeEntries.push({
        key,
        tick: e.tick,
        group: e.group,
        groupId,
        kind: e.kind,
        text: e.text,
        seq,
      });
    }
  }
  const runtimeLogWindowStart =
    runtimeEntries.length > 0 ? Math.min(...runtimeEntries.map((e) => e.tick)) : null;
  const runtimeLogMayHaveEvictedEarly =
    s.entries.length >= 80 || (observer?.getEvictionInfo().evictedEntryCount ?? 0) > 0;

  // Compute global per-tick FIFO sequenceIndex BEFORE visibility filtering for stable IDs
  const tapeSeqAtTick = new Map<number, number>();
  const tapeEntriesWithSeq = m.spec.orders.map((ord, idx) => {
    const seq = tapeSeqAtTick.get(ord.tick) ?? 0;
    tapeSeqAtTick.set(ord.tick, seq + 1);
    return { ord, idx, seq };
  });

  const matches = deliveries(m.spec.orders, runtimeEntries);
  const dispatchTime = new Map<string, number>();
  // 1. Authoritative accepted tape (mission.spec.orders)
  for (const { ord, idx, seq } of tapeEntriesWithSeq) {
    const f = groupByIdOrIndex(sim, ord.group);
    const side: 0 | 1 | -1 = f ? (f.armyId === 0 ? 0 : 1) : -1;
    if (!sideAllowed(side, visibleSide)) continue;

    const groupIndex = f ? f.index : -1;
    const groupName = f ? f.name : ord.group;
    const tapeKey = `${ord.tick}:seq${seq}:${ord.group}:${ord.order}`;
    const orderLabel = formatHumanOrderName(ord.order, { town, deathmatch });

    const plan = idx < s.delivered && isReinforcement(ord.order)
      ? s.reinforcements?.find(r => r.source === idx && r.unit === groupIndex && r.at <= sim.tick)
      : undefined;
    const matchedEntry = matches.get(idx);
    if (matchedEntry) consumedEntryKeys.add(matchedEntry.key);
    // Match 1-to-1 FIFO receipt if present
    let matchedReceiptIdx = -1;
    for (let rIdx = 0; rIdx < receipts.length; rIdx++) {
      if (consumedReceipts.has(rIdx)) continue;
      const r = receipts[rIdx];
      if (
        r.groupId === ord.group &&
        r.order === ord.order &&
        r.effectiveTick === ord.tick &&
        (r.status !== 'rejected' || matchedEntry?.kind === 'reject' || plan?.status === 'refused' || plan?.status === 'expired')
      ) {
        matchedReceiptIdx = rIdx;
        consumedReceipts.add(rIdx);
        break;
      }
    }
    const matchedReceipt = matchedReceiptIdx >= 0 ? receipts[matchedReceiptIdx] : undefined;

    const obsConf = observer?.getTapeConfirmation(tapeKey);
    const winAvail = buildWindowAvailability(ord.tick, window);

    let status: OrderBookmarkStatus;
    let statusLabel: string;
    let tapeOnly = false;
    let sourceDetail: string;
    let reason: string | undefined;

    const rejectedByEntry = matchedEntry?.kind === 'reject';
    const rejectedByReceipt = matchedReceipt?.status === 'rejected';
    const rejectedByObs = obsConf?.status === 'rejected';

    if (plan && f) {
      const pending = plan.status === 'waiting' || plan.status === 'called';
      status = pending ? 'scheduled' : plan.sent || plan.status === 'covered' ? 'applied' : 'rejected';
      statusLabel = {
        waiting: 'Waiting for losses', called: 'Help requested', sent: 'Sent',
        arrived: plan.signal && plan.at === plan.signal.tick + 1 ? 'In place on first count' : 'Half arrived',
        covered: 'Already there', refused: 'Unavailable', interrupted: 'Interrupted', cancelled: 'Cancelled',
        expired: 'Battle ended',
      }[plan.status];
      sourceDetail = describeCall(sim, f.armyId, plan);
    } else if (idx < s.delivered && (rejectedByEntry || rejectedByReceipt || rejectedByObs)) {
      status = 'rejected';
      statusLabel = 'Rejected';
      reason =
        matchedReceipt?.reason ??
        (rejectedByEntry ? matchedEntry.text : undefined) ??
        obsConf?.reason ??
        'Group unable to accept that order';
      sourceDetail = matchedReceipt
        ? `Player and battle records (order #${seq + 1} at tick ${ord.tick})`
        : `Battle log confirmed rejection (order #${seq + 1} at tick ${ord.tick})`;
    } else if (idx >= s.delivered) {
      status = 'scheduled';
      tapeOnly = true;
      if (resultTick !== null && (ord.tick > resultTick || sim.winnerArmyId >= 0)) {
        winAvail.availability = 'beyond-result';
        statusLabel = 'Scheduled (beyond match result)';
        sourceDetail = `Order record (order #${seq + 1} · tick ${ord.tick}, match ended at tick ${resultTick})`;
        if (!winAvail.unavailableMoments.some((u) => u.moment === 'event')) {
          winAvail.unavailableMoments.push({
            moment: 'event',
            tick: ord.tick,
            reason: `Scheduled for tick ${ord.tick} after match result at tick ${resultTick} — never delivered`,
          });
        }
      } else {
        statusLabel = 'Scheduled';
        sourceDetail =
          sim.tick >= ord.tick
            ? `Order record (order #${seq + 1} at tick ${ord.tick} · pending delivery)`
            : `Order record (order #${seq + 1} queued for tick ${ord.tick})`;
      }
    } else {
      // Delivered index < s.delivered and not rejected
      const hasRuntimeConfirmation =
        matchedReceipt?.status === 'accepted' ||
        matchedReceipt?.status === 'achieved' ||
        Boolean(matchedEntry && matchedEntry.kind !== 'reject') ||
        obsConf?.status === 'applied';

      if (hasRuntimeConfirmation) {
        status = 'applied';
        statusLabel =
          winAvail.availability === 'evicted-before-window' ? 'Applied · Replay unavailable' : 'Applied';
        sourceDetail = matchedEntry
          ? `Confirmed in battle log (order #${seq + 1} at tick ${ord.tick})`
          : obsConf
            ? `Confirmed during play (order #${seq + 1} at tick ${ord.tick})`
            : `Confirmed by player log (order #${seq + 1} at tick ${ord.tick})`;
      } else {
        tapeOnly = true;
        if (winAvail.availability === 'evicted-before-window') {
          status = 'unavailable-history';
          statusLabel = 'Unconfirmed · History unavailable';
          sourceDetail = `Order record (order #${seq + 1} at tick ${ord.tick} · replay starts at tick ${window.firstTick})`;
        } else {
          status = 'tape-only';
          statusLabel = 'Unconfirmed';
          const logNote =
            runtimeLogMayHaveEvictedEarly &&
            runtimeLogWindowStart !== null &&
            ord.tick < runtimeLogWindowStart
              ? `earliest log entry at tick ${runtimeLogWindowStart}`
              : 'no confirmation in this save';
          sourceDetail = `Order record (order #${seq + 1} at tick ${ord.tick} · ${logNote})`;
          if (winAvail.unavailableMoments.every((u) => u.moment !== 'physical')) {
            winAvail.unavailableMoments.push({
              moment: 'physical',
              tick: ord.tick,
              reason: `Unconfirmed · ${logNote}`,
            });
          }
        }
      }
    }

    // Use the observed arrival threshold. An assignment or normal movement
    // under the commander while waiting is not evidence of reinforcement.
    const laterArrival = plan?.status === 'arrived' && plan.signal && plan.at > plan.signal.tick + 1;
    const physicalTick = laterArrival ? plan.at : plan ? undefined : obsConf?.physicalTick;
    const physicalSummary = laterArrival
      ? plan.inside + ' of ' + plan.sent + ' at the post'
      : plan ? undefined : obsConf?.physicalSummary;
    if (physicalTick !== undefined && physicalTick < window.firstTick) {
      winAvail.unavailableMoments.push({
        moment: 'physical',
        tick: physicalTick,
        reason: `First physical shift at tick ${physicalTick} was evicted before tick ${window.firstTick}`,
      });
    }

    const id = `ord:tape:${ord.tick}:seq${seq}:${side}:${ord.group}:${ord.order}`;
    if (plan?.sent && plan.signal) dispatchTime.set(id, plan.signal.tick + 1);
    const issuedTick = matchedReceipt?.issuedTick ?? Math.max(0, ord.tick - 1);
    const summaryParts = [orderLabel, statusLabel];
    if (reason) summaryParts.push(reason);
    if (physicalSummary) summaryParts.push(physicalSummary);

    bookmarks.push({
      id,
      sequenceIndex: seq,
      tick: ord.tick,
      timeSec: fmtTimeSec(ord.tick),
      issuedTick,
      side,
      sideLabel: sideLabelFor(side),
      groupIndex,
      groupId: ord.group,
      groupName,
      orderCode: ord.order,
      orderLabel,
      issuerLabel: 'Player command',
      source: 'tape',
      sourceLabel: SOURCE_LABELS.tape,
      sourceDetail,
      status,
      statusLabel,
      tapeOnly,
      reason,
      physicalTick,
      physicalSummary,
      availability: winAvail.availability,
      historyAvailable: winAvail.eventTick !== null,
      beforeTick: winAvail.beforeTick,
      eventTick: winAvail.eventTick,
      afterTick: winAvail.afterTick,
      unavailableMoments: winAvail.unavailableMoments,
      summary: summaryParts.join(' · '),
    });
  }

  // 2. Trained team & commander chain orders (chain.lastOrders + live observer buffer)
  const chainMap = new Map<string, ObservedChainRecord>();
  if (observer) {
    for (const r of observer.getChainRecords()) {
      chainMap.set(r.key, r);
    }
  }
  const genSides = s.generalDecision?.sides;
  if (genSides) {
    for (const side of [0, 1] as const) {
      const mem = genSides[side];
      const lastOrders = mem?.chain?.lastOrders;
      if (!lastOrders?.length) continue;
      const seqByTick = new Map<number, number>();
      for (const r of lastOrders) {
        const seq = seqByTick.get(r.tick) ?? 0;
        seqByTick.set(r.tick, seq + 1);
        const key = `${side}:${r.tick}:${r.slot}:${r.groupId}:${r.task}:${r.post}:${r.accepted}`;
        if (!chainMap.has(key)) {
          chainMap.set(key, {
            key,
            side,
            mode: mem.mode,
            tick: r.tick,
            slot: r.slot,
            sequenceIndex: seq,
            groupIndex: r.groupIndex,
            groupId: r.groupId,
            groupName: r.name,
            task: r.task,
            post: r.post,
            accepted: r.accepted,
            reason: r.reason,
            baseline: null,
          });
        }
      }
    }
  }

  // Sort chain records by (tick, side, sequenceIndex, slot) so deterministic order holds
  const chainList = Array.from(chainMap.values()).sort(
    (a, b) => a.tick - b.tick || a.side - b.side || a.sequenceIndex - b.sequenceIndex || a.slot - b.slot,
  );
  // Compute clean sequence index per (side, tick) on combined chain list
  const chainSeqAtSideTick = new Map<string, number>();
  for (const rec of chainList) {
    const k = `${rec.side}:${rec.tick}`;
    const seq = chainSeqAtSideTick.get(k) ?? 0;
    chainSeqAtSideTick.set(k, seq + 1);
    if (!sideAllowed(rec.side, visibleSide)) continue;

    const f = groupByIdOrIndex(sim, rec.groupId, rec.groupIndex);
    const groupIndex = f ? f.index : rec.groupIndex;
    const groupName = f ? f.name : rec.groupName;
    const orderLabel = formatHumanOrderName(rec.task, { town, deathmatch });
    // Seeking before the first review removes generalDecision. The retained
    // bookmark can still describe the command that was observed later.
    const secName =
      rec.sector ??
      (genSides?.[rec.side]?.chain ? sectorName(sim, rec.side, rec.slot) : 'Commander ' + (rec.slot + 1));
    const teamLabel = chainLabel(rec.mode);
    const issuerLabel = `${teamLabel} · ${secName}`;

    const winAvail = buildWindowAvailability(rec.tick, window);
    // Check field events after rec.tick for physical response if observer didn't already have it
    let physicalTick = rec.physicalTick;
    let physicalSummary = rec.physicalSummary;
    if (rec.accepted && physicalTick === undefined && s.command?.history) {
      const actEv = s.command.history.find(
        (ev) => ev.tick > rec.tick && ev.group === groupIndex && (ev.kind === 'act' || ev.kind === 'effect'),
      );
      if (actEv) {
        physicalTick = actEv.tick;
        physicalSummary = `${actEv.text} (${fmtTimeSec(actEv.tick - rec.tick)}s after order)`;
      }
    }
    if (physicalTick !== undefined && physicalTick < window.firstTick) {
      winAvail.unavailableMoments.push({
        moment: 'physical',
        tick: physicalTick,
        reason: `First physical shift at tick ${physicalTick} was evicted before tick ${window.firstTick}`,
      });
    }

    const status: OrderBookmarkStatus = rec.accepted ? 'applied' : 'rejected';
    const statusLabel = !rec.accepted
      ? 'Rejected'
      : winAvail.availability === 'evicted-before-window'
        ? 'Applied · Replay unavailable'
        : 'Applied';

    const sourceDetail = `${issuerLabel} · ${fmtTimeSec(rec.tick)}s (tick ${rec.tick})`;
    const id = `ord:chain:${rec.tick}:seq${seq}:${rec.side}:${rec.groupId}:${rec.task}`;
    const summaryParts = [orderLabel, statusLabel];
    if (rec.reason) summaryParts.push(rec.reason);
    if (physicalSummary) summaryParts.push(physicalSummary);

    bookmarks.push({
      id,
      sequenceIndex: seq,
      tick: rec.tick,
      timeSec: fmtTimeSec(rec.tick),
      issuedTick: rec.tick,
      side: rec.side,
      sideLabel: sideLabelFor(rec.side),
      groupIndex,
      groupId: rec.groupId,
      groupName,
      orderCode: rec.task,
      orderLabel,
      issuerLabel,
      source: 'chain',
      sourceLabel: isNeonTeam(rec.mode) ? neonTeamLabels[rec.mode] : rec.mode === 'neural-v2' ? 'Trained team' : SOURCE_LABELS.chain,
      sourceDetail,
      status,
      statusLabel,
      tapeOnly: false,
      reason: rec.accepted ? undefined : rec.reason || 'Commander did not accept task',
      physicalTick,
      physicalSummary,
      availability: winAvail.availability,
      historyAvailable: winAvail.eventTick !== null,
      beforeTick: winAvail.beforeTick,
      eventTick: winAvail.eventTick,
      afterTick: winAvail.afterTick,
      unavailableMoments: winAvail.unavailableMoments,
      summary: summaryParts.join(' · '),
    });
  }

  // 3. Session receipts not backed by a tape entry (especially rejected or superseded player commands)
  const receiptSeqAtTick = new Map<number, number>();
  for (let rIdx = 0; rIdx < receipts.length; rIdx++) {
    const r = receipts[rIdx];
    const rTick = r.status === 'rejected' ? r.issuedTick : r.effectiveTick;
    const seq = receiptSeqAtTick.get(rTick) ?? 0;
    receiptSeqAtTick.set(rTick, seq + 1);
    if (consumedReceipts.has(rIdx)) continue;
    if (r.status !== 'rejected' && r.status !== 'superseded') continue;

    const f = groupByIdOrIndex(sim, r.groupId, r.groupIndex);
    const side: 0 | 1 | -1 = f ? (f.armyId === 0 ? 0 : 1) : -1;
    if (!sideAllowed(side, visibleSide)) continue;

    const orderLabel = formatHumanOrderName(r.order, { town, deathmatch });
    const winAvail = buildWindowAvailability(rTick, window);
    const status: OrderBookmarkStatus = r.status === 'rejected' ? 'rejected' : 'canceled-by-branch';
    const statusLabel = r.status === 'rejected' ? 'Rejected' : 'Superseded';
    const id = `ord:receipt:${rTick}:seq${seq}:${side}:${r.groupId}:${r.order}`;

    bookmarks.push({
      id,
      sequenceIndex: seq,
      tick: rTick,
      timeSec: fmtTimeSec(rTick),
      issuedTick: r.issuedTick,
      side,
      sideLabel: sideLabelFor(side),
      groupIndex: f ? f.index : r.groupIndex,
      groupId: r.groupId,
      groupName: f ? f.name : r.groupName,
      orderCode: r.order,
      orderLabel,
      issuerLabel: 'Player command',
      source: 'receipt',
      sourceLabel: SOURCE_LABELS.receipt,
      sourceDetail: `Player order #${r.id} (issued tick ${r.issuedTick})`,
      status,
      statusLabel,
      tapeOnly: false,
      reason:
        r.reason || (r.status === 'rejected' ? 'Rejected at command queue' : 'Superseded before delivery'),
      availability: winAvail.availability,
      historyAvailable: winAvail.eventTick !== null,
      beforeTick: winAvail.beforeTick,
      eventTick: winAvail.eventTick,
      afterTick: winAvail.afterTick,
      unavailableMoments: winAvail.unavailableMoments,
      summary: `${orderLabel} · ${statusLabel}${r.reason ? ` · ${r.reason}` : ''}`,
    });
  }

  // 4. Orders canceled by branching (ArchivedBranch[] and observer branch capture)
  const canceledSeen = new Set<string>();
  const addCanceled = (rec: {
    branchLabel: string;
    divergenceTick: number;
    tick: number;
    seq: number;
    side: 0 | 1 | -1;
    groupIndex: number;
    groupId: string;
    groupName: string;
    order: string;
  }) => {
    if (!sideAllowed(rec.side, visibleSide)) return;
    const dedupe = `${rec.divergenceTick}:${rec.tick}:${rec.seq}:${rec.groupId}:${rec.order}`;
    if (canceledSeen.has(dedupe)) return;
    canceledSeen.add(dedupe);

    const orderLabel = formatHumanOrderName(rec.order, { town, deathmatch });
    const winAvail = buildWindowAvailability(rec.tick, window);
    const branchNote = `Canceled by ${rec.branchLabel} branch at tick ${rec.divergenceTick} (${fmtTimeSec(rec.divergenceTick)}s)`;
    if (!winAvail.unavailableMoments.some((u) => u.moment === 'event')) {
      winAvail.unavailableMoments.push({
        moment: 'event',
        tick: rec.tick,
        reason: `${branchNote}; scheduled tick ${rec.tick} did not run on active branch`,
      });
    }
    // Check if the fork tick itself can be scrubbed to
    const forkAvailable = rec.divergenceTick >= window.firstTick && rec.divergenceTick <= window.lastTick;

    bookmarks.push({
      id: `ord:branch:${rec.divergenceTick}:${rec.tick}:seq${rec.seq}:${rec.side}:${rec.groupId}:${rec.order}`,
      sequenceIndex: rec.seq,
      tick: rec.tick,
      timeSec: fmtTimeSec(rec.tick),
      issuedTick: Math.max(0, rec.tick - 1),
      side: rec.side,
      sideLabel: sideLabelFor(rec.side),
      groupIndex: rec.groupIndex,
      groupId: rec.groupId,
      groupName: rec.groupName,
      orderCode: rec.order,
      orderLabel,
      issuerLabel: `Branched · ${rec.branchLabel}`,
      source: 'branch',
      sourceLabel: SOURCE_LABELS.branch,
      sourceDetail: branchNote,
      status: 'canceled-by-branch',
      statusLabel: 'Canceled by branch',
      tapeOnly: false,
      canceledAtTick: rec.divergenceTick,
      reason: branchNote,
      availability: forkAvailable ? winAvail.availability : 'evicted-before-window',
      historyAvailable: forkAvailable,
      beforeTick:
        rec.divergenceTick - 1 >= window.firstTick && rec.divergenceTick - 1 <= window.lastTick
          ? rec.divergenceTick - 1
          : null,
      eventTick: forkAvailable ? rec.divergenceTick : null,
      afterTick:
        rec.divergenceTick + 1 >= window.firstTick && rec.divergenceTick + 1 <= window.lastTick
          ? rec.divergenceTick + 1
          : null,
      unavailableMoments: winAvail.unavailableMoments,
      summary: `${orderLabel} · Canceled by branch · Fork at tick ${rec.divergenceTick}`,
    });
  };

  if (observer) {
    for (const c of observer.getCanceledBranchOrders()) {
      addCanceled({
        branchLabel: c.branchLabel,
        divergenceTick: c.divergenceTick,
        tick: c.tick,
        seq: c.sequenceIndex,
        side: c.side,
        groupIndex: c.groupIndex,
        groupId: c.groupId,
        groupName: c.groupName,
        order: c.order,
      });
    }
  }
  for (const br of branches) {
    const seqByTick = new Map<number, number>();
    for (const ord of br.orders) {
      const seq = seqByTick.get(ord.tick) ?? 0;
      seqByTick.set(ord.tick, seq + 1);
      if (ord.tick <= br.divergenceTick) continue;
      const stillOnActiveTape = m.spec.orders.some(
        (cur) => cur.tick === ord.tick && cur.group === ord.group && cur.order === ord.order,
      );
      if (stillOnActiveTape) continue;
      const f = groupByIdOrIndex(sim, ord.group);
      const side: 0 | 1 | -1 = f ? (f.armyId === 0 ? 0 : 1) : -1;
      addCanceled({
        branchLabel: br.label,
        divergenceTick: br.divergenceTick,
        tick: ord.tick,
        seq,
        side,
        groupIndex: f ? f.index : -1,
        groupId: ord.group,
        groupName: f ? f.name : ord.group,
        order: ord.order,
      });
    }
  }

  // 5. Unmatched runtime 'reject' or field 'plan' / 'revision' / 'setback' not backed by tape or chain
  for (const re of runtimeEntries) {
    if (consumedEntryKeys.has(re.key)) continue;
    if (re.kind !== 'reject' && re.kind !== 'reserve') continue;
    const f = re.group >= 0 ? sim.formations[re.group] : undefined;
    const side: 0 | 1 | -1 = f ? (f.armyId === 0 ? 0 : 1) : -1;
    if (!sideAllowed(side, visibleSide)) continue;

    const winAvail = buildWindowAvailability(re.tick, window);
    const isReject = re.kind === 'reject';
    const status: OrderBookmarkStatus = isReject ? 'rejected' : 'applied';
    bookmarks.push({
      id: `ord:runtime-entry:${re.tick}:seq${re.seq}:${side}:${re.groupId}:${re.kind}`,
      sequenceIndex: re.seq,
      tick: re.tick,
      timeSec: fmtTimeSec(re.tick),
      issuedTick: re.tick,
      side,
      sideLabel: sideLabelFor(side),
      groupIndex: f ? f.index : re.group,
      groupId: re.groupId,
      groupName: f ? f.name : 'Mission',
      orderCode: re.kind,
      orderLabel: isReject ? 'Order rejected' : 'Reserve release',
      issuerLabel: 'Battle log',
      source: 'runtime-entry',
      sourceLabel: SOURCE_LABELS['runtime-entry'],
      sourceDetail: `Battle log entry at tick ${re.tick}`,
      status,
      statusLabel: isReject ? 'Rejected' : 'Applied',
      tapeOnly: false,
      reason: isReject ? re.text : undefined,
      availability: winAvail.availability,
      historyAvailable: winAvail.eventTick !== null,
      beforeTick: winAvail.beforeTick,
      eventTick: winAvail.eventTick,
      afterTick: winAvail.afterTick,
      unavailableMoments: winAvail.unavailableMoments,
      summary: re.text,
    });
  }

  // A group can receive multiple commands before the next rendered frame.
  // A later movement belongs only to the most recent confirmed assignment.
  // End that observation window before clipping history for display.
  // A standing order is recorded when requested, but it only takes
  // control on dispatch. Earlier commander actions belong to that commander.
  const activeAt = (b: OrderBookmark) => dispatchTime.get(b.id) ?? b.tick;
  const confirmed = bookmarks.filter(
    (b) => b.status === 'applied' && (b.source === 'chain' || b.source === 'tape') &&
      (!isReinforcement(b.orderCode) || dispatchTime.has(b.id)),
  );
  confirmed.sort(
    (a, b) =>
      activeAt(b) - activeAt(a) ||
      Number(b.source === 'tape') - Number(a.source === 'tape') ||
      b.sequenceIndex - a.sequenceIndex,
  );
  const next = new Map<number, number>();
  for (const b of confirmed) {
    const end = next.get(b.groupIndex);
    if (end !== undefined && b.physicalTick !== undefined && b.physicalTick >= end) {
      const suffix = ' · ' + b.physicalSummary;
      if (b.summary.endsWith(suffix)) b.summary = b.summary.slice(0, -suffix.length);
      b.unavailableMoments = b.unavailableMoments.filter((u) => u.moment !== 'physical');
      delete b.physicalSummary;
      delete b.physicalTick;
    }
    next.set(b.groupIndex, activeAt(b));
  }
  const compareBookmarks = (a: OrderBookmark, b: OrderBookmark): number =>
    a.tick - b.tick ||
    SOURCE_RANK[a.source] - SOURCE_RANK[b.source] ||
    (a.source === 'chain' && b.source === 'chain' ? a.side - b.side : 0) ||
    a.sequenceIndex - b.sequenceIndex ||
    a.side - b.side ||
    a.id.localeCompare(b.id);

  bookmarks.sort(compareBookmarks);

  // Bounded output for huge 10k matches: keep tape/rejected/canceled/scheduled priority + most recent chain
  let capped = bookmarks;
  if (bookmarks.length > maxBookmarks) {
    const priority = bookmarks.filter(
      (b) =>
        b.source === 'tape' ||
        b.status === 'rejected' ||
        b.status === 'canceled-by-branch' ||
        b.status === 'scheduled',
    );
    const remaining = Math.max(0, maxBookmarks - priority.length);
    const main = new Set(priority);
    const rest = remaining ? bookmarks.filter((b) => !main.has(b)).slice(-remaining) : [];
    capped = maxBookmarks ? [...priority.slice(-maxBookmarks), ...rest].sort(compareBookmarks) : [];
  }

  return {
    bookmarks: capped,
    saveNotice,
    supportsCommands: true,
    supportsChain,
    counts: countBookmarks(capped),
    window,
    visibleSide,
  };
}

export function filterOrderBookmarks(
  collection: OrderBookmarkCollection,
  filter: OrderBookmarkFilter,
): OrderBookmark[] {
  return collection.bookmarks.filter((b) => {
    if (filter.side !== undefined && filter.side !== 'all' && b.side !== filter.side) return false;
    if (
      filter.groupIndex !== undefined &&
      filter.groupIndex !== 'all' &&
      b.groupIndex !== filter.groupIndex
    ) {
      return false;
    }
    if (filter.status && filter.status !== 'all') {
      if (filter.status === 'unavailable-history') {
        return b.status === 'unavailable-history' || !b.historyAvailable;
      }
      if (b.status !== filter.status) return false;
    }
    return true;
  });
}

/**
 * Coordinates order-bookmark inspection across the Review timeline and Recorded orders list:
 * captures the original playhead tick, seeks via Driver/timeline hooks, preserves valid selected group,
 * steps freely (-1/+1) beyond a single 5s command interval, and restores original playhead cleanly.
 */
export class OrderBookmarkNavigator {
  private activeBookmarkId: string | null = null;
  private originalPlayheadTick: number | null = null;

  constructor(
    private collection: OrderBookmarkCollection,
    private readonly hooks: OrderBookmarkInspectorHooks,
  ) {}

  updateCollection(collection: OrderBookmarkCollection): void {
    this.collection = collection;
  }

  get activeId(): string | null {
    return this.activeBookmarkId;
  }

  get savedPlayheadTick(): number | null {
    return this.originalPlayheadTick;
  }

  get inspecting(): boolean {
    return this.originalPlayheadTick !== null;
  }

  clearInspection(): void {
    this.activeBookmarkId = null;
    this.originalPlayheadTick = null;
  }

  private resolvePreservedGroup(preferredGroupIndex?: number, allowSelectTarget = false): number | null {
    const exists = this.hooks.groupExists ?? ((idx: number) => idx >= 0);
    const cur = this.hooks.selectedGroupIndex?.();
    const curValid = cur !== null && cur !== undefined && cur >= 0 && exists(cur);

    if (
      allowSelectTarget &&
      preferredGroupIndex !== undefined &&
      preferredGroupIndex >= 0 &&
      exists(preferredGroupIndex)
    ) {
      this.hooks.selectGroup?.(preferredGroupIndex);
      return preferredGroupIndex;
    }
    if (curValid) {
      return cur!;
    }
    if (preferredGroupIndex !== undefined && preferredGroupIndex >= 0 && exists(preferredGroupIndex)) {
      this.hooks.selectGroup?.(preferredGroupIndex);
      return preferredGroupIndex;
    }
    return null;
  }

  private capturePlayheadIfIdle(): void {
    if (this.originalPlayheadTick === null) {
      this.originalPlayheadTick = this.hooks.currentTick();
    }
  }

  inspectBookmark(
    bookmarkId: string,
    moment: OrderMomentStep = 'event',
    opts?: { selectTargetGroup?: boolean },
  ): OrderBookmarkInspectResult {
    const bookmark = this.collection.bookmarks.find((b) => b.id === bookmarkId);
    if (!bookmark) {
      return {
        ok: false,
        originalPlayheadTick: this.originalPlayheadTick,
        preservedGroupIndex: null,
        reason: 'Order bookmark is no longer in this view.',
      };
    }

    let targetTick: number | null;
    if (moment === 'before') targetTick = bookmark.beforeTick;
    else if (moment === 'after') targetTick = bookmark.afterTick;
    else if (moment === 'physical') {
      targetTick =
        bookmark.physicalTick !== undefined &&
        bookmark.physicalTick >= this.collection.window.firstTick &&
        bookmark.physicalTick <= this.collection.window.lastTick
          ? bookmark.physicalTick
          : null;
    } else {
      targetTick = bookmark.eventTick;
    }

    if (targetTick === null) {
      const recorded = bookmark.unavailableMoments.find((u) => u.moment === moment);
      const fallbackReason =
        moment === 'physical'
          ? bookmark.physicalTick === undefined
            ? 'No physical difference recorded for this order yet.'
            : `Physical shift at tick ${bookmark.physicalTick} is outside retained history (${this.collection.window.firstTick}–${this.collection.window.lastTick}).`
          : (recorded?.reason ??
            `Requested ${moment} moment is outside retained history (${this.collection.window.firstTick}–${this.collection.window.lastTick}).`);
      return {
        ok: false,
        bookmark,
        moment,
        originalPlayheadTick: this.originalPlayheadTick,
        preservedGroupIndex: this.resolvePreservedGroup(bookmark.groupIndex, false),
        reason: fallbackReason,
      };
    }

    this.capturePlayheadIfIdle();
    this.activeBookmarkId = bookmark.id;
    const preservedGroupIndex = this.resolvePreservedGroup(
      bookmark.groupIndex,
      Boolean(opts?.selectTargetGroup),
    );
    this.hooks.seek(targetTick);

    return {
      ok: true,
      bookmark,
      moment,
      tick: targetTick,
      originalPlayheadTick: this.originalPlayheadTick,
      preservedGroupIndex,
    };
  }

  /** Step one tick (-1 or +1) on either side of any moment without clamping to a 5s command interval. */
  stepRelative(delta: -1 | 1): OrderBookmarkStepResult {
    const cur = this.hooks.currentTick();
    const next = cur + delta;
    const { firstTick, lastTick, resultTick } = this.collection.window;
    if (next < 0) {
      return {
        ok: false,
        originalPlayheadTick: this.originalPlayheadTick,
        preservedGroupIndex: this.resolvePreservedGroup(undefined, false),
        reason: 'Already at tick 0.',
      };
    }
    if (next < firstTick) {
      return {
        ok: false,
        originalPlayheadTick: this.originalPlayheadTick,
        preservedGroupIndex: this.resolvePreservedGroup(undefined, false),
        reason: `Tick ${next} was evicted (retained replay starts at tick ${firstTick}).`,
      };
    }
    if (next > lastTick) {
      const reason =
        resultTick !== null && next > resultTick
          ? `Tick ${next} is beyond match result at tick ${resultTick}.`
          : `Already at latest retained tick ${lastTick}.`;
      return {
        ok: false,
        originalPlayheadTick: this.originalPlayheadTick,
        preservedGroupIndex: this.resolvePreservedGroup(undefined, false),
        reason,
      };
    }

    this.capturePlayheadIfIdle();
    const preservedGroupIndex = this.resolvePreservedGroup(undefined, false);
    this.hooks.seek(next);

    return {
      ok: true,
      tick: next,
      originalPlayheadTick: this.originalPlayheadTick,
      preservedGroupIndex,
    };
  }

  /** Return to the playhead tick active before bookmark inspection began (even on ongoing matches). */
  returnToPlayhead(): OrderBookmarkStepResult {
    const target = this.originalPlayheadTick;
    if (target === null) {
      return {
        ok: false,
        originalPlayheadTick: null,
        preservedGroupIndex: this.resolvePreservedGroup(undefined, false),
        reason: 'Already at playhead.',
      };
    }
    const { firstTick, lastTick } = this.collection.window;
    if (target < firstTick || target > lastTick) {
      this.clearInspection();
      return {
        ok: false,
        originalPlayheadTick: null,
        preservedGroupIndex: this.resolvePreservedGroup(undefined, false),
        reason: `Original playhead tick ${target} is outside retained window (${firstTick}–${lastTick}).`,
      };
    }
    const preservedGroupIndex = this.resolvePreservedGroup(undefined, false);
    this.clearInspection();
    this.hooks.seek(target);
    return {
      ok: true,
      tick: target,
      originalPlayheadTick: null,
      preservedGroupIndex,
    };
  }

  jumpToFinalResult(): OrderBookmarkStepResult {
    const target = Math.min(
      this.collection.window.resultTick ?? this.collection.window.lastTick,
      this.collection.window.lastTick,
    );
    if (target < this.collection.window.firstTick) {
      return {
        ok: false,
        originalPlayheadTick: this.originalPlayheadTick,
        preservedGroupIndex: this.resolvePreservedGroup(undefined, false),
        reason: `Final tick ${target} is outside retained window.`,
      };
    }
    const preservedGroupIndex = this.resolvePreservedGroup(undefined, false);
    this.clearInspection();
    this.hooks.seek(target);
    return {
      ok: true,
      tick: target,
      originalPlayheadTick: null,
      preservedGroupIndex,
    };
  }
}
