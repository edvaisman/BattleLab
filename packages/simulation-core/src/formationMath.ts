import { FORMATION_TEMPLATES, type FormationShape } from '@battlelab/scenario-schema';

export interface FormationGeometryLayout {
  cols: number;
  rows: number;
  width: number;
  depth: number;
  localX: Float32Array;
  localZ: Float32Array;
}

/**
 * Generates deterministic local-space slot offsets (+Z = forward along formation facing,
 * +X = formation right wing) for line, shieldwall, phalanx, wedge, loose, square, and column.
 */
export function buildFormationSlots(
  count: number,
  shape: FormationShape,
  unitRadius: number,
  maxWidthOverride?: number,
): FormationGeometryLayout {
  const tpl = FORMATION_TEMPLATES[shape];
  const scale = Math.max(1, unitRadius / 0.58);
  const sx = tpl.spacingX * scale;
  const sz = tpl.spacingZ * scale;

  const localX = new Float32Array(count);
  const localZ = new Float32Array(count);

  if (count <= 0) {
    return { cols: 1, rows: 1, width: sx, depth: sz, localX, localZ };
  }

  if (tpl.isWedge) {
    // Triangular spearhead: row 0 has 1..2 lead soldiers, expanding each rank back
    let idx = 0;
    let rank = 0;
    let maxRowCols = 1;
    while (idx < count) {
      const rowCols = Math.min(count - idx, Math.max(1, rank * 2 + 1));
      if (rowCols > maxRowCols) maxRowCols = rowCols;
      const halfSpan = (rowCols - 1) * 0.5 * sx;
      for (let c = 0; c < rowCols && idx < count; c++) {
        localX[idx] = c * sx - halfSpan;
        localZ[idx] = -rank * sz;
        idx++;
      }
      rank++;
    }
    // Center wedge around anchor Z
    const depth = Math.max(sz, (rank - 1) * sz);
    const zShift = depth * 0.45;
    for (let i = 0; i < count; i++) localZ[i] += zShift;
    return {
      cols: maxRowCols,
      rows: rank,
      width: Math.max(sx, (maxRowCols - 1) * sx),
      depth,
      localX,
      localZ,
    };
  }

  if (tpl.isHollowSquare && count >= 16) {
    // Concentric square rings facing outward around a compact core
    const side = Math.max(4, Math.ceil(Math.sqrt(count)));
    let idx = 0;
    let ring = 0;
    while (idx < count) {
      const curSide = Math.max(1, side - ring * 2);
      const half = (curSide - 1) * 0.5;
      if (curSide === 1) {
        localX[idx] = 0;
        localZ[idx] = 0;
        idx++;
        break;
      }
      // Front edge (+Z)
      for (let c = 0; c < curSide && idx < count; c++) {
        localX[idx] = (c - half) * sx;
        localZ[idx] = half * sz;
        idx++;
      }
      // Rear edge (-Z)
      for (let c = 0; c < curSide && idx < count; c++) {
        localX[idx] = (c - half) * sx;
        localZ[idx] = -half * sz;
        idx++;
      }
      // Left & Right edges
      for (let r = 1; r < curSide - 1 && idx < count; r++) {
        localX[idx] = -half * sx;
        localZ[idx] = (half - r) * sz;
        idx++;
        if (idx < count) {
          localX[idx] = half * sx;
          localZ[idx] = (half - r) * sz;
          idx++;
        }
      }
      ring++;
    }
    const span = (side - 1) * sx;
    return { cols: side, rows: side, width: span, depth: span, localX, localZ };
  }

  // Rectangular grid (line, shieldwall, phalanx, loose, column)
  let cols = Math.max(1, Math.min(count, Math.ceil(Math.sqrt(count * tpl.aspectRatio))));
  if (maxWidthOverride !== undefined && maxWidthOverride > sx) {
    const cappedCols = Math.max(2, Math.floor(maxWidthOverride / sx));
    cols = Math.min(cols, cappedCols);
  }
  const rows = Math.ceil(count / cols);
  const width = Math.max(sx, (cols - 1) * sx);
  const depth = Math.max(sz, (rows - 1) * sz);

  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i - r * cols;
    const rowCols = r === rows - 1 ? count - r * cols : cols;
    const rowHalfW = (rowCols - 1) * 0.5 * sx;
    localX[i] = c * sx - rowHalfW;
    // Rank 0 at the front (+Z), rear ranks behind (-Z)
    localZ[i] = depth * 0.5 - r * sz;
  }

  return { cols, rows, width, depth, localX, localZ };
}

export function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function stepAngleToward(current: number, target: number, maxDelta: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return normalizeAngle(current + Math.sign(diff) * maxDelta);
}
