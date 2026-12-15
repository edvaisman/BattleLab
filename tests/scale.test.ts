import { describe, it, expect } from 'vitest';
import { counts, layout, evaluate, nativeParade, runBrowserParade } from '../tools/behavior/parade';
import {
  compressPoints,
  decompressPoints,
  scaleDesign,
  scaleReport,
  type MotionRow,
} from '../tools/behavior/scale-report';

describe('matched translations', () => {
  it('gives both adapters the same bounded nonoverlapping slots with one member per index', () => {
    for (const count of counts) {
      const { points, groups } = layout(count);
      expect(new Set(points.map((x) => x.join(','))).size).toBe(count);
      expect(groups).toHaveLength(count / (count === 10000 ? 125 : 50));
      expect(groups.length).toBeLessThanOrEqual(80);
      expect(groups.filter((g) => g.side === 0).reduce((n, g) => n + g.count, 0)).toBe(count / 2);
      expect(points.every(([x, z]) => Math.max(Math.abs(x), Math.abs(z), Math.abs(z - 320)) < 1600)).toBe(
        true,
      );
    }
    expect(() => layout(0)).toThrow();
    expect(scaleDesign()).toHaveLength(24);
    expect(scaleDesign()[0].engine).not.toBe(scaleDesign()[2].engine);
  });
  it('checks frame numbers, complete packets and elapsed simulation time separately from startup', () => {
    const log = [
      '[t=00:00:01.123456][f=0000000] BLP P0 0 -130,201 130,201',
      '[t=00:00:02.000000][f=0000000] BLP BEGIN 2',
      '[t=00:00:02.500000][f=0000360] BLP END 2',
      '[t=00:00:02.512345][f=0000360] BLP P1 0 -130,-119',
      '[t=00:00:02.513456][f=0000360] BLP P1 1 130,-119',
      '[t=00:00:02.541111][f=0000360] BLP DONE 2',
    ].join('\n');
    expect(nativeParade(log, 2)).toEqual({
      ms: 500,
      initial: [
        [-130, 201],
        [130, 201],
      ],
      final: [
        [-130, -119],
        [130, -119],
      ],
    });
    expect(() => nativeParade(log.replace('P1 1', 'P1 3'), 2)).toThrow();
    expect(() => nativeParade(log.replace('0000360', '0000361'), 2)).toThrow();
    expect(() => nativeParade(log.replace('DONE 2', 'DONE 0'), 2)).toThrow();
  });
  it('checks the actual distances and preserves failed launches without scoring them', () => {
    const run = runBrowserParade(100);
    const result = evaluate(100, run);
    expect(result).toMatchObject({ alive: 100, withinOne: 100, withinThree: 100, stationary: 0 });
    const endpoints = compressPoints(100, run.final);
    expect(decompressPoints(100, endpoints)).toEqual(run.final);
    const rows: MotionRow[] = [
      { engine: 'battlelab', repeat: 1, count: 100, ok: true, result, atlas: false, endpoints },
      { engine: 'recoil', repeat: 1, count: 100, ok: false, error: 'fixture failure' },
    ];
    const [summary] = scaleReport(rows, [100], 1);
    expect(summary.recoil.elapsedMs).toBeNull();
    expect(summary.recoil.failed).toEqual(['fixture failure']);
    expect(summary.battlelab.withinThree).toBe(100);
    result.stationary = 1;
    expect(() => scaleReport(rows, [100], 1)).toThrow(/Changed endpoints/);
    run.initial[0][1]++;
    expect(() => evaluate(100, run)).toThrow(/Mismatched/);
  });
});
