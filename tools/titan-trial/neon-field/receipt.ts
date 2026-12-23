/** Recheck each life cycle and remove only delivered messages in a copy
 * of the same review. No changed plan or observation can reach the game. */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, planCommand } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { directivesFor } from '../../../packages/simulation-core/src/v3/chain/general.js';
import type { Board, CommandState } from '../../../packages/simulation-core/src/v3/chain/types.js';
import { play as local, type Small } from './small.js';
import { play as front, type Large, type Consult } from './large.js';
import { difference, type History } from './history.js';

const trained = policyFor('neural-v2');
type Input = { board: Board; prior?: CommandState };
function snap(job: Large, branch: 'transfer' | 'no-transfer') {
  const boards = new Map<string, Input>();
  const watch: Consult = (b, prior) => {
    const key = b.v.tick + '/' + b.v.side;
    if (boards.has(key)) return;
    boards.set(key, structuredClone({ board: b, prior }));
  };
  const result = front(job, branch, watch);
  return { boards, ...result };
}

function plan({ board: b, prior }: Input, seat: ArmyId) {
  const { plan, chain } = planCommand(b, prior, b.v.side === seat ? trained : scripted);
  return {
    choices: chain.choices,
    action: chain.directive,
    reason: chain.goal,
    sector: chain.commanders.map((c) => ({ members: c.members, choices: c.choices, duty: c.duty })),
    offered: directivesFor(b).map((p) => [p.id, p.focus]),
    lead: chain.score - chain.runnerUp,
    focus: chain.focus,
    tactics: chain.commanders.map((c) => c.tactic),
    jobs: plan.assignments
      .map((o) => ({
        unit: o.groupIndex,
        post: o.post,
        task: o.task,
        method: o.method,
        partner: o.partner,
        x: o.x,
        z: o.z,
      }))
      .sort((x, y) => x.unit - y.unit),
  };
}
function work(history: History, tick: number, side: number) {
  return history
    .review(tick)
    [side].map(({ unit, post, task, method, partner, x, z }) => ({ unit, post, task, method, partner, x, z }))
    .sort((x, y) => x.unit - y.unit);
}
type Omission = number | 'sight' | 'messages' | 'all' | 'general-memory' | 'local-memory' | 'memory';
function remove(input: Input, i: Omission) {
  const copy = structuredClone(input),
    { board: b } = copy;
  if (i === 'sight' || i === 'all') {
    delete b.contact;
    b.v.groups = b.v.groups.filter((g) => g.relation === 'own');
    b.v.other.present = 0;
    for (const q of b.v.zones) q.other = 0;
  } else if (typeof i === 'number') {
    assert.equal(b.v.dispatches.splice(i, 1).length, 1);
  }
  if (i === 'all' || i === 'messages') b.v.dispatches = [];
  if (copy.prior && (i === 'general-memory' || i === 'memory')) delete copy.prior.memory;
  if (copy.prior && (i === 'local-memory' || i === 'memory'))
    for (const c of copy.prior.commanders) delete c.memory;
  return copy;
}
function ablate(r: ReturnType<typeof snap>, t: number, side: ArmyId, seat: ArmyId) {
  const input = r.boards.get(t + '/' + side);
  const expected = work(r.history, t, side);
  if (!input) return { forced: true, jobs: expected };
  const b = input.board,
    prior = digestState(input);
  assert.equal(b.v.side, side);
  assert.equal(b.v.tick, t);
  assert.equal(b.v.vision, 'fair-reports');
  const original = plan(input, seat);
  assert.deepEqual(original.jobs, expected);
  assert.deepEqual(plan(structuredClone(input), seat), original);
  const mail = b.v.dispatches.map((d) => ({
    source: d.source,
    cause: d.cause,
    observed: d.observed,
    received: d.arrives,
  }));
  const signals = [...(b.contact ? [b.contact] : []), ...mail];
  for (const m of signals) {
    assert(m.observed <= m.received && m.received <= t && b.units.some((u) => u.index === m.source));
  }
  const changes = (i: Omission) => {
    const q = plan(remove(input, i), seat);
    return {
      omit: i,
      action: q.action,
      focus: q.focus,
      tactics: q.tactics,
      offered: q.offered.some(([name, slot]) => name === original.action && slot === original.focus),
      work: digestState(q.jobs) !== digestState(original.jobs),
      command:
        q.action !== original.action ||
        q.focus !== original.focus ||
        q.tactics.join() !== original.tactics.join(),
      jobs: q.jobs,
    };
  };
  const removed = [
    ...mail.map((_, j) => changes(j)),
    ...(mail.length ? [changes('messages')] : []),
    ...(b.contact ? [changes('sight')] : []),
    ...(side === seat ? [changes('general-memory'), changes('local-memory'), changes('memory')] : []),
    changes('all'),
  ];
  assert.equal(digestState(input), prior);
  if (!signals.length) assert(!removed.at(-1)!.work && !removed.at(-1)!.command);
  return {
    forced: false,
    original,
    mail,
    sight: b.contact ?? null,
    situation: b.units.map((u) => ({
      unit: u.index,
      slot: u.sector,
      available: u.available,
      reserve: u.heldBack,
      free: !u.committed && !u.protected,
      age: t - u.lastAssigned,
      people: u.people,
      role: u.role,
      stalled: u.stalled,
      energy: u.energy,
      stress: u.stress,
    })),
    removed,
  };
}
function correction(job: Small | Large) {
  if (!('rival' in job)) {
    const run = (k: 'learned' | 'scripted' | 'once') => {
      const p = local(job, k);
      return { digest: p.result.finalDigest, receipt: p.receipt, life: p.census };
    };
    return { job, learned: run('learned'), scripted: run('scripted'), once: run('once') };
  }
  const yes = snap(job, 'transfer'),
    eligible = !!yes.at.choice;
  const row = (p: typeof yes) => ({ digest: p.ending.finalDigest, receipt: p.receipt, life: p.census });
  if (!eligible) return { job, eligible, no: row(yes) };
  const no = snap(job, 'no-transfer');
  assert.deepEqual(no.at, yes.at);
  const seat = job.seat,
    rival = (1 - seat) as ArmyId;
  const diff = difference(yes.history, no.history, seat);
  const end = Math.min(yes.ending.endTick, no.ending.endTick);
  let counter: number | null = null;
  if (diff.reply) {
    for (let t = diff.reply + 100; t <= end; t += 100) {
      if (digestState(work(yes.history, t, seat)) !== digestState(work(no.history, t, seat))) {
        counter = t;
        break;
      }
    }
  }
  const inspect = (tick: number | null, side: ArmyId) =>
    tick === null
      ? null
      : {
          tick,
          side,
          yes: ablate(yes, tick, side, seat),
          no: ablate(no, tick, side, seat),
        };
  return {
    job,
    eligible,
    no: row(no),
    yes: row(yes),
    first: diff,
    reply: inspect(diff.reply, rival),
    counter: inspect(counter, seat),
  };
}
for await (const line of createInterface({ input: process.stdin }))
  console.log(JSON.stringify(correction(JSON.parse(line))));
