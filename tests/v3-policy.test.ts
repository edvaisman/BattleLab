import { expect, it, vi } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { Council, accept, profile, type Observation } from '../packages/simulation-core/src/v3/policy.js';
import { request, review, schedule } from '../packages/simulation-core/src/v3/schedule.js';
function view(i = 0): Observation {
  return {
    tick: 20,
    profile: profile(createMission('court').formations[i]),
    current: 'join',
    since: 0,
    readyAt: 0,
    people: 6,
    fraction: 1,
    cohesion: 1,
    slotError: 0,
    energy: 0.9,
    strain: 0,
    reserve: false,
    atGoal: false,
    contestable: false,
    gap: 20,
    hasTokens: i === 1,
    markerAvailable: i === 1,
    exhaustedRole: false,
    blocked: false,
    pressured: false,
    defending: false,
    canRide: i === 1 || i === 2,
    aggression: 50,
    discipline: 50,
    drift: 2,
  };
}
it('chooses distinct roles through the real roster and reveals neither colors nor names to Yuka', () => {
  const w = new Council();
  const snapshots = [view(), view(1), view(2)];
  const random = vi.spyOn(Math, 'random').mockImplementation(() => {
    throw Error('global random read');
  });
  try {
    expect(snapshots.map((o) => w.propose(o)?.order)).toEqual(['join', 'circle', 'prepare']);
    const rider = view(2);
    rider.current = 'prepare';
    rider.tick = 60;
    expect(w.propose(rider)?.order).toBe('commit');
    expect(w.propose({ ...rider, current: 'commit', gap: null })?.order).toBe('recover');
    expect(w.propose({ ...view(1), hasTokens: false })?.order).toBe('join');
    expect(w.propose({ ...view(1), gap: null })?.order).toBe('join');
  } finally {
    random.mockRestore();
  }
});
it('keeps the column moving through the passage, then restores ordinary reviews', () => {
  const council = new Council();
  const v = { ...view(), cohesion: 0.15 };
  expect(council.propose(v)?.order).toBe('reform');
  expect(council.propose({ ...v, passage: true })?.order).toBe('join');
  expect(council.propose({ ...v, deferReform: true })?.order).toBe('join');
  expect(council.propose({ ...v, passage: true, reserve: true })?.order).toBe('wait');
  expect(council.propose({ ...v, passage: true, fraction: 0.01 })?.order).toBe('leave');
});
it('clears space before guarding but still respects recovery, reserve and exit rules', () => {
  const c = new Council(),
    o = { ...view(), pressured: true, clearing: true };
  expect(c.propose(o)).toMatchObject({
    order: 'join',
    reason: 'Make room for the next group in the courtyard',
  });
  expect(c.propose({ ...o, clearing: false })?.order).toBe('guard');
  expect(c.propose({ ...o, current: 'reform', slotError: 6 })?.order).toBe('reform');
  expect(c.propose({ ...o, energy: 0.1 })?.order).toBe('reform');
  expect(c.propose({ ...o, reserve: true })?.order).toBe('wait');
  expect(c.propose({ ...o, fraction: 0.01 })?.order).toBe('leave');
});
it('drill and actual pressure change the same profile', () => {
  const w = new Council(),
    o = view();
  o.pressured = true;
  expect(w.propose(o)?.order).toBe('guard');
  expect(w.propose({ ...o, profile: { ...o.profile, drill: 'bold' } })?.order).toBe('join');
  expect(w.propose({ ...o, cohesion: 0.2 })?.order).toBe('reform');
});
it('rejects unsupported, stale and premature changes under a single owning order', () => {
  const o = view();
  for (const actor of ['player', 'policy'] as const) {
    expect(accept(o, { order: 'commit', reason: '', tick: 20 }, 0, actor)).toBe(false);
    expect(accept(o, { order: 'hold', reason: '', tick: 19 }, 0, actor)).toBe(false);
    expect(accept({ ...o, people: 0 }, { order: 'hold', reason: '', tick: 20 }, 0, actor)).toBe(false);
  }
  expect(accept(o, { order: 'hold', reason: '', tick: 20 }, 30, 'policy')).toBe(false);
  expect(accept(o, { order: 'hold', reason: '', tick: 20 }, 30, 'player')).toBe(true);
  expect(accept({ ...o, pressured: true }, { order: 'guard', reason: '', tick: 20 }, 30, 'policy')).toBe(
    true,
  );
});
it('keeps one job per group, makes progress even under overload, and preserves tick order after serialization', () => {
  let q = schedule(96);
  const counts = new Uint32Array(96);
  for (let tick = 1; tick <= 400; tick++) {
    // Repeated urgent requests cannot starve the back of the queue.
    for (let j = 0; j < 30; j++) request(q, 0, tick);
    review(q, tick, (i) => counts[i]++);
    expect(q.served).toBeLessThanOrEqual(8);
    expect(q.jobs.length).toBeLessThanOrEqual(96);
    if (tick === 149) q = JSON.parse(JSON.stringify(q));
  }
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(18);
  expect(q.peakDelay).toBeLessThanOrEqual(11);
  expect(q.coalesced).toBeGreaterThan(0);
});

it('retains assigned and crewed roles when an independent support piece would be finished', () => {
  const council = new Council();
  const o = { ...view(), exhaustedRole: true, profile: profile(createMission('grand').formations[0]) };
  expect(o.profile.role).toBe('support');
  expect(council.propose(o)?.order).toBe('leave');
  expect(council.propose({ ...o, defending: true })?.order).toBe('join');
  expect(council.propose({ ...o, exhaustedRole: false })?.order).toBe('join');
  expect(council.propose({ ...o, reserve: true })?.order).toBe('wait');
});

it('distinguishes high cohesion in a deep group from actually regaining assigned places', () => {
  const c = new Council();
  const o: Observation = { ...view(), current: 'reform', cohesion: 0.88, slotError: 5.3 };
  expect(c.propose(o)?.order).toBe('reform');
  expect(c.propose({ ...o, slotError: 3.9 })?.order).toBe('join');
  expect(c.propose({ ...o, slotError: 4 })?.order).toBe('reform');
  expect(c.propose({ ...o, deferReform: true })?.order).toBe('join');
  expect(c.propose({ ...o, passage: true })?.order).toBe('join');
  expect(c.propose({ ...o, fraction: 0.02 })?.order).toBe('leave');
});
