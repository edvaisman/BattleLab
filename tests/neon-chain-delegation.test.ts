import { describe, expect, it } from 'vitest';
import {
  canonicalPhysicalPlan,
  runIntervention,
  scanGame,
} from '../tools/neon-chain-delegation/run.js';

describe('neon-chain-delegation', () => {
  it('verifies naturally neutral duties are strictly identical and separates menu vs network effects on v3_district 17900000', () => {
    const res = scanGame('v3_district', 17900000, 0);
    expect(res.naturalNeutralViolations).toBe(0);
    expect(res.byDuty.deploy).toBeDefined();
    expect(res.byDuty.deploy!.multiOptionReviews).toBeGreaterThan(0);
    expect(res.byDuty.deploy!.networkLogitChanges).toBeGreaterThan(0);
  }, 60_000);

  it('reproduces baseline identically (duplicate control) and passes no-op intervention control', () => {
    const a = scanGame('v3_court', 17900000, 0);
    const b = scanGame('v3_court', 17900000, 0);
    expect(b.digest).toBe(a.digest);

    const noop = runIntervention('v3_district', 17900000, 0, 20, 0, 0);
    expect(noop.prefixIdentical).toBe(true);
    expect(noop.digestChanged).toBe(false);
    expect(noop.changedRecipients).toHaveLength(0);
  }, 60_000);

  it('canonicalizes physical assignments independently of tactic labels', () => {
    const base = {
      id: 'drive' as const,
      goal: 'Drive through the center',
      score: 10,
      orders: [
        { groupIndex: 2, groupId: 'g2', task: 'secure' as const, partner: -1, post: 0, x: 10, z: 5, releaseReserve: false, reason: 'A' },
        { groupIndex: 1, groupId: 'g1', task: 'support' as const, partner: 2, post: 0, x: -4, z: 8, releaseReserve: false, reason: 'B' },
      ],
    };
    const relabeled = {
      id: 'near' as const,
      goal: 'Different label',
      score: -2,
      orders: [...base.orders].reverse().map((o) => ({ ...o, reason: 'Other' })),
    };
    expect(canonicalPhysicalPlan(base)).toBe(canonicalPhysicalPlan(relabeled));
  });
});
