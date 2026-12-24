import type { DrawableRouteInput, TerrainZone, ValidatedDrawableRoute, Vec2 } from './types.js';

function dist2(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/**
 * Validate and resample a player- or planner-drawn polyline route.
 * Rejects empty/out-of-bounds routes and emits warnings if a route cuts
 * through initially blocked terrain or has very long segments.
 */
export function parseDrawableRoute(
  input: DrawableRouteInput,
  halfW: number,
  halfD: number,
  zones: readonly TerrainZone[] = [],
  referenceSpeed = 3.0,
  dt = 0.25,
): ValidatedDrawableRoute {
  const errors: string[] = [];
  const warnings: string[] = [];
  const label = input.label ?? input.id;
  const rawWaypoints = input.waypoints.map((p) => ({ x: p.x, z: p.z }));

  if (rawWaypoints.length < 2) {
    errors.push('Drawable route must contain at least 2 waypoints.');
    return {
      id: input.id,
      label,
      rawWaypoints,
      waypoints: rawWaypoints,
      totalLength: 0,
      baselineEtaTicks: 0,
      valid: false,
      warnings,
      errors,
    };
  }

  for (let i = 0; i < rawWaypoints.length; i++) {
    const p = rawWaypoints[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
      errors.push(`Waypoint ${i} contains non-finite coordinates.`);
    } else if (Math.abs(p.x) > halfW || Math.abs(p.z) > halfD) {
      errors.push(`Waypoint ${i} (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) is outside bounds ±${halfW}x±${halfD}.`);
    }
  }

  // Resample polyline to uniform spacing so steering & obstacle checks are crisp.
  const step = Math.max(8, input.sampleStep ?? 24);
  const resampled: Vec2[] = [];
  let totalLength = 0;

  if (errors.length === 0) {
    resampled.push({ ...rawWaypoints[0] });
    for (let i = 0; i < rawWaypoints.length - 1; i++) {
      const a = rawWaypoints[i];
      const b = rawWaypoints[i + 1];
      const segLen = dist2(a, b);
      if (segLen < 1e-3) {
        warnings.push(`Duplicate consecutive waypoint at index ${i + 1} skipped.`);
        continue;
      }
      totalLength += segLen;
      const parts = Math.max(1, Math.ceil(segLen / step));
      for (let k = 1; k <= parts; k++) {
        const t = k / parts;
        const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        resampled.push(p);
        // Check initially active road cuts / hard blocks along the drawn path.
        for (const z of zones) {
          if (
            z.kind === 'road_cut' &&
            z.blocked !== false &&
            (z.activeFromTick ?? 0) === 0 &&
            Math.abs(p.x - z.x) <= z.radiusX &&
            Math.abs(p.z - z.z) <= z.radiusZ
          ) {
            warnings.push(`Route crosses blocked zone "${z.id}" near (${p.x.toFixed(1)}, ${p.z.toFixed(1)}).`);
          }
        }
      }
    }
  }

  if (totalLength <= 1e-3 && errors.length === 0) {
    errors.push('Drawable route has zero length.');
  }

  const speed = Math.max(0.5, referenceSpeed);
  const baselineEtaTicks = Math.max(1, Math.ceil(totalLength / (speed * dt)));

  return {
    id: input.id,
    label,
    rawWaypoints,
    waypoints: errors.length === 0 ? resampled : rawWaypoints,
    totalLength,
    baselineEtaTicks,
    valid: errors.length === 0,
    warnings: Array.from(new Set(warnings)),
    errors,
  };
}
