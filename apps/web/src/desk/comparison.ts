/** Worker-private evidence. The only way out is through close() at an
 * official ending. Neither the policies nor a restored live turn can see it. */
import { differences, type Consultation } from './reconsider.js';
import type { Chronicle } from './memory.js';
import type { Picks } from './plans.js';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { check, type Setup } from './rules.js';
import { finish, type Ending, type Debrief } from './report.js';
import type { Board, CommandState } from '../../../../packages/simulation-core/src/v3/chain/types.js';
import type { Draft } from './plans.js';

export type Work = {
  unit: number;
  slot: number;
  task: string;
  method?: string;
  partner: number;
  x: number;
  z: number;
};
export type Turn = { tick: number; units: Work[] };
export type Brief = {
  side: number;
  tick: number;
  sight?: { source: number; observed: number; received: number };
  messages: { source: number; observed: number; received: number; cause: string }[];
};
export type Replay = {
  councils: Brief[];
  groups: { unit: number; name: string; side: number; initial: number; kind: string }[];
  // One row per formation in scenario order (x, z, formation strength on the field).
  frames: { tick: number; bodies: Float32Array; score: [number, number] }[];
  orders: [Turn[], Turn[]];
  label: string;
  auto: boolean;
  focus: number;
  directive: string;
  tactics: string[];
  result: Ending;
  report: Debrief;
};
export type OrderDifference = { tick: number; now: Work[]; then: Work[] };
export type Comparison = {
  previous: Replay;
  own?: OrderDifference;
  rival?: OrderDifference;
  counter?: OrderDifference;
  motion?: number;
  lives?: number;
  casualties?: number;
  points?: number;
  until: number;
};
type Sample = { positions?: number[]; lives: string; casualties: string; points: string };
export type Complete = {
  movie: Replay;
  samples: Sample[];
  consultations: Map<number, Consultation>;
  history?: Chronicle;
  choices: Picks;
};

export class RecordGame {
  private frames: Replay['frames'] = [];
  private councils: Brief[] = [];
  private consultations = new Map<number, Consultation>();
  consult(b: Board, prior?: CommandState) {
    const { tick, side } = b.v;
    check(b.v.vision === 'fair-reports');
    if (this.councils.some((x) => x.side === side && x.tick === tick)) return;
    if (tick > this.start && this.collect)
      this.consultations.set(tick * 2 + side, structuredClone({ board: b, prior }));
    const messages = b.v.dispatches.map((d) => ({
      source: d.source,
      observed: d.observed,
      received: d.arrives,
      cause: d.cause,
    }));
    const sight = b.contact
      ? { source: b.contact.source, observed: b.contact.observed, received: b.contact.received }
      : undefined;
    for (const msg of [...messages, ...(sight ? [sight] : [])])
      check(
        b.units.some((u) => u.index === msg.source) && msg.observed <= msg.received && msg.received <= tick,
      );
    if (sight) check(tick - sight.observed < 120);
    this.councils.push({ side, tick, messages, sight });
  }
  private orders: Replay['orders'] = [[], []];
  private samples: Sample[] = [];
  constructor(
    private start: number,
    private side: Setup['side'],
    private choices: Picks = new Map(),
    private collect = true,
  ) {}
  observe(w: BattleSimulation) {
    const m = w.mission!.current;
    check(this.start + this.samples.length === w.tick);
    if (w.tick % 100 === 20) {
      for (const side of [0, 1] as const) {
        const v = m.generalDecision!.sides[side];
        check(v.vision === 'fair-reports' && v.lastReviewTick === w.tick && !v.neuralFallback);
        const units = v.recipients
          .filter((a) => a.accepted)
          .map((a) => {
            const g = m.groups[a.groupIndex],
              o = g.field!.order;
            check(!g.lock && w.formations[a.groupIndex].armyId === side && g.assignedAt === w.tick);
            return {
              unit: a.groupIndex,
              slot: o.issuer!.slot,
              task: a.task,
              method: o.method,
              partner: o.partner,
              x: g.goalX,
              z: g.goalZ,
            };
          })
          .sort((a, b) => a.unit - b.unit);
        this.orders[side].push({ tick: w.tick, units });
      }
    }
    const pts = m.score.controlTicks!;
    this.samples.push({
      positions: w.tick % 5 === 0 ? w.formations.flatMap((f) => [f.centroidX, f.centroidZ]) : undefined,
      casualties: w
        .getArmySummaries()
        .map((a) => a.casualties)
        .join('/'),
      lives: w.formations.map((f) => f.aliveCount).join('/'),
      points: pts.join('/'),
    });
    if (w.tick % 10 === 0 || w.winnerArmyId >= 0) {
      this.frames.push({
        tick: w.tick,
        bodies: Float32Array.from(w.formations.flatMap((f) => [f.centroidX, f.centroidZ, f.aliveCount])),
        score: [pts[this.side], pts[1 - this.side]],
      });
    }
  }
  close(w: BattleSimulation, names: string[], types: string[], draft: Draft, report: Debrief): Complete {
    check(w.winnerArmyId >= 0 && w.tick === this.frames.at(-1)?.tick && this.frames[0].tick === this.start);
    const groups = w.formations.map((f, i) => {
      check(f.index === i && names[i] && types[i]);
      return { unit: i, name: names[i], side: f.armyId, initial: f.initialCount, kind: types[i] };
    });
    const a = draft.army.options[draft.army.index];
    return {
      movie: {
        frames: this.frames,
        councils: this.councils,
        groups,
        orders: this.orders,
        result: finish(w, this.side),
        report,
        label: a.goal,
        focus: a.focus,
        directive: a.id,
        auto: draft.army.index === draft.army.normal && draft.commanders.every((c) => c.normal === c.index),
        tactics: draft.commanders.map((c) => c.options[c.index].id),
      },
      samples: this.samples,
      consultations: this.consultations,
      choices: new Map(this.choices),
    };
  }
}

function receipts(one: Turn[], two: Turn[], after = 0): OrderDifference | undefined {
  for (let i = 0; i < Math.min(one.length, two.length); i++) {
    const a = one[i],
      b = two[i];
    check(a.tick === b.tick);
    if (a.tick <= after) continue;
    const { before: then, after: now } = differences(b.units, a.units);
    if (now.length || then.length) return { tick: a.tick, now, then };
  }
}

export function compare(a: Complete, b: Complete, side: number): Comparison {
  const start = a.movie.frames[0].tick,
    n = Math.min(a.samples.length, b.samples.length);
  check(n > 0 && start === b.movie.frames[0].tick);
  const result: Comparison = {
    previous: b.movie,
    until: start + n - 1,
    own: receipts(a.movie.orders[side], b.movie.orders[side]),
    rival: receipts(a.movie.orders[1 - side], b.movie.orders[1 - side]),
  };
  if (result.rival) result.counter = receipts(a.movie.orders[side], b.movie.orders[side], result.rival.tick);
  for (let i = 0; i < n; i++) {
    const x = a.samples[i],
      y = b.samples[i];
    if (!result.motion && x.positions?.some((p, k) => p !== y.positions![k])) result.motion = start + i;
    if (!result.casualties && x.casualties !== y.casualties) result.casualties = start + i;
    if (!result.lives && x.lives !== y.lives) result.lives = start + i;
    if (!result.points && x.points !== y.points) result.points = start + i;
  }
  return result;
}
