import { UNIT_CATALOG, type FormationPlacement } from '@battlelab/scenario-schema';
import { placementSlots } from '../deployment.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { distance2 } from './numeric.js';
import { record, type MissionState } from './state.js';

/** The permutation belongs to slots, not actors. Pair the corresponding halves
 * of the two footprints recursively. This avoids sending one edge of a line
 * to the far edge of a ring simply because of the author's numbering. */
export function alternateSlots(f: Group, placement: FormationPlacement) {
  const dest = placementSlots({ ...placement, shape: f.shape === 'square' ? 'line' : 'square' });
  const x = new Float32Array(f.initialCount),
    z = new Float32Array(f.initialCount);
  const all = Array.from({ length: f.initialCount }, (_, i) => i);
  const from = all.slice(),
    to = all.slice();
  let span = 0;
  function pair(first: number, last: number, horizontal: boolean) {
    if (last === first + 1) {
      const i = from[first],
        j = to[first];
      x[i] = dest.localX[j];
      z[i] = dest.localZ[j];
      span = Math.max(span, distance2(x[i] - f.slotLocalX[i], z[i] - f.slotLocalZ[i]));
      return;
    }
    function partition(index: number[], a: Float32Array, b: Float32Array) {
      const ordered = index.slice(first, last).sort((i, j) => a[i] - a[j] || b[i] - b[j] || i - j);
      for (let i = 0; i < ordered.length; i++) index[first + i] = ordered[i];
    }
    if (horizontal) {
      partition(from, f.slotLocalX, f.slotLocalZ);
      partition(to, dest.localX, dest.localZ);
    } else {
      partition(from, f.slotLocalZ, f.slotLocalX);
      partition(to, dest.localZ, dest.localX);
    }
    const mid = (first + last) >>> 1;
    pair(first, mid, !horizontal);
    pair(mid, last, !horizontal);
  }
  pair(0, f.initialCount, f.width >= f.depth);
  return { x, z, span, width: dest.width, depth: dest.depth, cols: dest.cols };
}
export function squareAmount(f: Group) {
  const mix = f.movement.blend ?? 0;
  return f.shape === 'square' ? 1 - mix : mix;
}
export function currentWidth(f: Group) {
  return f.width + ((f.alternate?.width ?? f.width) - f.width) * (f.movement.blend ?? 0);
}

/** Only a locally visible mobile banner can start a new square. Finishing
 * one transition before the next prevents repeated half-turns at the edge
 * of visibility. Compression at a passage postpones the change. */
export function adaptShape(s: MissionState, f: Group, tick: number) {
  if (!f.alternate || f.isRouting || !f.aliveCount) return;
  const m = f.movement,
    g = s.groups[f.index],
    c = g.contact;
  if (c?.seen && c.mounted && tick - c.tick <= 12 && distance2(c.x - f.centroidX, c.z - f.centroidZ) < 60)
    g.compactUntil = tick + 180;
  if (!g.released || g.lock || m.gateSide || m.breadth < 0.94 || m.trace.length) return;
  const amount = m.blend ?? 0;
  if (amount === 0 || amount === 1) {
    const desired = g.compactUntil > tick !== (f.shape === 'square') ? 1 : 0;
    if (desired === amount || tick < g.shapeReady) return;
    g.shapeTarget = desired;
    g.stats.reshapes++;
    record(
      s,
      tick,
      f.index,
      'shape',
      g.compactUntil > tick
        ? 'Mobile banner visible. Form a square.'
        : 'No recent mobile banner. Return to line.',
    );
  }
  const step = Math.min(0.01, (0.05 * UNIT_CATALOG[f.unitType].speed * 0.55) / Math.max(1, f.alternate.span));
  m.blend = g.shapeTarget ? Math.min(1, amount + step) : Math.max(0, amount - step);
  if (m.blend === g.shapeTarget) {
    g.shapeReady = tick + 80;
    g.stats.shapesFinished++;
    record(
      s,
      tick,
      f.index,
      'shape',
      squareAmount(f) > 0.5 ? 'Square slots assigned.' : 'Line slots assigned.',
    );
  }
}
