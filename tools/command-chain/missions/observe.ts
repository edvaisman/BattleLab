/** Each branch begins at a real review from the ordinary deterministic run.
 * Observed outcomes are private training targets. The voting policy never
 * sees this observer, the saved state or another branch's orders. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { SeededRng } from '../../../packages/simulation-core/src/rng.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { chooser, dispatch, reference, result, setup, type Fixture } from '../field-menu.js';
import { describe, type Features } from './input.js';

type Dispatch = ReturnType<typeof dispatch>;
type Save = ReturnType<BattleSimulation['captureSnapshot']>;
type Entry = { slot: number; index: number; duty: string; names: string[]; features: Features };
const both = [0, 1] as const;

function point(w: BattleSimulation) {
  const s = w.mission!.current.score;
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    points: s.controlTicks?.slice() ?? [0, 0],
    present: s.present.slice(),
  };
}
function review(full: Dispatch[], side: number, slot: number) {
  const own = full[side];
  const units = own.members![slot];
  const changes = own.work.filter((o) => units.includes(o.j));
  const rest = own.work.filter((o) => !units.includes(o.j));
  const outside = digestState([full[1 - side], { ...own, work: rest }]);
  return { units, orders: digestState(changes), assignments: changes.length, outside };
}

class Window {
  readonly positions: number[][] = [];
  readonly measurements: ReturnType<typeof pointWithLocal>[] = [];
  private inside = 0;
  constructor(
    readonly tick: number,
    readonly units: number[],
    readonly side: number,
  ) {}
  get finished() {
    return this.measurements.length === 2;
  }
  update(w: BattleSimulation) {
    if (this.finished) return;
    const duration = w.tick - this.tick + 1;
    assert(duration >= 1 && duration <= 600);
    const field = w.mission!.current;
    for (const j of this.units) {
      this.inside += field.groups[j].field!.inside;
      if (w.tick % 5 === 0) {
        const f = w.formations[j];
        this.positions.push([w.tick, j, f.centroidX, f.centroidZ]);
      }
    }
    if (duration === 100 || duration === 600 || w.winnerArmyId >= 0) {
      const initial = this.units.reduce((n, j) => n + w.formations[j].initialCount, 0);
      const sample = pointWithLocal(w, duration, initial, this.inside);
      this.measurements.push(sample);
      if (w.winnerArmyId >= 0 && !this.finished) this.measurements.push(sample);
    }
  }
  read() {
    assert(this.finished);
    return { samples: this.measurements, motion: digestState(this.positions) };
  }
}
function pointWithLocal(w: BattleSimulation, duration: number, initial: number, inside: number) {
  return { ...point(w), duration, initial, inside, world: w.getStateDigest() };
}
type Sample = {
  save: Save;
  prefix: string;
  start: ReturnType<typeof point>;
  ticket: Entry;
  input: string;
  selection: ReturnType<typeof review>;
  normal: Window;
  window: number;
};

export function observeMission(job: Fixture) {
  const { seat } = job;
  const rng = new SeededRng('mission/' + [job.id, job.seed, job.rival, seat].join('/'));
  const targets = [20, 520, 1020, 1520].map((t) => t + 100 * Math.floor(rng.next() * 5));
  const ordinary = chooser(job, reference, 'released');
  const samples: Sample[] = [];
  const planned: number[] = [];
  const options: Entry[] = [];
  const receipts: string[] = [];
  const work: Dispatch[] = [];
  let recording = false;
  let requested: { slot: number; index: number } | undefined;
  let changed = 0;
  const actor: Council = {
    fingerprint: ordinary.fingerprint,
    pick(...args) {
      const p = ordinary.pick(...args);
      if (!recording) return p;
      const [b, slot, duty, , menu] = args;
      assert.equal(b.v.vision, 'fair-reports');
      receipts.push(digestState([args, p]));
      if (b.v.side !== seat || slot < 0) return p;
      assert(menu.length > 1);
      options.push({ slot, index: p.index, duty, names: menu.map((x) => x.id), features: describe(args) });
      if (requested?.slot !== slot) return p;
      assert(menu[requested.index]);
      changed++;
      return { ...p, index: requested.index };
    },
  };
  const w = new BattleSimulation(setup(job), false, undefined, undefined, actor, () => {
    if (recording) for (const arm of both) work[arm] = dispatch(w, arm);
  });
  const limit = w.mission!.spec.seconds * 20;
  const advance = () => {
    recording = true;
    changed = work.length = receipts.length = options.length = 0;
    w.step();
    recording = false;
    assert.equal(work.length, 2);
  };
  const input = () => digestState([receipts, options]);
  while (w.winnerArmyId < 0 && w.tick < limit) {
    const t = w.tick + 1;
    const win = Math.floor((t - 20) / 500);
    if (
      w.tick % 100 === 19 &&
      win >= 0 &&
      win < targets.length &&
      t >= targets[win] &&
      !planned.includes(win)
    ) {
      const save = w.captureSnapshot(),
        start = point(w);
      const prefix = w.getStateDigest();
      advance();
      if (options.length) {
        const ticket = options[Math.floor(rng.next() * options.length)];
        const selection = review(work, seat, ticket.slot);
        const normal = new Window(t, selection.units, seat);
        samples.push({ save, prefix, start, ticket, input: input(), selection, normal, window: win });
        planned.push(win);
      }
    } else w.step();
    for (const s of samples) s.normal.update(w);
  }
  const base = result(w, seat);
  const army = w.mission!.current.initial.slice();
  const target = w.mission!.spec.sustain * 20;
  const decisions = samples.map(
    ({ prefix, start, save, input: before, ticket, normal, selection, window }) => {
      const { slot, names, index } = ticket;
      const original = normal.read();
      const branches = names.map((_name, i) => {
        w.restoreSnapshot(save);
        assert.equal(w.getStateDigest(), prefix, 'Checkpoint changed');
        requested = { slot, index: i };
        advance();
        assert.equal(changed, 1);
        assert.equal(input(), before, 'Different observations or memory');
        const current = review(work, seat, slot);
        assert.deepEqual(current.units, selection.units);
        assert.equal(current.outside, selection.outside, 'Other work changed in same review');
        const trial = new Window(w.tick, current.units, seat);
        trial.update(w);
        while (!trial.finished) {
          assert(w.tick < limit && w.winnerArmyId < 0);
          w.step();
          trial.update(w);
        }
        const outcome = trial.read();
        if (i === index) {
          assert.deepEqual(current, selection);
          assert.deepEqual(outcome, original, 'Natural replay changed');
        }
        return { orders: current.orders, assignments: current.assignments, ...outcome };
      });
      return { window, start, prefix, input: before, outside: selection.outside, ...ticket, branches };
    },
  );
  return { ...job, target, army, base, targets, decisions };
}
