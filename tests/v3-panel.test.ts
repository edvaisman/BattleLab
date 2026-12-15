import { expect, it } from 'vitest';
import { sign, median, paired, wilson } from '../tools/v3-panel/inference.js';

it('requires an observed change across pairs even at a perfect hold rate', () => {
  const a = Array(32).fill(1);
  expect(paired(a, a)).toMatchObject({ determination: 'misses', difference: 0, exact: 1, both: 32 });
  expect(wilson(32, 32)).toEqual([0.892821, 1]);
  expect(
    paired(
      a,
      a.map((v, i) => (i < 6 ? 0 : v)),
    ),
  ).toMatchObject({ determination: 'meets', exact: 0.03125, difference: 0.1875 });
  expect(
    paired(
      a,
      a.map((v, i) => (i < 6 ? 0 : i === 7 ? 2 : i === 8 ? null : v)),
    ).determination,
  ).toBe('inconclusive');
  expect(() => paired(a, [])).toThrow();
  expect(median([3, 2, 0, 10])).toBe(2.5);
  expect(sign(4, 1)).toBe(0.375);
  expect(sign(0, 0)).toBe(1);
});
