import { describe, it, expect } from 'vitest';
import { contrast } from '../tools/command-chain/contrast.js';
import { initial } from '../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../packages/simulation-core/src/v3/chain/review.js';
const model: Council = {
  fingerprint: 'fixture',
  pick(b, k, duty, u, plans, previous) {
    const plain = scripted.pick(b, k, duty, u, plans, previous);
    return { ...plain, memory: (previous ?? initial(k)).map((x) => Math.min(1, x + 0.03125)) };
  },
};
describe('Matched preference generation', () => {
  it('branches once at each level, with no change in another commander on the local branch', () => {
    const job = { id: 'neon_salt_plain_standard', seed: 9099018, opening: 'free' as const, seat: 0 as const };
    const row = contrast(job, model, true);
    expect(row.time).toEqual({ general: 20, commander: 20 });
    expect(row.branches.map((b) => b.role)).toEqual(['general', 'commander']);
    expect(row.branches[0].prefix).toBe(row.branches[1].prefix);
    for (const b of row.branches) {
      expect(b.tick).toBe(20);
      expect(b.alternative).not.toBe(b.chosen);
      expect(b.obs.plans.length).toBe(b.labels.length);
      expect(b.memory.every((x) => x === 0)).toBe(true);
      expect(b.next!.every((x) => x === 0.03125)).toBe(true);
      expect(b.advantage).toBeCloseTo(b.result.utility - row.base.utility, 12);
      expect(b.result.winner).toBeGreaterThanOrEqual(0);
    }
  });
  it('requires a real releasable opening for the matched condition', () => {
    expect(() =>
      contrast({ id: 'neon_salt_plain_standard', seed: 9099019, opening: 'release', seat: 1 }, model),
    ).toThrow();
  });
});
