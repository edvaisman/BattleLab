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
