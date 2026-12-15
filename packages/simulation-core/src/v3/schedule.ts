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
export function review(q: Schedule, tick: number, run: (id: number) => void, quota = 8) {
  for (let id = (tick - 1) % 10; id < q.pending.length; id += 10) request(q, id, tick);
  drain(q, tick, run, quota);
}
export function drain(q: Schedule, tick: number, run: (id: number) => void, quota: number) {
  q.served = 0;
  q.lastDelay = 0;
  for (let i = 0; i < quota && q.jobs.length; i++) {
    const id = q.jobs.shift()!;
    q.lastDelay = Math.max(q.lastDelay, tick - q.pending[id]);
    q.pending[id] = -1;
    run(id);
    q.served++;
    q.reviews++;
  }
  q.maxServed = Math.max(q.maxServed, q.served);
  q.peakDelay = Math.max(q.peakDelay, q.lastDelay);
}
