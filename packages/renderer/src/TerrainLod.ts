import type { BattlefieldTerrain } from '@battlelab/terrain';

// Blocks follow the same diagonal as PlaneGeometry. Keep the original grid where
// a material changes or a sample differs by over 8 cm from the two coarse faces.
export function overviewIndices({
  cols,
  rows,
  heights,
  surfaces,
}: Pick<BattlefieldTerrain, 'cols' | 'rows' | 'heights' | 'surfaces'>) {
  const stride = 4;
  const width = Math.ceil((cols - 1) / stride);
  const depth = Math.ceil((rows - 1) / stride);
  const fine = new Uint8Array(width * depth);
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      const tile = z * width + x;
      if ((x + 1) * stride >= cols || (z + 1) * stride >= rows) {
        fine[tile] = 1;
        continue;
      }
      const i = (z * cols + x) * stride;
      const a = heights[i],
        b = heights[i + stride],
        c = heights[i + stride * cols],
        d = heights[i + stride * cols + stride];
      for (let r = 0; r <= stride && !fine[tile]; r++) {
        for (let s = 0; s <= stride; s++) {
          const j = i + r * cols + s;
          const h =
            r + s <= stride
              ? a + ((b - a) * s + (c - a) * r) / stride
              : d + ((c - d) * (stride - s) + (b - d) * (stride - r)) / stride;
          if (surfaces[j] !== surfaces[i] || Math.abs(heights[j] - h) > 0.08) {
            fine[tile] = 1;
            break;
          }
        }
      }
    }
  }

  const Index = rows * cols > 65535 ? Uint32Array : Uint16Array;
  const result = new Index((rows - 1) * (cols - 1) * 6);
  let n = 0;
  function triangle(a: number, b: number, c: number) {
    result[n++] = a;
    result[n++] = b;
    result[n++] = c;
  }
  for (let z = 0; z < depth; z++) {
    for (let x = 0; x < width; x++) {
      const tile = z * width + x,
        i = (z * cols + x) * stride;
      if (fine[tile]) {
        const tall = Math.min(stride, rows - 1 - z * stride);
        const wide = Math.min(stride, cols - 1 - x * stride);
        for (let r = 0; r < tall; r++) {
          for (let s = 0; s < wide; s++) {
            const j = i + r * cols + s;
            triangle(j, j + cols, j + 1);
            triangle(j + cols, j + cols + 1, j + 1);
          }
        }
        continue;
      }
      const left = x > 0 && fine[tile - 1] === 1;
      const right = x + 1 < width && fine[tile + 1] === 1;
      const top = z > 0 && fine[tile - width] === 1;
      const bottom = z + 1 < depth && fine[tile + width] === 1;
      const b = i + stride,
        c = i + stride * cols,
        d = c + stride;
      if (!left && !right && !top && !bottom) {
        triangle(i, c, b);
        triangle(c, d, b);
        continue;
      }
      // A fan at a transition uses precisely the same vertices as each
      // neighbour, including partial blocks at the boundary. No T-junctions.
      const mid = i + (stride / 2) * (cols + 1);
      function edge(start: number, step: number, detailed: boolean) {
        const increment = detailed ? 1 : stride;
        for (let k = 0; k < stride; k += increment)
          triangle(mid, start + k * step, start + (k + increment) * step);
      }
      edge(i, cols, left);
      edge(c, 1, bottom);
      edge(d, -cols, right);
      edge(b, -1, top);
    }
  }
  return result.slice(0, n);
}
