import { chainLabel } from '../command/commandTree.js';
import type { TelemetrySample } from '@battlelab/analytics';
import type { BattleSimulation } from '@battlelab/simulation-core';
import type { ArchivedBranch } from '../continuity/index.js';
import type { CommandReceipt } from '../command/TakeCommandController.js';
import {
  buildOrderBookmarks,
  formatHumanOrderName,
  type OrderBookmarkCollection,
  type OrderBookmarkObserver,
  type OrderBookmarkSource,
  type OrderBookmarkStatus,
  type OrderBookmarkStatusFilter,
} from './orders/index.js';

export type TimelineCategory =
  | 'objective'
  | 'contact'
  | 'order'
  | 'plan'
  | 'rally'
  | 'force-shift'
  | 'decisive';

export interface TimelineEntry {
  id: string;
  tick: number;
  timeSec: number;
  actor: string;
  side: 0 | 1 | -1;
  groupIndex: number;
  category: TimelineCategory;
  observedChange: string;
  actionLabel: string;
  seekable: boolean;
  collapsedCount: number;
  observedTick?: number;
  deliveryTick?: number;
  isLatestOnly?: boolean;
  bookmarkId?: string;
  bookmarkStatus?: OrderBookmarkStatus;
  bookmarkSource?: OrderBookmarkSource;
  sequenceIndex?: number;
}

export interface TimelineWindowInfo {
  firstTick: number;
  lastTick: number;
  finalTick: number;
  isPartialWindow: boolean;
  isSampleOnly: boolean;
  notice: string | null;
}

export interface BattleTimelineModel {
  entries: TimelineEntry[];
  totalRawEvents: number;
  capped: boolean;
  window: TimelineWindowInfo;
  mode: 'v3-objective' | 'v3-deathmatch' | 'legacy-v2';
  sideNames: [string, string];
  groupNames: string[];
  hasWinner: boolean;
  orderBookmarks: OrderBookmarkCollection;
}

export interface TimelineBuildOptions {
  sim: BattleSimulation;
  /** A Worker mirror contains the current snapshot only. Retention belongs to the driver. */
  history?: BattleSimulation['historyStats'];
  samples?: readonly TelemetrySample[];
  visibleSide?: 0 | 1 | 'all';
  maxRows?: number;
  receipts?: readonly CommandReceipt[];
  branches?: readonly ArchivedBranch[];
  observer?: OrderBookmarkObserver;
  resultTick?: number;
}

export interface TimelineFilter {
  side?: 0 | 1 | 'all';
  groupIndex?: number | 'all';
  category?: TimelineCategory | 'all';
  orderStatus?: OrderBookmarkStatusFilter;
}

export interface TimelineNavigationHooks {
  seek: (tick: number) => void;
  selectGroup?: (groupIndex: number) => void;
  onObserve?: (entry: TimelineEntry) => void;
  currentTick?: () => number;
  selectedGroupIndex?: () => number | null | undefined;
  groupExists?: (groupIndex: number) => boolean;
}

export const MAX_TIMELINE_ROWS = 240;
export const COLLAPSE_WINDOW_TICKS = 20;

const TICKS_PER_SEC = 20;

