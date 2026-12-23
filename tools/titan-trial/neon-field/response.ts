/** Did the next order depend on the earlier one? All interventions are
 * menu indices at scheduled reviews in an isolated offline continuation. */
import assert from 'node:assert/strict';
import { digestState } from '@battlelab/simulation-core';
import { planCommand, scripted } from '../../../packages/simulation-core/src/v3/chain/review.js';
import type { Board, CommandState } from '../../../packages/simulation-core/src/v3/chain/types.js';
import { difference } from './history.js';
import { play, type Large, type Redirect } from './large.js';

type Test = 'stock' | 'rival' | 'ours' | 'both' | 'spread';
type Job = {
  start: Large;
  transfer: boolean;
  first: number;
  reply: number | null;
  counter: number | null;
  special: boolean;
};
export function instruction(job: Job, test: Test, side: number, tick: number, slot: number) {
  if (slot === -1) {
    if ((test === 'rival' || test === 'both') && side !== job.start.seat && tick === job.reply)
      return 'continue';
    if ((test === 'ours' || test === 'both') && side === job.start.seat && tick === job.counter)
      return 'continue';
  }
  if (
    test === 'spread' &&
    slot === 1 &&
    side === job.start.seat &&
    job.special &&
    job.transfer &&
    tick === job.counter
  )
    return 'spread';
}

/** Sensitivity only. Never mutates the actual board or a live order. */
function pressure(source: Board, prior: CommandState | undefined) {
  const before = digestState([source, prior]);
  const b = source,
    wing = b.units.find((u) => u.id === 'side1_8')!;
  assert(wing.index === 17 && wing.role === 'warden' && b.v.side === 1 && b.v.tick === 1420 && b.contact);
  const rows = [];
  for (const stress of [wing.stress, 0.419999, 0.42, 0.420001]) {
    for (const sight of [true, false]) {
      const board = structuredClone(b);
      board.units.find((u) => u.index === wing.index)!.stress = stress;
      if (!sight) {
        delete board.contact;
        board.v.groups = board.v.groups.filter((g) => g.relation === 'own');
        board.v.other.present = 0;
        for (const z of board.v.zones) z.other = 0;
      }
      const { chain, plan } = planCommand(board, prior, scripted);
      rows.push({
        stress,
        sight,
        action: chain.directive,
        focus: chain.focus,
        lead: chain.score - chain.runnerUp,
        work: plan.assignments.map((a) => ({
          unit: a.groupIndex,
          post: a.post,
          method: a.method,
          partner: a.partner,
        })),
      });
    }
  }
  assert.equal(digestState([source, prior]), before);
  return rows;
}

type Vote = {
  tick: number;
  side: number;
  slot: number;
  input: string;
  choices: string[];
  normal: number;
  index: number;
  next: string | null;
};
function path(job: Job, test: Test) {
  const votes: Vote[] = [];
  let readiness: ReturnType<typeof pressure> | undefined;
  const adjust: Redirect = (args, normal) => {
    const [b, slot, , , choices] = args;
    const { tick, side } = b.v;
    if (tick !== job.reply && tick !== job.counter) return normal.index;
    const seek = instruction(job, test, side, tick, slot);
    const names = choices.map((o) => o.id);
    let index = normal.index;
    if (seek) {
      const options = names.flatMap((name, i) => (name === seek ? [i] : []));
      assert.equal(options.length, 1, 'Missing or ambiguous alternative');
      index = options[0];
    }
    votes.push({
      tick,
      side,
      slot,
      input: digestState([args, normal]),
      choices: names,
      normal: normal.index,
      index,
      next: normal.memory ? digestState(normal.memory) : null,
    });
    return index;
  };
  const result = play(
    job.start,
    job.transfer ? 'transfer' : 'no-transfer',
    (b, prior) => {
      if (job.special && test === 'stock' && !readiness && b.v.side === 1 && b.v.tick === 1420)
        readiness = pressure(b, prior);
    },
    adjust,
  );
  assert.equal(result.at.choice!.tick, job.first);
  if (job.special && test === 'stock') assert(readiness);
  const { history, receipt, ending, census } = result;
  const summary = {
    test,
    votes,
    readiness,
    input: result.at.input,
    receipt,
    census,
    winner: ending.winner,
    points: ending.seatWon,
    ticks: ending.endTick,
    reason: ending.reason,
    control: ending.controlTicks,
    digest: ending.finalDigest,
    reviews: [job.reply, job.counter].map((t) => (t && t <= ending.endTick ? history.review(t) : null)),
  };
  return { history, summary };
}

const id = (e: Vote) => [e.tick, e.side, e.slot].join('/');
type Pair = ReturnType<typeof path>;
function audit(job: Job, a: Pair, b: Pair) {
  const x = a.summary,
    y = b.summary;
  const changed = y.votes.filter((v) => v.normal !== v.index);
  const diff = difference(a.history, b.history, job.start.seat);
  assert.equal(x.input, y.input);
  if (!changed.length) {
    assert.deepEqual({ ...y, test: x.test, readiness: x.readiness }, x);
    assert(Object.values(diff).every((t) => t === null));
  } else {
    const f = changed[0];
    for (const v of y.votes) {
      if (v.tick > f.tick || (v.tick === f.tick && v.side === f.side && v.slot > f.slot)) continue;
      const ref = x.votes.find((m) => id(m) === id(v))!;
      assert.deepEqual({ ...v, index: v.normal }, ref);
    }
    for (const k of [0, 1]) {
      const earlier = (r: Pair) =>
        r.history.work[k].filter((e) => e.tick < f.tick || (e.tick === f.tick && k !== f.side));
      assert.deepEqual(earlier(a), earlier(b));
    }
    assert.deepEqual(a.history.frames.slice(0, f.tick - 1), b.history.frames.slice(0, f.tick - 1));
    for (const value of Object.values(diff)) assert(value === null || value >= f.tick);
  }
  return { ...y, changed: changed.map(id), diff };
}

export function branches(job: Job) {
  assert(job.reply && job.first < job.reply);
  if (job.counter) assert(job.counter > job.reply);
  if (job.special)
    assert(
      job.start.seed === 19000000 &&
        job.start.map === 'v3_contested_ridge' &&
        job.start.seat === 0 &&
        job.start.rival === 'daring-v1' &&
        job.reply === 1420 &&
        job.counter === 1520,
    );
  const primary = path(job, 'stock');
  const calculate = (test: Test) => audit(job, primary, path(job, test));
  const rival = calculate('rival');
  if (!job.counter) return { job, baseline: primary.summary, rival };
  const ours = calculate('ours'),
    both = calculate('both');
  const same = (a: typeof rival, b: typeof rival) => {
    assert.deepEqual({ ...a, test: b.test }, b);
  };
  // If the first substitution did nothing, the joint run has to reproduce
  // the single player substitution. Check the second one on its own path.
  if (!rival.changed.length) same(ours, both);
  if (!both.changed.some((k) => k.startsWith(job.counter + '/'))) same(rival, both);
  const spread = job.special && job.transfer ? calculate('spread') : undefined;
  if (spread) assert.deepEqual(spread.changed, ['1520/0/1']);
  return { job, baseline: primary.summary, rival, ours, both, spread };
}
