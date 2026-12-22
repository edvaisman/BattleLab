import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bestPress, pressure } from '../tools/titan-trial/pressure.js';
import type { Job } from '../tools/titan-trial/curriculum.js';

it('compares only legal press choices, breaking ties in menu order', () => {
  const options = [{ id: 'press' }, { id: 'continue' }, { id: 'press' }] as const;
  expect(bestPress([...options], [-1, 9, -0.5])).toBe(2);
  expect(bestPress([...options], [-1, 9, -1])).toBe(0);
  expect(bestPress([{ id: 'protect' }], [9])).toBe(-1);
  expect(() => bestPress([...options], [1])).toThrow();
  expect(() => bestPress([...options], [1, NaN, 0])).toThrow();
});

it('preserves the real prefix and replays every single-switch alternative on Salt Plain', () => {
  const job: Job = {
    board: 'neon_salt_plain_standard',
    seed: 19350001,
    seat0: 'titan',
    seat1: 'neural-v2',
    rewardSeat: 0,
    candidate: 'clean05',
  };
  const match = (r: Job) => Object.entries(job).every(([k, v]) => r[k as keyof Job] === v);
  const rows = (name: string) =>
    readFileSync('benchmarks/v3/titan-trial/' + name + '.jsonl', 'utf8')
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s));
  const input = rows('curriculum').filter(match);
  const expected = rows('pressure').filter((r) => match(r.job));
  expect(input).toHaveLength(1);
  expect(expected).toHaveLength(1);
  const trial = pressure(job, input[0]);
  expect(trial.arcs).toHaveLength(3);
  expect(trial).toEqual(expected[0]);
}, 90000);
