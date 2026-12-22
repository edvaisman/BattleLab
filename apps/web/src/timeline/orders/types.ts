import type { BattleSimulation } from '@battlelab/simulation-core';
import type { TelemetrySample } from '@battlelab/analytics';
import type { ArchivedBranch } from '../../continuity/index.js';
import type { CommandReceipt } from '../../command/TakeCommandController.js';
import type { OrderBookmarkObserver } from './orderBookmarks.js';

export type OrderBookmarkSource =
  | 'tape'
  | 'chain'
  | 'runtime-entry'
  | 'command-history'
  | 'receipt'
  | 'branch';

export type OrderBookmarkStatus =
  | 'scheduled'
  | 'applied'
  | 'canceled-by-branch'
  | 'rejected'
  | 'tape-only'
  | 'unavailable-history';

export type OrderReplayAvailability =
  | 'available'
  | 'evicted-before-window'
  | 'beyond-current-tick'
  | 'beyond-result'
  | 'unsupported-save';

export type OrderMomentStep = 'before' | 'event' | 'after' | 'physical';

export interface UnavailableMoment {
  moment: OrderMomentStep;
  tick: number;
  reason: string;
}

export interface OrderBookmark {
  /** Deterministic portable ID invariant across replay & JSON save/reload. */
  id: string;
  /** 0-based FIFO sequence index among entries at the same tick in the same source stream. */
  sequenceIndex: number;
  tick: number;
  timeSec: string;
  issuedTick: number;
  side: 0 | 1 | -1;
  sideLabel: string;
  groupIndex: number;
  groupId: string;
  groupName: string;
  orderCode: string;
  orderLabel: string;
  issuerLabel: string;
  source: OrderBookmarkSource;
  sourceLabel: string;
  sourceDetail: string;
  status: OrderBookmarkStatus;
  statusLabel: string;
  tapeOnly: boolean;
  canceledAtTick?: number;
  reason?: string;
  physicalTick?: number;
  physicalSummary?: string;
  availability: OrderReplayAvailability;
  historyAvailable: boolean;
  beforeTick: number | null;
  eventTick: number | null;
  afterTick: number | null;
  unavailableMoments: UnavailableMoment[];
  summary: string;
}

export interface OrderBookmarkHistoryWindow {
  first: number;
  last: number;
  checkpoints: number;
  bytes?: number;
}

export interface OrderBookmarkBuildOptions {
  sim: BattleSimulation;
  history?: OrderBookmarkHistoryWindow;
  visibleSide?: 0 | 1 | 'all';
  receipts?: readonly CommandReceipt[];
  branches?: readonly ArchivedBranch[];
  samples?: readonly TelemetrySample[];
  observer?: OrderBookmarkObserver;
  resultTick?: number;
  maxBookmarks?: number;
}

export interface OrderBookmarkCounts {
  scheduled: number;
  applied: number;
  'canceled-by-branch': number;
  rejected: number;
  'tape-only': number;
  'unavailable-history': number;
  total: number;
  unavailableMoments: number;
}

export interface OrderBookmarkCollection {
  bookmarks: OrderBookmark[];
  saveNotice?: string;
  supportsCommands: boolean;
  supportsChain: boolean;
  counts: OrderBookmarkCounts;
  window: {
    firstTick: number;
    lastTick: number;
    currentTick: number;
    resultTick: number | null;
  };
  visibleSide: 0 | 1 | 'all';
}

export type OrderBookmarkStatusFilter = 'all' | OrderBookmarkStatus;

export interface OrderBookmarkFilter {
  side?: 'all' | 0 | 1;
  groupIndex?: 'all' | number;
  status?: OrderBookmarkStatusFilter;
}

export interface OrderBookmarkInspectorHooks {
  seek: (tick: number) => void;
  currentTick: () => number;
  selectedGroupIndex?: () => number | null | undefined;
  selectGroup?: (groupIndex: number) => void;
  groupExists?: (groupIndex: number) => boolean;
}

export interface OrderBookmarkInspectResult {
  ok: boolean;
  bookmark?: OrderBookmark;
  moment?: OrderMomentStep;
  tick?: number;
  originalPlayheadTick: number | null;
  preservedGroupIndex: number | null;
  reason?: string;
}

export interface OrderBookmarkStepResult {
  ok: boolean;
  tick?: number;
  originalPlayheadTick: number | null;
  preservedGroupIndex: number | null;
  reason?: string;
}
