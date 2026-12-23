import { it, expect } from 'vitest';
import {
  fixtures,
  gameFor,
  target,
  type Arm,
  type Job,
  type run,
} from '../tools/titan-trial/surprise/trial.js';
import { compare } from '../tools/titan-trial/surprise/compare.js';

it('finds the right flank by plan and sector even if menu indices move', () => {
  const protect = { id: 'protect', focus: 2 } as const,
    left = { id: 'press', focus: 0 } as const,
    right = { id: 'press', focus: 2 } as const;
  expect(target([protect, left, right], 'right', 0)).toBe(2);
  expect(target([right, protect, left], 'right', 1)).toBe(0);
  expect(target([protect, left], 'right', 1)).toBe(-1);
  expect(target([protect, left, right], 'twin', 1)).toBe(1);
  expect(() => target([protect, right, right], 'right', 0)).toThrow();
});
it('keeps the discovery fixture and the current profile rules distinct', () => {
  const job: Job = { ...fixtures[3], arm: 'right', legacy: false };
  const modern = gameFor(job);
  expect(modern.mission!.generals).toEqual(['neural-v2', 'neural-v2']);
  expect(gameFor({ ...job, legacy: true }).mission!.generals).toEqual(['command-rules', 'command-rules']);
  expect(modern.mission!.generals).toEqual(['neural-v2', 'neural-v2']);
  expect(modern.mission!.commandRules).toBe('profiles-v8');
});

function sample(seat: 0 | 1, arm: Arm) {
  const job: Job = { ...fixtures[2], seat, arm, legacy: false };
  const report = {
    memory: 'same',
    roster: 'fixed',
    orders: [],
    transfers: [],
    tactics: [],
    plan: 'protect' as const,
    focus: 2,
  };
  return {
    job,
    prefix: 'world',
    menu: [],
    greedy: 0,
    changed: Number(arm === 'right'),
    final: { margin: 0 },
    physical: [],
    events: [920, 1020, 1120].map((tick, i) => ({
      tick,
      own: report,
      enemy: report,
      sight: arm === 'right' && i ? [i >= 1 ? 'one' : null, i >= 2 ? 'two' : null] : [null, null],
    })),
  } as unknown as ReturnType<typeof run>;
}
it.each([0, 1] as const)(
  'uses the opposing sighting on seat %i, including a review without a vote',
  (side) => {
    const a = sample(side, 'baseline'),
      b = sample(side, 'right');
    expect(compare(a, b).enemySight).toBe(side === 0 ? 1120 : 1020);
    expect(compare(a, b).reply).toBeNull();
    b.events[0].sight[side] = 'wrong prefix';
    expect(() => compare(a, b)).toThrow();
  },
);
it('requires an exact repeat when the ordinary pick is forced', () => {
  const a = sample(0, 'baseline'),
    b = sample(0, 'twin');
  expect(compare(a, b).enemySight).toBeNull();
  b.events[2].sight[0] = 'drift';
  expect(() => compare(a, b)).toThrow();
});
