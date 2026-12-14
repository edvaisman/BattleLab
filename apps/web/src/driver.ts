import { Playback, applyFrame, type Action, type Frame, type Command } from './playback.js';
import type { BattleSimulation } from '@battlelab/simulation-core';

export class Driver {
  private worker?: Worker;
  private local?: Playback;
  private sequence = 0;
  private serial = 0;
  private generation = 0;
  private view!: BattleSimulation;
  private seek?: number;
  private consumed = false;
  private pendingSeek?: number;
  private playing = false;
  private acceptedAt = 0;
  private interval = 50;
  private lastTick = 0;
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
  get alpha() {
    return this.playing ? Math.min(1, (performance.now() - this.acceptedAt) / this.interval) : 1;
  }
  constructor(
    private changed: (frame: Frame, refresh: boolean) => void,
    private failed: () => void,
  ) {}
  reset(view: BattleSimulation, fallback = false) {
    this.worker?.terminate();
    this.local?.dispose();
    this.worker = this.local = this.frame = undefined;
    this.pendingSeek = this.seek = undefined;
    this.playing = this.consumed = false;
    this.serial = this.sequence = this.lastTick = 0;
    this.view = view;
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
      generation,
      budget: (matchMedia('(max-width: 800px)').matches ? 16 : 32) * 1048576,
    });
  }
  action(action: Action) {
    this.playing = action.type === 'play';
    if (action.type === 'seek' && this.seek !== undefined) {
      this.pendingSeek = action.tick;
      return;
    }
    if (this.pendingSeek !== undefined) {
      this.post({ type: 'seek', tick: this.pendingSeek, sequence: ++this.sequence });
      this.pendingSeek = undefined;
    }
    this.seek = action.type === 'seek' ? this.sequence + 1 : undefined;
    this.post({ ...action, sequence: ++this.sequence });
  }
  private post(cmd: Command) {
    if (this.worker) this.worker.postMessage(cmd, cmd.type === 'recycle' ? [cmd.buffer] : []);
    else this.local!.command(cmd);
  }
  private accept(frame: Frame) {
    if (frame.generation !== this.generation) return;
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
      this.interval = Math.max(16, Math.min(200, now - this.acceptedAt));
      this.acceptedAt = now;
      this.serial = frame.serial;
      this.consumed = true;
      applyFrame(this.view, frame, refresh || frame.tick <= this.lastTick);
      this.lastTick = frame.tick;
      this.frame = frame;
      this.changed(frame, refresh);
    }
    if (frame.generation === this.generation) this.post({ type: 'recycle', buffer: frame.buffer });
  }
}
