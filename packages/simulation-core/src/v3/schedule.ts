/** Tick order is part of policy version 1. One pending review per group.
 * Explicit player commands have their own dated tape and never enter this queue. */
export function schedule(count: number) {
  return {
    pending: Array<number>(count).fill(-1),
    jobs: [] as number[],
    reviews: 0,
    coalesced: 0,
    maxPending: 0,
    lastDelay: 0,
    peakDelay: 0,
    served: 0,
    maxServed: 0,
  };
}
export type Schedule = ReturnType<typeof schedule>;
export function request(q: Schedule, id: number, tick: number) {
  if (q.pending[id] !== -1) {
    q.coalesced++;
    return;
  }
  q.pending[id] = tick;
  q.jobs.push(id);
  q.maxPending = Math.max(q.maxPending, q.jobs.length);
}
type Roster = readonly { armyId: 0 | 1 }[];
export function review(q: Schedule, tick: number, run: (id: number) => void, quota = 8, paired?: Roster) {
  const phase = (tick - 1) % 10;
  if (paired) {
    // Corresponding groups enter review on the same tick, even with unequal
    // teams or when the author saved all groups on one team first.
    let a = 0, b = 0;
    for (let id = 0; id < paired.length; id++) {
      const ordinal = paired[id].armyId ? b++ : a++;
      if (ordinal % 10 === phase) request(q, id, tick);
    }
  } else for (let id = phase; id < q.pending.length; id += 10) request(q, id, tick);
  drain(q, tick, run, quota, paired);
}
export function drain(q: Schedule, tick: number, run: (id: number) => void, quota: number, paired?: Roster) {
  q.served = 0;
  q.lastDelay = 0;
  let turn = tick & 1;
  for (let i = 0; i < quota && q.jobs.length; i++) {
    // Preserve age and within-team FIFO. Split ties, borrowing a free slot
    // if the other side has no work of that age. Never enlarge the budget.
    let at = 0;
    if (paired && paired[q.jobs[0]].armyId !== turn) {
      const age = q.pending[q.jobs[0]];
      for (let j = 1; j < q.jobs.length && q.pending[q.jobs[j]] === age; j++) {
        if (paired[q.jobs[j]].armyId === turn) {
          at = j;
          break;
        }
      }
    }
    const id = at ? q.jobs.splice(at, 1)[0] : q.jobs.shift()!;
    if (paired) turn = 1 - paired[id].armyId;
    q.lastDelay = Math.max(q.lastDelay, tick - q.pending[id]);
    q.pending[id] = -1;
    run(id);
    q.served++;
    q.reviews++;
  }
  q.maxServed = Math.max(q.maxServed, q.served);
  q.peakDelay = Math.max(q.peakDelay, q.lastDelay);
}
