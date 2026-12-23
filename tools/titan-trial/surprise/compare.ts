import assert from 'node:assert/strict';
import type { run } from './trial.js';
type Result = ReturnType<typeof run>;
export function compare(a: Result, b: Result) {
  const job = b.job;
  assert.equal(a.job.arm, 'baseline');
  assert.deepEqual({ ...a.job, arm: job.arm }, job);
  assert(a.prefix && a.prefix === b.prefix);
  assert.deepEqual(a.menu, b.menu);
  assert.equal(a.greedy, b.greedy);
  const [first] = a.events,
    [second] = b.events;
  assert(first.tick === 920 && second.tick === 920);
  assert.deepEqual(first.sight, second.sight);
  assert.deepEqual(first.enemy, second.enemy);
  assert.equal(first.own.memory, second.own.memory);
  if (job.arm === 'twin' || b.changed === 0) assert.deepEqual({ ...a, job }, b);
  const firstAt = (test: (p: Result['physical'][0], q: Result['physical'][0]) => boolean) => {
    const i = a.physical.findIndex((p, j) => b.physical[j] && test(p, b.physical[j]));
    if (i < 0) return null;
    assert(a.physical[i].tick === b.physical[i].tick);
    return a.physical[i].tick;
  };
  const seen = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y);
  const reply = (test: (p: Result['events'][0], q: Result['events'][0]) => boolean) => {
    const i = a.events.findIndex((p, j) => b.events[j] && test(p, b.events[j]));
    if (i < 0) return null;
    assert(a.events[i].tick === b.events[i].tick);
    return { tick: a.events[i].tick, before: a.events[i], after: b.events[i] };
  };
  return {
    sameRoster: first.own.roster === second.own.roster,
    changedWork: seen(first.own.orders, second.own.orders),
    marginDeltaTicks: Math.round(20 * (b.final.margin - a.final.margin)),
    motion: firstAt((x, y) =>
      x.positions.some(([a, b], j) => Math.hypot(a - y.positions[j][0], b - y.positions[j][1]) > 0.001),
    ),
    control: firstAt((x, y) => seen(x.points, y.points)),
    losses: firstAt((x, y) => seen(x.deaths, y.deaths)),
    reply: reply((x, y) => seen(x.enemy.orders, y.enemy.orders)),
    transfer: reply((x, y) => seen(x.enemy.transfers, y.enemy.transfers)),
    enemySight: reply((x, y) => seen(x.sight[1 - job.seat], y.sight[1 - job.seat]))?.tick ?? null,
  };
}
