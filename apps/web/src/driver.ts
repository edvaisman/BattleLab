import { MatchContinuityAdapter, MAX_RETAINED_BRANCHES, type ArchivedBranch, type ContinuityUiState } from './continuity/index.js';
import {
  Playback,
  type CommandNotice,
  applyFrame,
  type Action,
  type Frame,
  type Command,
} from './playback.js';
import type { BattleSimulation, SimSnapshot } from '@battlelab/simulation-core';

import { DisplayMotion } from '@battlelab/renderer';
import { PresentationClock } from './presentation.js';
import { OrderBookmarkObserver } from './timeline/orders/index.js';

export class Driver {
  private worker?: Worker;
  private local?: Playback;
  private sequence = 0;
  private serial = 0;
  private generation = 0;
  private view!: BattleSimulation;
  private seek?: number;
  private reviewSequence?: number;
  private consumed = false;
  private pendingSeek?: number;
  private playing = false;
  private speed = 1;
  // Both command surfaces must agree about the same active match, including
  // display interruptions. Playback separately validates on the authoritative world.
  readonly continuity = new MatchContinuityAdapter();
  readonly orderObserver = new OrderBookmarkObserver();
  readonly archivedBranches: ArchivedBranch[] = [];
  readonly clock = new PresentationClock();
  motion!: DisplayMotion;
  private pending?: { frame: Frame; arrival: number };
  private frame?: Frame;
  lag = 0;
  get seeking() {
    return this.seek !== undefined;
  }
  get history() {
    return this.frame?.stats ?? this.view.historyStats;
  }
  get metrics() {
    return this.frame;
  }
  get mode() {
    return this.worker ? 'Worker' : 'Local';
  }
  sample(now = performance.now()) {
    if (this.pending && this.clock.at(now) >= this.view.tick) this.flush();
    const alpha = this.playing ? this.clock.alpha(now) : 1;
    this.motion.sample(alpha);
    return alpha;
  }
  constructor(
    private changed: (frame: Frame, refresh: boolean) => void,
    private failed: () => void,
    private notify?: (notice: CommandNotice) => void,
  ) {}
  reset(view: BattleSimulation, fallback = false, resume?: SimSnapshot) {
    this.worker?.terminate();
    this.local?.dispose();
    this.worker = this.local = this.frame = undefined;
    this.pendingSeek = this.seek = this.reviewSequence = undefined;
    this.playing = this.consumed = false;
    this.serial = this.sequence = 0;
    this.pending = undefined;
    this.orderObserver.reset();
    this.archivedBranches.length = 0;
    this.motion = new DisplayMotion(view);
    this.view = view;
    this.orderObserver.observe(view);
    const generation = ++this.generation;
    if (!fallback && typeof Worker !== 'undefined' && !new URLSearchParams(location.search).has('local')) {
      try {
        const worker = new Worker(new URL('./playback.worker.ts', import.meta.url), { type: 'module' });
        this.worker = worker;
        worker.onmessage = (e: MessageEvent<Frame>) => this.accept(e.data);
        worker.onerror = (e) => {
          e.preventDefault();
          if (this.generation === generation) this.failed();
        };
      } catch {
        /* Pages without module workers use the same CPU engine locally. */
      }
    }
    if (!this.worker) this.local = new Playback((frame) => this.accept(frame));
    this.post({
      type: 'init',
      scenario: view.scenario,
      resume,
      generation,
      budget: (matchMedia('(max-width: 800px)').matches ? 16 : 32) * 1048576,
    });
  }
  setSelection(ui: ContinuityUiState) {
    if (this.local || this.worker) this.post({ type: 'selection', ui });
  }
  setCover(enabled: boolean) {
    this.post({ type: 'cover', enabled });
  }
  setTrails(enabled: boolean) {
    this.post({ type: 'trails', enabled });
  }
  action(action: Action) {
    if (action.type !== 'orders' || !action.keepPlaying) this.playing = action.type === 'play';
    if (action.type === 'play') this.speed = action.speed;
    if (action.type === 'seek' && this.seek !== undefined) {
      this.pendingSeek = action.tick;
      return;
    }
    if (this.pendingSeek !== undefined) {
      this.post({ type: 'seek', tick: this.pendingSeek, sequence: ++this.sequence });
      this.pendingSeek = undefined;
    }
    this.seek = action.type === 'seek' ? this.sequence + 1 : undefined;
    const sequence = ++this.sequence;
    if (action.type === 'seek') this.reviewSequence = sequence;
    if (this.pending) {
      const { frame } = this.pending;
      this.pending = undefined;
      this.post({ type: 'recycle', buffer: frame.buffer });
    }
    this.post({ ...action, sequence });
  }
  private post(cmd: Command) {
    if (this.worker) this.worker.postMessage(cmd, cmd.type === 'recycle' ? [cmd.buffer] : []);
    else this.local!.command(cmd);
  }
  private accept(frame: Frame) {
    if (frame.generation !== this.generation) return;
    // Orders and archived branches must survive a newer pause/seek command
    // superseding the presentation frame they happened to travel on.
    if (frame.notices) {
      for (const notice of frame.notices) {
        if (notice.type === 'branch') {
          this.archivedBranches.unshift(notice.branch);
          if (this.archivedBranches.length > MAX_RETAINED_BRANCHES) this.archivedBranches.pop();
          this.orderObserver.recordBranchCancellation(
            notice.branch.divergenceTick,
            notice.branch.orders,
            notice.branch.label,
            this.view,
          );
        }
        this.notify?.(notice);
      }
      delete frame.notices;
    }
    if (frame.sequence === this.seek) {
      this.seek = undefined;
      if (this.pendingSeek !== undefined) {
        const tick = this.pendingSeek;
        this.pendingSeek = undefined;
        this.action({ type: 'seek', tick });
      }
    }
    if (frame.sequence === this.sequence && frame.serial > this.serial) {
      const now = performance.now();
      const refresh = !this.playing || !this.consumed || this.frame?.sequence !== frame.sequence;
      this.lag = Math.max(0, performance.timeOrigin + now - frame.sentAt);
      this.serial = frame.serial;
      this.consumed = true;
      // Keep at most one future segment. Its original transferable is held
      // until consumption, leaving the other one available to the worker.
      if (this.pending) this.flush();
      if (frame.sequence === this.sequence && frame.generation === this.generation) {
        if (refresh || frame.tick <= this.view.tick || frame.winner >= 0) {
          this.clock.reset(frame.tick, now, this.speed);
          if (frame.sequence === this.reviewSequence) this.motion.cut++;
          this.show(frame, true);
        } else {
          this.pending = { frame, arrival: now };
          if (this.clock.at(now) >= this.view.tick) this.flush();
          return;
        }
      }
    }
    if (frame.generation === this.generation) this.post({ type: 'recycle', buffer: frame.buffer });
  }
  private flush() {
    const { frame, arrival } = this.pending!;
    this.pending = undefined;
    this.clock.advance(frame.tick, arrival);
    this.show(frame, false);
    if (frame.generation === this.generation) this.post({ type: 'recycle', buffer: frame.buffer });
  }
  private show(frame: Frame, snap: boolean) {
    // A pause or speed change samples a precise tick, but doesn't end
    // an in-progress gesture. Only a new world or a review cut does that.
    const continuous = !!this.frame && frame.sequence !== this.reviewSequence && frame.tick >= this.view.tick;
    applyFrame(this.view, frame, snap, this.motion, continuous);
    this.orderObserver.observe(this.view);
    this.frame = frame;
    this.changed(frame, snap);
  }
}