function formatClock(tick: number): string {
  const sec = Math.max(0, Math.round(tick / TICKS_PER_SEC));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function isRowVisible(side: 0 | 1 | -1, category: TimelineCategory, visibleSide: 0 | 1 | 'all'): boolean {
  if (visibleSide === 'all') return true;
  if (side === -1 || side === visibleSide) return true;
  // In a restricted single-side view, never leak the opposing side's private orders or plan revisions.
  if (category === 'order' || category === 'plan') return false;
  // Objective / decisive public scoreboard changes remain visible.
  return category === 'objective' || category === 'decisive';
}

function classifyLogKind(kind: string, text: string): TimelineCategory {
  const lower = text.toLowerCase();
  if (kind === 'rally' || lower.includes('rally') || lower.includes('rejoined') || lower.includes('withdrew')) {
    return 'rally';
  }
  if (kind === 'blocked' || lower.includes('interrupted') || lower.includes('abandoned') || lower.includes('lost contact')) {
    return lower.includes('contact') ? 'contact' : 'order';
  }
  if (kind === 'objective' || lower.includes('ward') || lower.includes('zone') || lower.includes('control')) {
    return 'objective';
  }
  if (kind === 'order') return 'order';
  return 'plan';
}

function classifyFieldKind(kind: string, text: string): TimelineCategory {
  const lower = text.toLowerCase();
  if (kind === 'contact' || lower.includes('lost contact') || lower.includes('sighting')) return 'contact';
  if (kind === 'setback' || lower.includes('withdrew') || lower.includes('broke')) return 'rally';
  if (kind === 'revision' || lower.includes('plan')) return 'plan';
  return 'order';
}

/** Build a deterministic, observation-only timeline model from existing
 * simulation logs, command events, dated orders, and analytics samples.
 * Never mutates simulation state or invents unobserved causality. */
export function buildBattleTimeline(opts: TimelineBuildOptions): BattleTimelineModel {
  const { sim, samples = [], visibleSide = 'all', maxRows = MAX_TIMELINE_ROWS } = opts;
  const mission = sim.mission;
  const sideNames: [string, string] = [
    sim.scenario.armies[0]?.name || 'Side A',
    sim.scenario.armies[1]?.name || 'Side B',
  ];
  const groupNames = sim.formations.map((f) => f.name || f.id);
  const history = opts.history ?? sim.historyStats;
  const finalTick = Math.max(sim.tick, history.last);
  const firstTick = history.checkpoints > 0 ? history.first : sim.tick;
  const lastTick = history.checkpoints > 0 ? history.last : sim.tick;
  const isSampleOnly = history.checkpoints <= 1 && samples.length > 0;
  const isPartialWindow = firstTick > 0;

  let notice: string | null = null;
  if (isSampleOnly) {
    notice = `Sample-only view (${samples.length} telemetry samples, live seek window unavailable).`;
  } else if (isPartialWindow) {
    notice = `Retained scrub window covers ${formatClock(firstTick)}–${formatClock(lastTick)}. Earlier ticks are read-only.`;
  }

  const mode: BattleTimelineModel['mode'] = !mission
    ? 'legacy-v2'
    : mission.spec.kind === 'deathmatch'
      ? 'v3-deathmatch'
      : 'v3-objective';

  const orderBookmarks = buildOrderBookmarks({
    sim,
    history,
    visibleSide,
    receipts: opts.receipts,
    branches: opts.branches,
    observer: opts.observer,
    resultTick: opts.resultTick,
    samples,
  });

  const raw: TimelineEntry[] = [];
  const insertionOrder = new Map<string, number>();
  let seq = 0;

  const push = (
    tick: number,
    side: 0 | 1 | -1,
    groupIndex: number,
    category: TimelineCategory,
    observedChange: string,
    meta?: {
      observedTick?: number;
      deliveryTick?: number;
      isLatestOnly?: boolean;
      idOverride?: string;
      actionLabelOverride?: string;
      seekableOverride?: boolean;
      bookmarkId?: string;
      bookmarkStatus?: OrderBookmarkStatus;
      bookmarkSource?: OrderBookmarkSource;
      sequenceIndex?: number;
    },
  ) => {
    if (!observedChange.trim()) return;
    if (!isRowVisible(side, category, visibleSide)) return;
    const f = groupIndex >= 0 && groupIndex < sim.formations.length ? sim.formations[groupIndex] : undefined;
    const actor = f
      ? f.name + (f.aliveCount === 0 ? ' (eliminated)' : '')
      : side === 0
        ? sideNames[0]
        : side === 1
          ? sideNames[1]
          : 'Match';
    const seekable = meta?.seekableOverride ?? (history.checkpoints > 0 && tick >= firstTick && tick <= lastTick);
    const id = meta?.idOverride ?? `tl-${seq}-${tick}`;
    const orderNum = seq++;
    insertionOrder.set(id, orderNum);
    raw.push({
      id,
      tick,
      timeSec: Number((tick / TICKS_PER_SEC).toFixed(2)),
      actor,
      side,
      groupIndex: f ? f.index : -1,
      category,
      observedChange: observedChange.trim(),
      actionLabel:
        meta?.actionLabelOverride ?? (seekable ? `Inspect ${formatClock(tick)}` : `Recorded at ${formatClock(tick)}`),
      seekable,
      collapsedCount: 1,
      ...(meta?.observedTick !== undefined ? { observedTick: meta.observedTick } : {}),
      ...(meta?.deliveryTick !== undefined ? { deliveryTick: meta.deliveryTick } : {}),
      ...(meta?.isLatestOnly ? { isLatestOnly: true } : {}),
      ...(meta?.bookmarkId !== undefined ? { bookmarkId: meta.bookmarkId } : {}),
      ...(meta?.bookmarkStatus !== undefined ? { bookmarkStatus: meta.bookmarkStatus } : {}),
      ...(meta?.bookmarkSource !== undefined ? { bookmarkSource: meta.bookmarkSource } : {}),
      ...(meta?.sequenceIndex !== undefined ? { sequenceIndex: meta.sequenceIndex } : {}),
    });
  };

  if (mission) {
    const coveredByBookmarks = new Set(
      orderBookmarks.bookmarks
        .filter((b) => b.source !== 'runtime-entry')
        .map((b) => `${b.tick}:${b.groupIndex}`),
    );

    // 1. Mission log entries (skip raw duplicate order/reject entries already represented as bookmarks)
    for (const e of mission.current.entries) {
      if ((e.kind === 'order' || e.kind === 'reject') && coveredByBookmarks.has(`${e.tick}:${e.group}`)) {
        continue;
      }
      const f = e.group >= 0 && e.group < sim.formations.length ? sim.formations[e.group] : undefined;
      const side: 0 | 1 | -1 = f ? (f.armyId === 0 ? 0 : 1) : -1;
      push(e.tick, side, f ? f.index : -1, classifyLogKind(e.kind, e.text), e.text);
    }

    // 2. Field / command events (plan revisions, sightings, setbacks)
    const fieldEvents = mission.current.command?.history ?? [];
    for (const fe of fieldEvents) {
      const f = fe.group >= 0 && fe.group < sim.formations.length ? sim.formations[fe.group] : undefined;
      const side: 0 | 1 | -1 = f ? (f.armyId === 0 ? 0 : 1) : -1;
      const text = formatHumanOrderName(fe.text, {
        town: mission.spec.kind === 'occupation',
        deathmatch: mission.spec.kind === 'deathmatch',
      });
      push(fe.tick, side, f ? f.index : -1, classifyFieldKind(fe.kind, fe.text), text);
    }

    // 3. Authoritative & trained-team order bookmarks with status, source, and availability details
    for (const bm of orderBookmarks.bookmarks) {
      const unavailNote = bm.unavailableMoments.find((u) => u.moment === 'event')?.reason;
      const detailParts = [`${bm.sourceLabel} (#${bm.sequenceIndex + 1} · ${bm.timeSec}s)`];
      if (bm.physicalSummary) detailParts.push(bm.physicalSummary);
      if (bm.reason && bm.status !== 'applied') detailParts.push(bm.reason);
      else if (unavailNote) detailParts.push(unavailNote);
      push(bm.tick, bm.side, bm.groupIndex, 'order', detailParts.join(' · '), {
        idOverride: bm.id,
        actionLabelOverride: `${bm.orderLabel} · ${bm.statusLabel}`,
        seekableOverride: bm.historyAvailable,
        deliveryTick: bm.status === 'applied' ? bm.tick : undefined,
        bookmarkId: bm.id,
        bookmarkStatus: bm.status,
        bookmarkSource: bm.source,
        sequenceIndex: bm.sequenceIndex,
      });
    }

    // 3b. Reserve release observation vs delivery timing
    for (const f of sim.formations) {
      const g = mission.current.groups[f.index];
      const rel = g.release;
      if (rel && rel.tick >= 0) {
        const obsPart = rel.observed >= 0 ? `observed ${formatClock(rel.observed)}` : 'observation time unavailable';
        const delPart = rel.received >= 0 ? `delivered ${formatClock(rel.received)}` : `released ${formatClock(rel.tick)}`;
        push(
          rel.tick,
          f.armyId === 0 ? 0 : 1,
          f.index,
          'order',
          `Reserve released (${rel.cause}; ${obsPart}, ${delPart}).`,
          {
            ...(rel.observed >= 0 ? { observedTick: rel.observed } : {}),
            deliveryTick: rel.received >= 0 ? rel.received : rel.tick,
          },
        );
      }

      // 3c. Single-count rally episode milestones (distinct from resumed participation)
      const r = g.rally;
      if (r && r.brokenAt >= 0) {
        const alreadyLogged = raw.some((e) => e.category === 'rally' && e.groupIndex === f.index && e.tick === r.brokenAt);
        if (!alreadyLogged) {
          push(r.brokenAt, f.armyId === 0 ? 0 : 1, f.index, 'rally', `Break episode #${r.breaks} (${r.cause ?? 'pressure'}).`);
        }
        if (r.rejoinedAt >= 0) {
          push(r.rejoinedAt, f.armyId === 0 ? 0 : 1, f.index, 'rally', `Rejoined active ranks (status return; later action tracked separately).`);
        }
        if (r.withdrawnAt >= 0) {
          push(r.withdrawnAt, f.armyId === 0 ? 0 : 1, f.index, 'rally', `Permanently withdrew (${r.cause ?? 'exhausted'}).`);
        }
      }
    }

    // 3d. Latest general review only (generalDecision.sides retains only latest review; 0 accepted = stay)
    const gd = mission.current.generalDecision;
    if (gd) {
      for (const side of [0, 1] as const) {
        const mem = gd.sides[side];
        if (!mem || mem.lastReviewTick < 0 || mem.mode === 'legacy') continue;
        const acceptedCount = mem.recipients.filter((r) => r.accepted).length;
        const isStay = acceptedCount === 0;
        const text = isStay
          ? `General review (${mem.vision}): stay — no accepted recipients (latest review only; ${mem.reviewCount} total).`
          : `General review (${mem.vision}): ${mem.planId} with ${acceptedCount} accepted recipient(s) — ${mem.goal} (latest review only; ${mem.reviewCount} total).`;
        if (mem.chain) {
          const c = mem.chain;
          const actions = c.commanders.filter(k => k.accepted).map(k => k.goal + ' (' + k.accepted + ')');
          const message = [
            chainLabel(mem.mode, mem.neuralFallback), c.goal,
            c.transfers.length + ' transfers', actions.join(', ') || 'No new unit orders',
          ].join(' · ');
          push(mem.lastReviewTick, side, -1, 'plan', message, {
            deliveryTick: mem.lastReviewTick,
            isLatestOnly: true,
          });
          continue;
        }
        const controller = mem.mode !== 'neural-v1' ? '' : mem.neuralFallback ? 'Fair fallback · ' : 'Neural v1 · ';
        push(mem.lastReviewTick, side, -1, 'plan', controller + text, {
          deliveryTick: mem.lastReviewTick,
          isLatestOnly: true,
        });
      }
    }
  }

  // 4. Observed force shifts from analytics samples (works for V3, deathmatch, and legacy V2.1)
  if (samples.length >= 2) {
    const start0 = Math.max(1, samples[0].army0Alive);
    const start1 = Math.max(1, samples[0].army1Alive);
    let lastMilestone0 = 100;
    let lastMilestone1 = 100;
    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1];
      const cur = samples[i];
      const pct0 = Math.round((cur.army0Alive / start0) * 100);
      const pct1 = Math.round((cur.army1Alive / start1) * 100);
      if (lastMilestone0 - pct0 >= 20) {
        lastMilestone0 = pct0;
        push(
          cur.tick,
          0,
          -1,
          'force-shift',
          `${sideNames[0]} active count dropped to ${cur.army0Alive} (${pct0}% of start).`,
        );
      }
      if (lastMilestone1 - pct1 >= 20) {
        lastMilestone1 = pct1;
        push(
          cur.tick,
          1,
          -1,
          'force-shift',
          `${sideNames[1]} active count dropped to ${cur.army1Alive} (${pct1}% of start).`,
        );
      }
      if (cur.army0Routing > prev.army0Routing && cur.army0Routing >= Math.max(3, Math.ceil(start0 * 0.1))) {
        push(cur.tick, 0, -1, 'rally', `${sideNames[0]} routing count rose to ${cur.army0Routing}.`);
      }
      if (cur.army1Routing > prev.army1Routing && cur.army1Routing >= Math.max(3, Math.ceil(start1 * 0.1))) {
        push(cur.tick, 1, -1, 'rally', `${sideNames[1]} routing count rose to ${cur.army1Routing}.`);
      }
    }
  }

  // 5. Decisive outcome row when match has ended
  const hasWinner = sim.winnerArmyId >= 0;
  if (hasWinner) {
    const winnerText =
      sim.winnerArmyId === 0
        ? `${sideNames[0]} won`
        : sim.winnerArmyId === 1
          ? `${sideNames[1]} won`
          : 'Draw';
    const reason = mission?.current.score.reason ? ` (${mission.current.score.reason})` : '';
    push(finalTick, sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1, -1, 'decisive', `${winnerText}${reason}.`);
  }

  // Deterministic sort by tick, equal-tick FIFO bookmark sequence, then insertion order
  raw.sort(
    (a, b) =>
      a.tick - b.tick ||
      (a.bookmarkId && b.bookmarkId ? (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0) : 0) ||
      (insertionOrder.get(a.id) ?? 0) - (insertionOrder.get(b.id) ?? 0),
  );

  // Collapse consecutive duplicate noise within COLLAPSE_WINDOW_TICKS (never collapse distinct order bookmarks)
  const collapsed: TimelineEntry[] = [];
  for (const row of raw) {
    const prev = collapsed.at(-1);
    if (
      prev &&
      !prev.bookmarkId &&
      !row.bookmarkId &&
      prev.category === row.category &&
      prev.groupIndex === row.groupIndex &&
      prev.side === row.side &&
      prev.observedChange === row.observedChange &&
      row.tick - prev.tick <= COLLAPSE_WINDOW_TICKS
    ) {
      prev.collapsedCount++;
      continue;
    }
    collapsed.push(row);
  }

  // Cap storage deterministically while preserving decisive, objective, and order-bookmark rows
  const totalRawEvents = raw.length;
  let entries = collapsed;
  let capped = false;
  if (collapsed.length > maxRows && maxRows >= 4) {
    capped = true;
    const decisive = collapsed.filter((e) => e.category === 'decisive' || e.category === 'objective' || !!e.bookmarkId);
    const keepIds = new Set<string>();
    keepIds.add(collapsed[0].id);
    keepIds.add(collapsed[collapsed.length - 1].id);
    for (const d of decisive.slice(0, Math.floor(maxRows * 0.4))) keepIds.add(d.id);
    const remainingBudget = Math.max(0, maxRows - keepIds.size);
    const others = collapsed.filter((e) => !keepIds.has(e.id));
    if (remainingBudget > 0 && others.length > 0) {
      const stride = Math.max(1, Math.ceil(others.length / remainingBudget));
      for (let i = 0; i < others.length && keepIds.size < maxRows; i += stride) {
        keepIds.add(others[i].id);
      }
    }
    entries = collapsed.filter((e) => keepIds.has(e.id));
  }

  return {
    entries,
    totalRawEvents,
    capped,
    window: {
      firstTick,
      lastTick,
      finalTick,
      isPartialWindow,
      isSampleOnly,
      notice,
    },
    mode,
    sideNames,
    groupNames,
    hasWinner,
    orderBookmarks,
  };
}

