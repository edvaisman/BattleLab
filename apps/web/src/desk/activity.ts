/** Passive counters for the standing-order comparison. Nothing from this file
 * enters a council, saved simulation, or an in-progress player's board. */
import type { BattleSimulation } from '@battlelab/simulation-core';
import type { Intent } from '../../../../packages/simulation-core/src/v3/policy.js';
import type { Standing } from './standing.js';
import { check, type Setup } from './rules.js';

const horizon = 400;
export type Sample = {
  tick: number;
  at: number;
  x: number;
  z: number;
  inside: number;
  alive: number;
  available: boolean;
  intent: Intent;
  spent: number;
  supported: number;
  blocks: number;
};
export type Line = {
  intent: Intent;
  duration: number;
};
export type Activity = {
  secondsInside: number;
  meanInside: number;
  from: number;
  present: number;
  fired: number;
  support: number;
  blocked: number;
  travel: number;
  nearest?: number;
  originalPost?: number;
  sequence: Line[];
};
type Reason = 'paired' | 'reassigned' | 'unavailable' | 'ending' | 'limit';
export type Matched = {
  unit: number;
  start: number;
  ticks: number;
  stop: [Reason, Reason];
  now: Activity;
  then: Activity;
};

function read(w: BattleSimulation, unit: number): Sample {
  const g = w.mission!.current.groups[unit],
    f = w.formations[unit];
  const { inside, stats } = g.field!;
  return {
    tick: w.tick,
    at: g.assignedAt,
    x: f.centroidX,
    z: f.centroidZ,
    inside,
    alive: f.aliveCount,
    available: !!f.aliveCount && !f.isRouting && g.rally?.phase !== 'reforming',
    intent: g.intent,
    spent: g.stats.spent,
    supported: stats.supported,
    blocks: g.stats.blocks,
  };
}

// The first entry is the last completed tick before the review. Stop before
// mixing a later order or a retreat into this order's execution window.
function extent(samples: Sample[], start: number) {
  check(samples.length >= 2 && samples[0].tick === start - 1);
  for (let j = 1; j < samples.length; j++) {
    const s = samples[j];
    check(s.tick === start + j - 1);
    if (!s.available) return { ticks: j - 1, stop: 'unavailable' } as const;
    if (s.at !== samples[1].at) return { ticks: j - 1, stop: 'reassigned' } as const;
  }
  const ticks = samples.length - 1;
  check(ticks <= horizon);
  return { ticks, stop: ticks === horizon ? 'limit' : 'ending' } as const;
}

function measure(rows: Sample[], ticks: number): Activity {
  const before = rows[0],
    last = rows[ticks];
  let inside = 0,
    occupied = 0,
    travel = 0;
  const sequence: Line[] = [];
  for (let j = 1; j <= ticks; j++) {
    const a = rows[j],
      previous = rows[j - 1];
    if (j > 1) travel += Math.hypot(a.x - previous.x, a.z - previous.z);
    inside += a.inside;
    occupied += Number(a.inside > 0);
    if (!sequence.length || sequence.at(-1)!.intent !== a.intent)
      sequence.push({ intent: a.intent, duration: 0 });
    sequence.at(-1)!.duration++;
  }
  const fired = last.spent - before.spent,
    support = last.supported - before.supported,
    blocked = last.blocks - before.blocks;
  check(fired >= support && support >= 0 && blocked >= 0 && inside >= 0 && Number.isFinite(travel));
  return {
    secondsInside: occupied / 20,
    meanInside: ticks ? inside / ticks : 0,
    from: before.alive,
    present: last.alive,
    fired,
    support,
    blocked,
    travel,
    sequence,
  };
}
export function matchSamples(unit: number, start: number, a: Sample[], b: Sample[]): Matched {
  const now = extent(a, start),
    then = extent(b, start);
  check(JSON.stringify(a[0]) === JSON.stringify(b[0]), 'Formation history differs before the instruction.');
  const ticks = Math.min(now.ticks, then.ticks);
  return {
    unit,
    start,
    ticks,
    stop: [now.ticks === ticks ? now.stop : 'paired', then.ticks === ticks ? then.stop : 'paired'],
    now: measure(a, ticks),
    then: measure(b, ticks),
  };
}

export function nearest(rows: Sample[], ticks: number, goal?: { destX: number; destZ: number }) {
  if (!ticks || !goal) return undefined;
  check(ticks > 0 && ticks < rows.length);
  let near = Infinity;
  for (let j = 1; j <= ticks; j++)
    near = Math.min(near, Math.hypot(rows[j].x - goal.destX, rows[j].z - goal.destZ));
  check(Number.isFinite(near));
  return near;
}
export class ActivityLog {
  private units = new Map<number, Sample[]>();
  record(w: BattleSimulation, side: Setup['side'], order: number | undefined) {
    if (order === undefined) {
      if (w.tick % 100 !== 19) return;
      for (const f of w.formations) if (f.armyId === side) this.units.set(f.index, [read(w, f.index)]);
      return;
    }
    if (w.tick >= order + horizon) return;
    for (const [i, samples] of this.units) samples.push(read(w, i));
  }
  compare(previous: ActivityLog, s: Standing, receiving = false) {
    if (!s.order || (!receiving && !s.order.changed)) return [];
    const units = new Set([
      ...s.order.transfers.map((t) => t.unit),
      ...s.assigned.map((t) => t.unit),
      ...s.without.map((t) => t.unit),
    ]);
    const start = s.order.tick;
    return [...units].map((unit) => {
      const a = this.units.get(unit),
        b = previous.units.get(unit);
      check(a && b);
      const result = matchSamples(unit, start, a, b);
      result.now.nearest = nearest(
        a,
        result.ticks,
        s.execution.find((m) => m.unit === unit),
      );
      result.then.nearest = nearest(
        b,
        result.ticks,
        s.ordinary.find((m) => m.unit === unit),
      );
      if (receiving)
        result.now.originalPost = nearest(
          a,
          result.ticks,
          s.ordinary.find((m) => m.unit === unit),
        );
      return result;
    });
  }
}
