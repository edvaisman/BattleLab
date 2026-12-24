import type {
  DrawableRouteInput,
  TerrainZone,
  ValidatedDrawableRoute,
  Vec2,
} from './types.js';

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/**
 * Parse, validate, and uniformly resample a drawable polyline route.
 * Mirrored cleanly from D48 baseline semantics.
 */
export function parseDrawableRoute(
  input: DrawableRouteInput,
  halfW: number,
  halfD: number,
  zones: readonly TerrainZone[] = [],
  nominalSpeed = 2.9,
  dt = 0.25,
): ValidatedDrawableRoute {
  const warnings: string[] = [];
  const errors: string[] = [];
  const raw = input.waypoints ?? [];

  if (raw.length < 2) {
    errors.push('Route must contain at least 2 waypoints.');
    return {
      id: input.id,
      label: input.label ?? input.id,
      rawWaypoints: raw.map((p) => ({ x: p.x, z: p.z })),
      waypoints: [],
      totalLength: 0,
      baselineEtaTicks: 0,
      valid: false,
      warnings,
      errors,
    };
  }

  const clamped: Vec2[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
      errors.push(`Waypoint ${i} has non-finite coordinates.`);
      continue;
    }
    if (Math.abs(p.x) > halfW || Math.abs(p.z) > halfD) {
      warnings.push(`Waypoint ${i} (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) was clamped to map bounds.`);
    }
    const cx = Math.max(-halfW + 4, Math.min(halfW - 4, p.x));
    const cz = Math.max(-halfD + 4, Math.min(halfD - 4, p.z));
    if (clamped.length === 0 || dist(clamped[clamped.length - 1], { x: cx, z: cz }) > 1.0) {
      clamped.push({ x: cx, z: cz });
    }
  }

  if (clamped.length < 2) {
    errors.push('Route collapsed below 2 distinct waypoints after deduplication.');
    return {
      id: input.id,
      label: input.label ?? input.id,
      rawWaypoints: raw.map((p) => ({ x: p.x, z: p.z })),
      waypoints: [],
      totalLength: 0,
      baselineEtaTicks: 0,
      valid: false,
      warnings,
      errors,
    };
  }

  const step = Math.max(4, input.sampleStep ?? 18);
  const resampled: Vec2[] = [{ ...clamped[0] }];
  let totalLength = 0;

  for (let i = 1; i < clamped.length; i++) {
    const a = clamped[i - 1];
    const b = clamped[i];
    const segLen = dist(a, b);
    totalLength += segLen;
    const n = Math.max(1, Math.ceil(segLen / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      resampled.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }

  for (const z of zones) {
    if (z.kind !== 'road_cut' || z.blocked === false) continue;
    const touches = resampled.some(
      (p) => Math.abs(p.x - z.x) <= z.radiusX && Math.abs(p.z - z.z) <= z.radiusZ,
    );
    if (touches) {
      warnings.push(
        `Route crosses active/scheduled road cut "${z.label ?? z.id}" at (${z.x.toFixed(0)}, ${z.z.toFixed(0)}).`,
      );
    }
  }

  const baselineEtaTicks = Math.max(1, Math.ceil(totalLength / Math.max(0.1, nominalSpeed * dt)));

  return {
    id: input.id,
    label: input.label ?? input.id,
    rawWaypoints: raw.map((p) => ({ x: p.x, z: p.z })),
    waypoints: resampled,
    totalLength: Number(totalLength.toFixed(2)),
    baselineEtaTicks,
    valid: errors.length === 0,
    warnings,
    errors,
  };
}
