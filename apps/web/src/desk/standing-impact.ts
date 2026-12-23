/** Read the two finished replays. The observation and action spaces never see this comparison. */
import type { Matched } from './activity.js';
import type { Replay } from './comparison.js';
import { code, plur, tag } from './presentation.js';
import { differences } from './order-difference.js';
import type { Standing } from './standing.js';

type Span = Pick<Matched, 'unit' | 'start' | 'ticks'>;
type Movie = Pick<Replay, 'frames' | 'groups'>;
const title = 'Where did the formations go?';
const scope =
  'We compare formation markers every half second for up to 20 seconds. We stop at a new order, a retreat, the loss of a formation or the end of either battle.';

export function markerGap(a: Replay['frames'], b: Replay['frames'], span: Span) {
  const other = new Map(b.map((r) => [r.tick, r.bodies]));
  const i = span.unit * 3;
  let samples = 0,
    peak = 0;
  for (const { tick, bodies } of a) {
    // The review frame is the starting point, and the first excluded tick
    // can already contain an order from a later review.
    if (tick <= span.start || tick % 10 !== 0 || tick >= span.start + span.ticks) continue;
    const prior = other.get(tick);
    if (!prior) continue;
    if (!bodies[i + 2] || !prior[i + 2]) break;
    peak = Math.max(peak, Math.hypot(bodies[i] - prior[i], bodies[i + 1] - prior[i + 1]));
    samples++;
  }
  return { samples, peak };
}
const metres = (d: number) => (d < 0.01 ? 'under 1 cm' : d.toFixed(2) + ' m');

export function impact(
  s: Pick<Standing, 'order' | 'assigned' | 'without'>,
  current: Movie,
  earlier: Movie,
  activity: Span[] = [],
) {
  const decision = s.order;
  if (!decision?.local || !decision.changed) return [];
  const d = differences(s.without, s.assigned);
  const units = new Set([...d.after, ...d.before].map((r) => r.unit));
  if (!units.size)
    return ['The General changed plans. All formation assignments stayed the same at this review.'];
  const lines = [title, scope];
  for (const unit of units) {
    const a = d.after.find((r) => r.unit === unit),
      b = d.before.find((r) => r.unit === unit);
    const shift = a && b ? Math.hypot(a.x - b.x, a.z - b.z) : 0;
    const change = !a
      ? 'Received a new order only in the original plan.'
      : !b
        ? 'Received a new order only with your instruction.'
        : shift
          ? 'Targets differed by ' + metres(shift) + '.'
          : 'Different orders, same target.';
    const span = activity.find((r) => r.unit === unit && r.start === decision.tick);
    const { samples, peak } = span
      ? markerGap(current.frames, earlier.frames, span)
      : { samples: 0, peak: 0 };
    const motion = !samples
      ? 'No shared sample in this interval.'
      : peak
        ? 'Largest marker gap across ' + plur(samples, 'sample') + ' was ' + metres(peak) + '.'
        : samples === 1
          ? 'Markers matched at the only sample.'
          : 'Markers matched in all ' + samples + ' samples.';
    lines.push(code(unit) + ' · ' + current.groups[unit].name + ' · ' + change + ' ' + motion);
  }
  return lines;
}

export function impactReport(lines: string[]) {
  if (!lines.length) return '';
  if (lines.length === 1) return '<p class="muted">' + tag(lines[0]) + '</p>';
  return (
    '<section class="order-impact"><h3>' +
    tag(lines[0]) +
    '</h3>' +
    lines
      .slice(2)
      .map((s) => '<p>' + tag(s) + '</p>')
      .join('') +
    '<p class="muted">' +
    tag(lines[1]) +
    '</p></section>'
  );
}
