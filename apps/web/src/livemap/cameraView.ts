import type { CameraFootprint } from './LiveMapController.js';

/** Clip the board plane against the six planes of the current camera. This also
 * handles views through the horizon, where a ray from a top corner never lands.
 * Relief and structures can occlude the plane. This is a framing aid only. */
export function groundView(
  matrix: ArrayLike<number>,
  halfW: number,
  halfD: number,
  level: number,
): CameraFootprint | null {
  type Point = { x: number; z: number };
  let points: Point[] = [
    { x: -halfW, z: -halfD },
    { x: halfW, z: -halfD },
    { x: halfW, z: halfD },
    { x: -halfW, z: halfD },
  ];
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [1, -1]) {
      const a = matrix[3] + sign * matrix[axis],
        b = matrix[11] + sign * matrix[axis + 8];
      const c = matrix[15] + sign * matrix[axis + 12] + level * (matrix[7] + sign * matrix[axis + 4]);
      const dist = (p: Point) => a * p.x + b * p.z + c;
      let prev = points[points.length - 1];
      const clipped: Point[] = [];
      for (const p of points) {
        const d = dist(p),
          before = dist(prev);
        if (d >= 0 !== before >= 0) {
          const ratio = before / (before - d);
          clipped.push({ x: prev.x + (p.x - prev.x) * ratio, z: prev.z + (p.z - prev.z) * ratio });
        }
        if (d >= 0) clipped.push(p);
        prev = p;
      }
      if (clipped.length < 3) return null;
      points = clipped;
    }
  const x = points.map((p) => p.x),
    z = points.map((p) => p.z);
  const x0 = Math.min(...x),
    x1 = Math.max(...x),
    z0 = Math.min(...z),
    z1 = Math.max(...z);
  return {
    centerX: (x0 + x1) / 2,
    centerZ: (z0 + z1) / 2,
    halfW: (x1 - x0) / 2,
    halfD: (z1 - z0) / 2,
    outline: points,
  };
}
