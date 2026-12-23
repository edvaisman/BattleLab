import { expect, it } from 'vitest';
import { collect, jobs } from '../tools/neon/collect.js';

it('keeps the classroom and mixed-army transfer boards disjoint and covers both teachers and seats', () => {
  const all = [...jobs('reference'), ...jobs('transfer')];
  expect(all).toHaveLength(420);
  expect(new Set(all.map((j) => j.seed)).size).toBe(all.length);
  for (const [name, count] of [
    ['reference', 3],
    ['transfer', 5],
  ] as const) {
    const list = jobs(name);
    for (const split of [0, 1, 2]) {
      const part = list.filter((j) => j.split === split);
      expect(new Set(part.map((j) => j.map)).size).toBe(count);
      expect(part.some((j) => j.hold)).toBe(true);
      for (const side of [0, 1] as const)
        expect(new Set(list.map((j) => j.teachers[side]))).toEqual(new Set([0, 1, 2]));
    }
  }
});

it('retains all legal teacher options, closes the last action off-cycle and fixes credit without changing the battle', () => {
  const replay = collect(jobs('reference')[0]);
  expect(replay).toMatchObject({
    end: 2443,
    reason: 'alone',
    digest: 'b683e99727042510',
    changed: 13,
    skipped: 18,
    held: true,
    released: true,
  });
  expect(replay.maxError).toBeLessThan(1e-10);
  const rows = replay.sequences.flatMap((s) => s.steps);
  expect(rows).toHaveLength(37);
  for (const row of rows) {
    expect(row.action).toBeGreaterThanOrEqual(0);
    expect(row.action).toBeLessThan(row.plans.length);
    expect(row.plans.length).toBeGreaterThanOrEqual(2);
    expect(row.context).toHaveLength(32);
    expect(row.groups.every((g) => g.length === 40)).toBe(true);
    expect(row.plans.every((p) => p.length === 56)).toBe(true);
    expect(row.tick % 100).toBe(20);
  }
}, 30000);

it('sends hold and release through the live order system on a full mixed field', () => {
  const replay = collect(jobs('transfer')[0]);
  expect(replay).toMatchObject({
    map: 'v4_paired_ridge',
    held: true,
    released: true,
    locked: 0,
    end: 6064,
    digest: 'b14bd547e1b499fb',
  });
  const rows = replay.sequences.flatMap((s) => s.steps);
  expect(rows.some((r) => r.disrupted)).toBe(true);
  expect(rows.some((r) => r.groups.length > 4)).toBe(true);
  expect(replay.maxError).toBeLessThan(1e-10);
}, 120000);
