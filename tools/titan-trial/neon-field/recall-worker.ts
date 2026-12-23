/** Reconstruct how far back each slot needed to look. For a changed choice,
 * test only its index. Always carry forward the real policy's next memory. */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { digestState } from '@battlelab/simulation-core';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { initial } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { type Large, play } from './large.js';
import { difference } from './history.js';

type Input = Parameters<Council['pick']>;
type Job = {
  index: number;
  start: Large;
  arm: 'yes' | 'no';
  tick: number;
  slot: number | null;
  negative: boolean;
};
const net = policyFor('neural-v2');
function choice(input: Input, state: number[] | undefined) {
  const [b, s, d, u, m] = input;
  return net.pick(b, s, d, u, m, state);
}
function describe(p: Input[4][number]) {
  return { action: p.id, focus: 'focus' in p ? p.focus : -1 };
}
function remember(args: Input, prior: Input[]) {
  const [b, slot, , , , state] = args;
  assert(b.v.vision === 'fair-reports');
  const index = prior.filter(([, s]) => s === slot);
  let priorState: number[] | undefined;
  for (const row of index) {
    assert(row[0].v.side === b.v.side && row[0].v.tick < b.v.tick);
    assert.deepEqual(row[5] ?? initial(slot), priorState ?? initial(slot));
    priorState = choice(row, priorState).memory;
  }
  assert.deepEqual(priorState ?? initial(slot), state ?? initial(slot));
  const natural = net.pick(...args);
  function predict(order: Input[]) {
    let prev: number[] | undefined;
    for (const row of order) prev = choice(row, prev).memory;
    return choice(args, prev);
  }
  const suffix = Array.from({ length: index.length + 1 }, (_, n) => predict(index.slice(index.length - n)));
  assert.deepEqual(suffix.at(-1), natural);
  const picks = suffix.map((x) => x.index);
  const lastMismatch = picks.reduce((last, i, k) => (i !== natural.index ? k : last), -1);
  return {
    slot,
    input: digestState(args),
    normal: natural.index,
    choices: args[4].map(describe),
    next: digestState(natural.memory!),
    times: index.map((q) => q[0].v.tick),
    picks,
    need: lastMismatch + 1,
    reverse: predict(index.slice().reverse()).index,
  };
}
function game(job: Job, replace: boolean) {
  const inputs: Input[] = [];
  const votes: ReturnType<typeof remember>[] = [];
  const before = job.start.seat;
  let used = 0;
  const result = play(
    job.start,
    job.arm === 'yes' ? 'transfer' : 'no-transfer',
    undefined,
    (args, normal) => {
      const [b, slot] = args;
      if (b.v.side !== before || b.v.tick !== job.tick) return normal.index;
      const copy = structuredClone(args);
      const check = remember(copy, inputs);
      assert.deepEqual(args, copy);
      assert.equal(check.normal, normal.index);
      assert.equal(check.next, digestState(normal.memory!));
      votes.push(check);
      if (!replace || slot !== job.slot) return normal.index;
      used++;
      return check.picks[0];
    },
    (args) => {
      if (args[0].v.tick < job.tick) inputs.push(args);
    },
  );
  assert.equal(used, Number(replace));
  const { history, ending: e, receipt, census } = result;
  const summary = {
    digest: e.finalDigest,
    receipt,
    life: census,
    winner: e.winner,
    score: e.seatWon,
    reason: e.reason,
    control: e.controlTicks,
    work: history
      .review(job.tick)
      [before].map(({ tick: _, ...w }) => w)
      .sort((a, b) => a.unit - b.unit),
  };
  return { summary, votes, history };
}
export function assess(job: Job) {
  const a = game(job, false);
  const tested = job.slot !== null;
  const changes = a.votes.filter((v) => v.normal !== v.picks[0]).map((v) => v.slot);
  if (job.negative) assert(tested && !changes.length);
  else if (tested) assert.deepEqual(changes, [job.slot]);
  else assert.deepEqual(changes, []);
  if (!tested) return { job, votes: a.votes, stock: a.summary };
  const b = game(job, true);
  const diff = difference(a.history, b.history, job.start.seat);
  const old = a.votes.find((x) => x.slot === job.slot);
  assert(old);
  assert.deepEqual(
    b.votes.find((x) => x.slot === job.slot),
    old,
  );
  if (job.slot !== -1) assert.deepEqual(a.votes, b.votes);
  for (const side of [0, 1]) {
    const prefix = (g: typeof a) =>
      g.history.work[side].filter(
        (w) => w.tick < job.tick || (w.tick === job.tick && side !== job.start.seat),
      );
    assert.deepEqual(prefix(a), prefix(b));
  }
  assert.deepEqual(a.history.frames.slice(0, job.tick - 1), b.history.frames.slice(0, job.tick - 1));
  if (job.negative) {
    assert.deepEqual(a.summary, b.summary);
    assert(Object.values(diff).every((x) => x === null));
  } else {
    assert.equal(diff.own, job.tick);
    assert(!diff.reply || diff.reply > job.tick);
    for (const v of Object.values(diff)) assert(v === null || v >= job.tick);
  }
  return { job, votes: a.votes, stock: a.summary, altered: b.summary, diff };
}
for await (const line of createInterface({ input: process.stdin }))
  console.log(JSON.stringify(assess(JSON.parse(line))));
