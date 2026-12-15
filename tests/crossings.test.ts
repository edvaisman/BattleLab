import { describe, it, expect } from 'vitest';
import {
  auditPositions,
  parseCrossings,
  throughWall,
  packCrossings,
  unpackCrossings,
  type Crossing,
} from '../tools/behavior/crossings.js';

describe('per-step observation of passage', () => {
  it('retains the sampled flag and separately assesses the individual step', () => {
    const chord: Crossing = [67, 535, -300000, -174000, -306000, -213000];
    expect(throughWall(chord, 1)[0].depth).toBeCloseTo(0.0923077);
    expect(throughWall([1990, 535, -300000, -179800, -300000, -181000], 30)).toEqual([]);
    expect(throughWall([1990, 535, -300501, -179800, -300501, -181000], 30)).toEqual([
      { face: 'front', depth: 0.0501 },
    ]);
    expect(throughWall([1990, 535, -300500, -179800, -300500, -181000], 30)).toEqual([]);
  });
  it('respects gate timing and the side and rear walls', () => {
    const at = (x: number, t: number) => throughWall([t, 0, x, -177000, x, -182000], 20);
    expect(at(0, 240)).toHaveLength(1);
    expect(at(0, 241)).toHaveLength(0);
    expect(at(500000, 860)).toHaveLength(1);
    expect(at(500000, 861)).toHaveLength(0);
    expect(at(2700000, 861)).toHaveLength(0);
    expect(throughWall([861, 0, 2650000, -456000, 2670000, -458000], 20)[0].face).toBe('right');
    expect(throughWall([861, 0, 0, -2610000, 0, -2630000], 20)[0].face).toBe('rear');
  });
  it('checks contiguous engine frames and fixed-point recording integrity', () => {
    const a = auditPositions(1, 1);
    for (let i = 0; i <= 200; i++) a.sample(i, [0, i < 14 ? -17 : -20, 0, 0]);
    const rows = a.result();
    expect(rows).toEqual([[14, 0, 0, -170000, 0, -200000]]);
    const log = '[f=0000014] BLX 14 0 0 -170000 0 -200000\n[f=0006000] BLX END 6001 1 200';
    expect(parseCrossings(log, 400)).toEqual(rows);
    expect(() => parseCrossings(log.replace('6001', '6000'), 400)).toThrow(/count/);
    expect(() => parseCrossings('', 400)).toThrow(/Incomplete/);
    expect(unpackCrossings(packCrossings(rows), 1, 400)).toEqual(rows);
    expect(() => unpackCrossings(packCrossings([...rows, ...rows]), 1, 400)).toThrow(/Invalid/);
    expect(() => a.sample(202, [])).toThrow(/sequence/);
  });
});
