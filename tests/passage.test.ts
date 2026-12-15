import { describe, expect, it } from 'vitest';
import {
  duration,
  passageLayout,
  passageBrowser,
  passageNative,
  type PassageFrame,
} from '../tools/behavior/passage';
import { measurePassage, passageDesign } from '../tools/behavior/measure-passage';
import {
  passageReport,
  passageBytes,
  recordPassage,
  decodeMotion,
  passagePlan,
  verifyRefresh,
} from '../tools/behavior/passage-evidence';
import type { Point } from '../tools/behavior/parade';

describe('mass entry', () => {
  it('verifies the single native order refresh at the boundary without changing earlier positions', () => {
    const plan = passagePlan('refresh');
    expect(plan).toHaveLength(6);
    expect(plan.every((r) => r.face === 'timed' && r.engine === 'recoil')).toBe(true);
    const ref = Buffer.alloc(passageBytes(400)),
      repeat = Buffer.from(ref),
      log = '[f=0003000] BLR 114';
    repeat[2 * 400 * 102] = 1;
    expect(verifyRefresh(log, 400, repeat, ref, 86).sent).toBe(114);
    expect(() => verifyRefresh(log, 400, repeat, ref, 85)).toThrow(/number/);
    expect(() => verifyRefresh(log.replace('3000', '2999'), 400, repeat, ref, 86)).toThrow(/timing/);
    repeat[2 * 400 * 102 - 1] = 1;
    expect(() => verifyRefresh(log, 400, repeat, ref, 86)).toThrow(/before/);
  });
  it('keeps each of the stationary and moving actors on distinct, legal slots', () => {
    for (const count of [400, 2500, 10000]) {
      const { points, groups, delta } = passageLayout(count, 'timed');
      expect(groups.length).toBeLessThanOrEqual(80);
      expect(groups.filter((g) => g.side === 0).reduce((n, g) => n + g.count, 0)).toBe(count / 2);
      expect(new Set(points.map((p) => p.join(','))).size).toBe(count);
      expect(
        points.every(
          ([x, z], i) =>
            Math.abs(x) < 2640 &&
            (i < count / 2 ? z > -160 && z - delta < -200 && z - delta > -1500 : z < -1600 && z > -2600),
        ),
      ).toBe(true);
      expect(passageLayout(count, 'open').points).toEqual(points);
    }
    expect(passageDesign()).toHaveLength(28);
    expect(() => passageLayout(600, 'timed')).toThrow();
    expect(() => passageReport([])).toThrow();
  });
  it('preserves the initial frame, full path and all measured endpoints when recorded', () => {
    const bytes = Buffer.alloc(passageBytes(400));
    const metric = measurePassage(400, 'timed', recordPassage(passageBrowser(400, 'timed'), bytes));
    expect(metric).toMatchObject({
      entered: 200,
      three: 200,
      violations: 0,
      stalls: 0,
      returned: 0,
      boundary: 0,
    });
    expect(metric.timeline[12][1]).toBe(0);
    const played = measurePassage(400, 'timed', decodeMotion(400, bytes, metric.idle));
    expect(played).toEqual(metric);
    expect(() => [...decodeMotion(400, bytes.subarray(2), null)]).toThrow(/Missing/);
  }, 30000);
  it('distinguishes an actual wall crossing from walking on the far side of the corner', () => {
    function* sample(): Generator<PassageFrame> {
      const { points } = passageLayout(400, 'sealed');
      yield { seconds: 0, positions: points };
      const p = points.slice(0, 200);
      for (let i = 1; i <= duration; i++) {
        p[0] = [-2700, i < 2 ? 0 : -450];
        p[1] = [0, i < 2 ? 0 : -450];
        if (i > 2) p[0] = [-2400, -450];
        yield { seconds: i, positions: p.map(([x, z]) => [x, z] as Point) };
      }
    }
    const m = measurePassage(400, 'sealed', sample());
    expect(m).toMatchObject({ entered: 2, inside: 2, detours: 1, violations: 2, stalls: 198 });
  });
  it('keeps the roster and initial slots fixed for a front-only approach', () => {
    const a = passageBrowser(400, 'timed');
    const b = passageBrowser(400, 'timed', undefined, 'front');
    for (let t = 0; t <= 12; t++) expect(a.next().value).toEqual(b.next().value);
    const front = b.next();
    expect(front.done).toBe(false);
    expect(front.value?.positions).toHaveLength(200);
    expect(front).not.toEqual(a.next());
  });
  it('requires a complete, ordered native stream and exercises unsuccessful motion', () => {
    expect(() => [...passageNative(400, 'sealed', '')]).toThrow(/Missing/);
    expect(() => [...passageNative(400, 'sealed', '[f=-000001] BLC START 400 timed 30')]).toThrow(/setup/);
    expect(() => [
      ...passageNative(400, 'sealed', '[f=-000001] BLC START 400 sealed 30\n[f=0000000] BLC P 0 1 1,1'),
    ]).toThrow(/sequence/);
    const m = measurePassage(400, 'sealed', passageBrowser(400, 'sealed'));
    expect(m).toMatchObject({ entered: 0, idle: 90, violations: 0, three: 0, ten: 0, stalls: 200 });
    expect(m.timeline.length).toBe(201);
  }, 30000);
});
