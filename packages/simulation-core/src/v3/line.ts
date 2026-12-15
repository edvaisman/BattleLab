import type { FormationRuntimeState as Group } from '../types.js';
import type { Company } from './state.js';
import { cosine, sine, distance2, heading } from './numeric.js';
import { squareAmount } from './shape.js';

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Fit a line to the occupied edge, not the bearing to a single banner.
 * The seven samples are offsets along the current facing. No slot in a
 * file can pass the file immediately in front of it just to reach a target.
 * Shifting a line stays continuous through gaps and on loss of sight. */
export function dressFront(f: Group, g: Company) {
  const v = g.field!,
    offsets = v.sections,
    n = offsets.length,
    front = v.front;
  const eligible =
    !g.lock &&
    g.released &&
    !g.profile.stock &&
    !g.profile.rider &&
    f.width > 5 &&
    f.width >= 0.8 * f.depth &&
    squareAmount(f) < 0.1 &&
    !f.movement.gateSide &&
    !f.movement.gateHalf &&
    !f.movement.trace.length &&
    g.intent !== 'recover' &&
    g.intent !== 'return' &&
    g.intent !== 'leave';
  v.normal = null;
  const edge = new Array<number>(n).fill(Infinity);
  const half = Math.max(2, f.width * f.movement.scale * 0.5);
  const depth = f.depth * f.movement.scale * 0.5;
  const sn = sine(f.facing),
    cs = cosine(f.facing);
  const near = eligible && front && front.distance < depth + 20;
  if (near)
    for (const p of v.aim) {
      const dx = p.x - f.centroidX,
        dz = p.z - f.centroidZ;
      const x = cs * dx - sn * dz,
        z = sn * dx + cs * dz;
      if (z < 0 || z > depth + 21 || Math.abs(x) > half + 4) continue;
      const i = clamp(Math.round((x / half + 1) * (n - 1) * 0.5), 0, n - 1);
      edge[i] = Math.min(z, edge[i]);
    }
  let count = 0,
    total = 0,
    xTotal = 0,
    xx = 0,
    xz = 0;
  const scale = (2 * half) / (n - 1);
  for (let i = 0; i < n; i++) {
    if (edge[i] === Infinity) continue;
    const x = (i - (n - 1) * 0.5) * scale;
    count++;
    total += edge[i];
    xTotal += x;
    xx += x * x;
    xz += x * edge[i];
  }
  const mean = total / Math.max(1, count);
  if (count >= 3) {
    const slope = clamp((xz - xTotal * mean) / Math.max(1, xx - (xTotal * xTotal) / count), -1, 1);
    v.normal = heading(sn - cs * slope, cs + sn * slope);
  }
  const deform = count >= 1 && mean < depth + 8;
  const reach = Math.min(6, half * 0.43);
  for (let i = 0; i < n; i++) {
    let target = 0;
    if (deform) {
      // Translate contacted sections to the observed line. Unoccupied
      // edges can continue around a short front without splitting off.
      const expected = edge[i];
      const free = expected === Infinity && (edge[i - 1] < Infinity || edge[i + 1] < Infinity);
      if (free) target = reach;
      else if (expected !== Infinity) target = clamp(expected - depth - 1.2, -reach * 0.5, reach);
      else target = reach * 0.5;
    }
    // Neighboring sections have bounded shear. A new review can only ask
    // for a fraction of a walking step. Agents still own their real poses.
    const before = offsets[i],
      after = before + clamp(target - before, -0.66, 0.66);
    offsets[i] = i === 0 ? after : clamp(after, offsets[i - 1] - scale * 0.62, offsets[i - 1] + scale * 0.62);
  }
  if (deform && Math.max(...offsets) - Math.min(...offsets) > 1.4) v.stats.reshaped++;
}

/** Never turn an entire group to pursue a single straggler behind it while
 * it still has several sections facing the observed line. */
export function facingContact(g: Company, f: Group) {
  const v = g.field!,
    c = v.front!;
  if (v.normal !== null) return v.normal;
  const dx = c.x - f.centroidX,
    dz = c.z - f.centroidZ;
  if (c.distance <= 2 || distance2(dx, dz) < 1) return v.leg?.facing ?? f.facing;
  return heading(dx, dz);
}
