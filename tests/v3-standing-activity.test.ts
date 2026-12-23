import { describe, expect, it } from 'vitest';
import { matchSamples, nearest, type Sample } from '../apps/web/src/desk/activity.js';
import { troopNotes, troopReport } from '../apps/web/src/desk/activity-panel.js';
import type { Standing } from '../apps/web/src/desk/standing.js';
import type { Replay } from '../apps/web/src/desk/comparison.js';

const read = (tick: number, update: Partial<Sample> = {}): Sample => ({
  tick,
  at: 20,
  x: 10,
  z: -10,
  inside: 2,
  alive: 4,
  available: true,
  intent: 'join',
  spent: 41,
  supported: 12,
  blocks: 7,
  ...update,
});
const start = 120;
const control = [read(119), read(120), read(121), read(122), read(123)];
const branch = [
  read(119),
  read(120, { at: 120, x: 12, inside: 0, spent: 44, supported: 13, intent: 'circle' }),
  read(121, {
    at: 120,
    x: 15,
    z: -6,
    inside: 4,
    spent: 45,
    supported: 13,
    alive: 3,
    intent: 'guard',
    blocks: 9,
  }),
  read(122, { at: 120, available: false, spent: 144, alive: 0, inside: 0, blocks: 24 }),
  read(123, { at: 120, spent: 160 }),
];
const group = { groups: [{ unit: 0, name: 'Spears <x>', kind: 'block' }] } as Replay;
const standing = { assigned: [{ unit: 0, slot: 1, method: 'brace' }], without: [] } as unknown as Standing;
describe('How a formation carried out an order', () => {
  it('starts fresh and stops both observations before the first retreat', () => {
    const before = structuredClone(branch);
    const m = matchSamples(0, start, branch, control);
    expect(branch).toEqual(before);
    expect(nearest(branch, m.ticks, { destX: 10, destZ: -10 })).toBe(2);
    expect(nearest(branch, 0, { destX: 10, destZ: -10 })).toBeUndefined();
    expect(nearest(control, 2)).toBeUndefined();
    expect(m).toMatchObject({
      ticks: 2,
      start,
      stop: ['unavailable', 'paired'],
      now: {
        meanInside: 2,
        secondsInside: 0.05,
        travel: 5,
        from: 4,
        present: 3,
        fired: 4,
        support: 1,
        blocked: 2,
        sequence: [
          { intent: 'circle', duration: 1 },
          { intent: 'guard', duration: 1 },
        ],
      },
      then: {
        meanInside: 2,
        secondsInside: 0.1,
        travel: 0,
        fired: 0,
        support: 0,
        blocked: 0,
        sequence: [{ intent: 'join', duration: 2 }],
      },
    });
  });
  it('stops at a new assignment on either side even if the same formation stays active', () => {
    const earlier = structuredClone(control);
    earlier[2].at = 121;
    earlier[2].spent = 310;
    const a = matchSamples(0, start, branch, earlier);
    expect(a.stop).toEqual(['paired', 'reassigned']);
    expect([a.ticks, a.now.fired, a.then.fired, a.now.travel]).toEqual([1, 3, 0, 0]);
    const swapped = matchSamples(0, start, earlier, branch);
    expect(swapped.then).toEqual(a.now);
    expect(swapped.now).toEqual(a.then);
  });
  it('respects short endings and avoids treating unobserved time as inactivity', () => {
    const short = matchSamples(0, start, control.slice(0, 2), control);
    expect([short.ticks, ...short.stop]).toEqual([1, 'ending', 'paired']);
    const m = matchSamples(0, start, [read(119), read(120, { available: false })], control);
    expect(m.ticks).toBe(0);
    const report = troopReport([m], group, standing);
    expect(report).toContain('No shared time');
    expect(report).not.toContain('<table>');
    expect(troopNotes([m], group, standing).join(' ')).not.toContain('Avg.');
    expect(troopReport([], group, standing)).toBe('');
  });
  it('rejects a mismatched start, missing sample, reversed counter or fake extra support', () => {
    expect(() => matchSamples(0, start, [read(119, { x: 22 }), read(120)], control)).toThrow(/history/);
    expect(() => matchSamples(0, start, [read(119), read(120), read(122)], control)).toThrow();
    for (const q of [{ spent: 36 }, { supported: 15 }, { blocks: 1 }])
      expect(() => matchSamples(0, start, [read(119), read(120, q)], control)).toThrow();
  });
  it('cuts off at twenty seconds and shows like-for-like figures in accessible notes', () => {
    const full = Array.from({ length: 401 }, (_, i) => read(119 + i));
    const m = matchSamples(0, start, full, full);
    expect(m.stop).toEqual(['limit', 'limit']);
    expect(m.now.secondsInside).toBe(20);
    const t = matchSamples(0, start, branch, control);
    const html = troopReport([t], group, standing);
    expect(html).toContain('Spears &lt;x&gt;');
    expect(html).not.toContain('<x>');
    expect(html).toContain('data-earlier="1"');
    expect(html).toContain('No change');
    const text = troopNotes([t], group, standing);
    expect(text).toContain('Support shots · 1 / 0');
    expect(text).toContain('Guard · 0.05 s / 0 s');
    expect(text).toContain('Order · Brace / No change');
    expect(text).toContain('Command · Center / —');
  });
});
