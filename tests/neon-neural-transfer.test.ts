import { expect, it } from 'vitest';
import { runControl } from '../tools/neon-neural-transfer/control.js';

it('separates candidate seat from team listing and excludes the main test split', () => {
  expect(() => runControl('neon_salt_plain_standard', 20_000_000)).toThrow(/development/);
  const result = runControl('neon_salt_plain_standard', 15_000_000);
  expect(result.games.map((g) => g.normal.side)).toEqual([0, 1]);
  for (const pair of result.games) {
    expect(pair.normal.digest).not.toBe(pair.reordered.digest);
    expect(pair.normal.candidate.reviews).toBeGreaterThan(0);
    expect(pair.normal.opponent.reviews).toBeGreaterThan(0);
    expect(pair.same).toBe(true);
  }
});