export function filterBattleTimeline(model: BattleTimelineModel, filter: TimelineFilter): TimelineEntry[] {
  return model.entries.filter((e) => {
    if (filter.side !== undefined && filter.side !== 'all' && e.side !== filter.side) return false;
    if (filter.groupIndex !== undefined && filter.groupIndex !== 'all' && e.groupIndex !== filter.groupIndex) {
      return false;
    }
    if (filter.category !== undefined && filter.category !== 'all' && e.category !== filter.category) {
      return false;
    }
    if (filter.orderStatus && filter.orderStatus !== 'all') {
      if (!e.bookmarkId) return false;
      if (filter.orderStatus === 'unavailable-history') {
        return e.bookmarkStatus === 'unavailable-history' || !e.seekable;
      }
      if (e.bookmarkStatus !== filter.orderStatus) return false;
    }
    return true;
  });
}

/** Observation-only navigator that connects timeline entries to real seek/select
 * hooks without writing history, forcing forks, toggling pause, or issuing orders. */
export class BattleTimelineNavigator {
  private activeEntryId: string | null = null;

  constructor(
    private readonly model: BattleTimelineModel,
    private readonly hooks: TimelineNavigationHooks,
  ) {}

  get activeId(): string | null {
    return this.activeEntryId;
  }

  inspectEntry(entryId: string): { ok: boolean; entry?: TimelineEntry; reason?: string } {
    const entry = this.model.entries.find((e) => e.id === entryId);
    if (!entry) return { ok: false, reason: 'Timeline entry not found' };
    this.activeEntryId = entry.id;
    this.hooks.onObserve?.(entry);
    if (entry.groupIndex >= 0) this.hooks.selectGroup?.(entry.groupIndex);
    if (!entry.seekable) {
      return {
        ok: false,
        entry,
        reason: `Tick ${entry.tick} is outside the retained history window (${this.model.window.firstTick}–${this.model.window.lastTick}).`,
      };
    }
    this.hooks.seek(entry.tick);
    return { ok: true, entry };
  }

  jumpToFinalResult(): { ok: boolean; tick: number } {
    this.activeEntryId = null;
    const target = Math.min(this.model.window.finalTick, this.model.window.lastTick);
    if (target >= this.model.window.firstTick) {
      this.hooks.seek(target);
      return { ok: true, tick: target };
    }
    return { ok: false, tick: target };
  }
}
