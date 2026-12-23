import { commandTime } from '../command/fieldReply.js';

/** One bit per public post, one byte per tick. Never sample the animation
 * frames: at 4x they can skip many changes of hands. There is no information
 * about the position of any opposing unit here. An incomplete game loaded
 * from a checkpoint cannot supply a comparison from the start. */
export class PostControl {
  private record: Uint8Array;
  private through = 0;
  constructor(seconds: number) {
    this.record = new Uint8Array(seconds * 20);
  }
  capture(now: number, posts: readonly { leader: number }[]) {
    if (now !== this.through + 1 || now > this.record.length) return;
    let held = 0;
    for (let i = 0; i < posts.length; i++) if (posts[i].leader === 0) held |= 1 << i;
    this.record[this.through++] = held;
  }
  truncate(tick: number) {
    this.through = Math.min(tick, this.through);
  }
  complete(tick: number) {
    if (tick > 0 && tick === this.through) return this.record.slice(0, tick);
  }
}

function seconds(ticks: number) {
  return (ticks > 0 ? '+' : ticks < 0 ? '−' : '') + Math.abs(ticks) / 20 + 's';
}

/** Compare actual friendly control up to the first finish, even when the
 * winner changes. A longer battle must not earn credit for running longer. */
export function comparePosts(runs: Map<string, Uint8Array>) {
  const wait = runs.get('Wait for losses'),
    early = runs.get('Send now'),
    delegated = runs.get('Delegated');
  const change = wait ?? early,
    reference = delegated ?? early;
  if (!change || !reference || change === reference) return '';
  const through = Math.min(change.length, reference.length);
  const delta = (mask: number) => {
    let n = 0;
    for (let i = 0; i < through; i++) n += Number(!!(change[i] & mask)) - Number(!!(reference[i] & mask));
    return seconds(n);
  };
  const label = (wait ? 'Waiting' : 'Sending now') + ' vs ' + (delegated ? 'delegating' : 'sending now');
  return (
    label +
    ' through ' +
    commandTime(through) +
    (through % 20 ? '.' + String((through % 20) * 5).padStart(2, '0') : '') +
    '\nTime held · West ' +
    delta(1) +
    ' · Center ' +
    delta(2)
  );
}
