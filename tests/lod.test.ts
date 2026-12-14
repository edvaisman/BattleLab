import { expect, it } from 'vitest';
import { detailLevel } from '../packages/renderer/src/Crowd';
import { kitFor } from '../packages/renderer/src/HistoricalModels';
it('retains the previous LOD near each cutover and reduces detail on mobile', () => {
  for (const [distance, level] of [
    [38, 0],
    [95, 1],
    [209, 2],
  ]) {
    expect(detailLevel(distance, level, 1)).toBe(level);
    expect(detailLevel(distance, level + 1, 1)).toBe(level + 1);
  }
  expect(detailLevel(54, 0, 0.5)).toBeGreaterThan(detailLevel(54, 0, 1));
});
it('resolves historical art separately from the simulation role and keeps the mounted fallback', () => {
  expect(kitFor('roman_republic', 'sword_cohort')).toBe('rome');
  expect(kitFor('classical_greece', 'spear_phalanx')).toBe('athens');
  expect(kitFor('carthage', 'spear_phalanx')).toBe('carthage');
  expect(kitFor('roman_republic', 'cavalry')).toBeUndefined();
});

it('stitches uneven terrain and partial edge tiles without cracks or inverted faces', async () => {
  const { overviewIndices } = await import('../packages/renderer/src/TerrainLod');
  const cols = 19,
    rows = 14;
  const heights = new Float32Array(cols * rows);
  const surfaces = new Uint8Array(cols * rows);
  heights[cols * 6 + 5] = 1;
  surfaces[cols * 2 + 10] = 2;
  const indices = overviewIndices({ cols, rows, heights, surfaces });
  expect(indices.length).toBeLessThan((cols - 1) * (rows - 1) * 6);
  expect(indices).toContain(cols * 6 + 5);
  expect(indices).toContain(cols * 2 + 10);
  const edges = new Set<string>();
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3);
    const x = (v: number) => v % cols;
    const z = (v: number) => Math.floor(v / cols);
    const twice = (z(b) - z(a)) * (x(c) - x(a)) - (z(c) - z(a)) * (x(b) - x(a));
    expect(twice).toBeGreaterThan(0);
    area += twice / 2;
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (x(u) === x(v) && [0, cols - 1].includes(x(u))) continue;
      if (z(u) === z(v) && [0, rows - 1].includes(z(u))) continue;
      if (!edges.delete(v + ',' + u)) edges.add(u + ',' + v);
    }
  }
  expect(area).toBe((cols - 1) * (rows - 1));
  expect(edges.size).toBe(0);
});

it('substantially reduces the 10k overview while retaining 32-bit indices on large maps', async () => {
  const { overviewIndices } = await import('../packages/renderer/src/TerrainLod');
  const { BattlefieldTerrain } = await import('@battlelab/terrain');
  const { getPresetById } = await import('@battlelab/scenario-schema');
  const terrain = new BattlefieldTerrain(getPresetById('benchmark_10k')!.terrain);
  const indices = overviewIndices(terrain);
  expect(indices).toBeInstanceOf(Uint32Array);
  expect(indices.length).toBeLessThan((terrain.cols - 1) * (terrain.rows - 1) * 3);
});
