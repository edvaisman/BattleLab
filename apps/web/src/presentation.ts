import { FIXED_DT } from '@battlelab/simulation-core';

// Run one publishing interval plus a short jitter allowance behind the
// simulation. A delivered frame advances the available range, never the clock.
// Only a genuine underrun or sustained excess can change the time origin.
export class PresentationClock {
  private origin = 0;
  private msPerTick = FIXED_DT * 1000;
  private from = 0;
  private to = 0;
  reset(tick: number, now: number, speed: number) {
    this.msPerTick = (FIXED_DT * 1000) / speed;
    // At higher speeds the worker coalesces ticks into >=30 ms updates.
    const publishTicks = Math.ceil(30 / this.msPerTick);
    this.origin = now + 20 + (publishTicks - tick) * this.msPerTick;
    this.from = this.to = tick;
  }
  at(now: number) {
    return (now - this.origin) / this.msPerTick;
  }
  advance(tick: number, now: number) {
    this.from = this.to;
    this.to = tick;
    // A late delivery should resume from the held pose. Never extrapolate
    // through a long stall or jump across an entire recovered segment.
    const cursor = this.at(now);
    if (cursor > this.from || cursor < this.from - (tick - this.from)) {
      this.origin = now - this.from * this.msPerTick;
    }
  }
  alpha(now: number) {
    if (this.from === this.to) return 1;
    return Math.max(0, Math.min(1, (this.at(now) - this.from) / (this.to - this.from)));
  }
}
