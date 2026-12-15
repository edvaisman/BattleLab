import { describe, it, expect } from 'vitest';
import { describe as id } from '../tools/behavior/court-design';
import { examples, readLines, tracePacket, type NativePacket } from '../tools/behavior/examples';
import { auditNative, measure } from '../tools/behavior/trace';

describe('recorded native packets', () => {
  const rows = readLines<NativePacket>('benchmarks/behavior/examples.ndjson');
  const jobs = examples.filter((j) => j.engine === 'recoil');
  it('replays all six captured scoreboards, including the failed handoff and sealed control', () => {
    expect(rows.map((r) => r.id)).toEqual(jobs.map(id));
    const result = jobs.map((j, i) => measure(j.input, auditNative(j.input, tracePacket(rows[i].trace))));
    expect(result.map((r) => r.entered)).toEqual([24, 24, 24, 0, 0, 24]);
    expect(result[0].hash.startsWith('c7816687ce')).toBe(true);
    expect(result[0].recovered).toBe(12);
    expect(result[0].counts.block).toBeGreaterThan(0);
    expect(result[3].counts.seen).toBeUndefined();
    expect(result[4].stalled).toBeGreaterThan(0);
    expect(result.every((r) => r.early === 0 && r.wall === 0 && r.counts.end === 1)).toBe(true);
  });
  it('rejects invented or missing measurements, order changes, outcomes and event corruption', () => {
    const sample = tracePacket(rows[0].trace);
    function replace(prefix: string, fn: (s: string) => string) {
      const copy = sample.slice();
      const index = copy.findIndex((r) => r.startsWith(prefix));
      expect(index).toBeGreaterThan(-1);
      copy[index] = fn(copy[index]);
      return () => auditNative(jobs[0].input, copy);
    }
    expect(replace('P 0 0 ', (s) => s.replace(',-6,', ',1,'))).toThrow(/placement/);
    expect(replace('P 0 0 ', (s) => s.replace(',-6,', ',,'))).toThrow(/Malformed/);
    expect(replace('E 0 ', (s) => s + ' bogus,0,0')).toThrow(/Events diverged/);
    expect(replace('T 0 ', (s) => s + 'x')).toThrow(/Decision mismatch/);
    expect(replace('DONE ', (s) => s + 'x')).toThrow(/native result/);
    expect(() => auditNative(jobs[0].input, sample.slice(0, -1))).toThrow(/native result/);
  });
});
