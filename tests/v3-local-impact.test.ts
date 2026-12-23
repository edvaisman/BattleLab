import { describe, it, expect } from 'vitest';
import { impact, impactReport, markerGap } from '../apps/web/src/desk/standing-impact.js';
import type { Work } from '../apps/web/src/desk/comparison.js';
import type { Opportunity } from '../apps/web/src/desk/standing.js';

const order: Opportunity = {
  tick: 120,
  original: { id: 'protect', focus: 0 },
  signal: { source: 0, sector: 1, observed: 60, received: 80, cause: 'pressure' },
  transfers: [],
  changed: true,
  local: { choice: 'press', options: ['press'] },
};
const work = (unit: number, x = 0): Work => ({
  unit,
  x,
  z: 2,
  slot: unit,
  task: 'support',
  method: 'cover',
  partner: -1,
});
const frame = (tick: number, x: number, alive = 50) => ({
  tick,
  bodies: Float32Array.from([0, 0, 10, x, 2, alive]),
  score: [0, 0] as [number, number],
});
const movie = {
  frames: [frame(120, 2), frame(130, 3), frame(140, 4)],
  groups: ['Left <Archers>', 'Right Archers'].map((name, unit) => ({
    unit,
    name,
    initial: 100,
    kind: 'foot',
    side: 0,
  })),
};
const span = { unit: 1, start: 120, ticks: 20 };
const decision = { order, without: [work(0), work(1)], assigned: [work(1, 29)] };
describe('Local response in the two completed battles', () => {
  it('matches ticks, excludes the issue frame, the reassignment and off-cycle endings', () => {
    const other = [frame(120, 9), frame(125, 9), frame(130, 6), frame(140, 50)];
    expect(markerGap(movie.frames, other, span)).toEqual({ samples: 1, peak: 3 });
    expect(
      markerGap(
        movie.frames,
        other.filter((x) => x.tick !== 130),
        span,
      ),
    ).toEqual({ samples: 0, peak: 0 });
    expect(markerGap(movie.frames, [frame(130, 6, 0), frame(140, 50)], { ...span, ticks: 400 })).toEqual({
      samples: 0,
      peak: 0,
    });
    expect(markerGap([...movie.frames, frame(149, 10)], [frame(149, 22)], { ...span, ticks: 40 })).toEqual({
      samples: 0,
      peak: 0,
    });
  });
  it('reports the missed order elsewhere and distinguishes markers from targets', () => {
    const lines = impact(decision, movie, movie, [span]);
    const html = impactReport(lines);
    expect(html).toContain('Left &lt;Archers&gt; · Received a new order only in the original plan.');
    expect(html).toContain('No shared sample');
    expect(html).toContain(
      'Right Archers · Targets differed by 29.00 m. Markers matched at the only sample.',
    );
    expect(html).not.toContain('<Archers>');
  });
  it('keeps a small difference distinct from matching and double-checks the review time', () => {
    const other = { ...movie, frames: [frame(130, 3.001)] };
    const lines = impact({ ...decision, without: [] }, movie, other, [span]);
    expect(lines.join(' ')).toContain('Largest marker gap across 1 sample was under 1 cm');
    expect(impact(decision, movie, other, [{ ...span, start: 20 }]).join(' ')).not.toContain('under 1 cm');
  });
  it('does not attribute a movement to agreement, a transfer, an expired rule or identical work', () => {
    for (const choice of [undefined, { ...order, changed: false }, { ...order, local: undefined }])
      expect(impactReport(impact({ ...decision, order: choice }, movie, movie, [span]))).toBe('');
    expect(impact({ ...decision, assigned: decision.without }, movie, movie, [span])).toEqual([
      'The General changed plans. All formation assignments stayed the same at this review.',
    ]);
  });
});
