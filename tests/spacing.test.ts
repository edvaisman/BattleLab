import { describe, it, expect } from 'vitest';
import { neighborhood, spacingReport } from '../tools/behavior/spacing.js';
import { type Point } from '../tools/behavior/parade.js';
import { SeededRng } from '@battlelab/simulation-core';
describe('spacing at fixed resolution', () => {
  it('counts people with a neighbor once, including neighbors across bins', () => {
    const scan = neighborhood(7);
    expect(
      scan([
        [-1, 0],
        [5, 0],
        [-1, 0],
        [121, 120],
        [133, 120],
        [-3840, 3840],
        [3840, -3840],
      ]),
    ).toEqual([2, 3, 5]);
    expect(scan(Array.from({ length: 7 }, (_, j) => [0, j * 24]))).toEqual([0, 0, 0]);
    expect(() => scan([])).toThrow(/population/);
    expect(() => spacingReport([], [], [])).toThrow();
  });
  it('matches exhaustive pair measurement at the threshold and in dense clusters', () => {
    const rng = new SeededRng('crowd quality');
    const scan = neighborhood(180);
    for (const range of [10, 50, 200, 3840]) {
      const points: Point[] = Array.from({ length: 180 }, () => [
        rng.int(-range, range),
        rng.int(-range, range),
      ]);
      const nearest = points.map(([x, z], i) =>
        Math.min(...points.map(([a, b], j) => (i === j ? Infinity : (x - a) ** 2 + (z - b) ** 2))),
      );
      expect(scan(points)).toEqual([0, 36, 144].map((limit) => nearest.filter((v) => v <= limit).length));
    }
  });
});
