import { SUPPLY_POSTS } from '@battlelab/scenario-schema';
import { LifecycleState, unpackLifecycle, type BattleSimulation } from '@battlelab/simulation-core';
import { exactCommandTime } from '../command/fieldReply.js';

/** Friendly people physically inside the requested post at the call. A
 * formation may already be passing through it on the way to another post.
 * This is only for the side 0 decision comparison, outside the simulation. */
export type CallCount = {
  source: number;
  tick: number;
  unit: number;
  post: number;
  inside: number;
  people: number;
};

export function countResponders(w: BattleSimulation): CallCount[] {
  const state = w.mission;
  if (!state?.spec.supply || !state.current.reinforcements) return [];
  const counts: CallCount[] = [];
  for (const r of state.current.reinforcements) {
    const f = w.formations[r.unit];
    if (r.status !== 'called' || r.at !== w.tick || r.signal?.tick !== w.tick || f.armyId !== 0) continue;
    const post = SUPPLY_POSTS[r.post];
    let inside = 0;
    for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j++) {
      if (unpackLifecycle(w.identityPacked[j]) !== LifecycleState.ALIVE || state.carried[j]) continue;
      const x = w.kinematicsA[j * 4] - post.x,
        z = w.kinematicsA[j * 4 + 1] - post.z;
      if (x * x + z * z <= post.radius * post.radius) inside++;
    }
    counts.push({ source: r.source, tick: w.tick, unit: r.unit, post: r.post, inside, people: f.aliveCount });
  }
  return counts;
}

/** One bit per public post, one byte per tick. Never sample the animation
 * frames: at 4x they can skip many changes of hands. There is no information
 * about the position of any opposing unit here. An incomplete game loaded
 * from a checkpoint cannot supply a comparison from the start. */
export class PostControl {
  private record: Uint8Array;
  private through = 0;
  private calls: CallCount[] = [];
  constructor(seconds: number) {
    this.record = new Uint8Array(seconds * 20);
  }
  capture(now: number, posts: readonly { leader: number }[]) {
    if (now !== this.through + 1 || now > this.record.length) return;
    let held = 0;
    for (let i = 0; i < posts.length; i++) if (posts[i].leader === 0) held |= 1 << i;
    this.record[this.through++] = held;
  }
  onCall(w: BattleSimulation) {
    this.calls.push(...countResponders(w));
  }
  callCounts(tick: number) {
    if (!this.calls.length) return;
    return this.calls.filter((c) => c.tick <= tick);
  }
  truncate(tick: number) {
    this.calls = this.calls.filter((c) => c.tick <= tick);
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
  const cavalry = runs.get('Cavalry'),
    spears = runs.get('Spears');
  const change = cavalry ?? spears ?? wait ?? early,
    reference = cavalry && spears ? spears : (delegated ?? early);
  if (!change || !reference || change === reference) return '';
  const through = Math.min(change.length, reference.length);
  const delta = (mask: number) => {
    let n = 0;
    for (let i = 0; i < through; i++) n += Number(!!(change[i] & mask)) - Number(!!(reference[i] & mask));
    return seconds(n);
  };
  const label =
    (cavalry ? 'Cavalry' : spears ? 'Spears' : wait ? 'Waiting' : 'Sending now') +
    ' vs ' +
    (reference === spears ? 'spears' : reference === delegated ? 'delegating' : 'sending now');
  return (
    label +
    ' through ' +
    exactCommandTime(through) +
    '\nTime held · West ' +
    delta(1) +
    ' · Center ' +
    delta(2)
  );
}
