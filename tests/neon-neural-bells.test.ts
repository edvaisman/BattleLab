import { describe, expect, it } from 'vitest';
import {
  getBellsWeightsSha256,
  runBellsMatch,
  runBellsNegativeControl,
} from '../tools/neon-neural-bells/audit.js';

describe('PR #106 Four Bells missing commands and legal alternatives', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getBellsWeightsSha256()).toBe('52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
  });

  it('matches unmodified deployed greedy play and exact duplicates on Four Bells', () => {
    const deployed = runBellsMatch('neon_four_bells_standard', 15300000, 0, null, { useSampler: false });
    const sampled = runBellsMatch('neon_four_bells_standard', 15300000, 0, null, { useSampler: true });
    const duplicate = runBellsMatch('neon_four_bells_standard', 15300000, 0, null, { useSampler: true });

    expect(sampled.comparisonDigest).toBe(deployed.comparisonDigest);
    expect(sampled.reviewDigest).toBe(deployed.reviewDigest);
    expect(sampled).toEqual(duplicate);
    expect(deployed.winner).toBe(sampled.winner);
    expect(deployed.points).toEqual(sampled.points);
    expect(deployed.endTick).toBe(sampled.endTick);
    expect(deployed.acceptedOrdersDigest).toBe(sampled.acceptedOrdersDigest);
    expect(sampled.acceptedOrdersDigest).toBe(duplicate.acceptedOrdersDigest);
    expect(sampled.endTick).toBe(duplicate.endTick);
    expect(sampled.ordersAccepted).toBe(0);
    expect(sampled.keepSoleOption).toBeGreaterThan(50);
    expect(sampled.openingOptions.map((o) => o.key)).toEqual([
      'keep',
      'align-near',
      'align-far',
      'concentrate',
    ]);
  });

  it('produces an observable accepted-order and movement difference when forcing a legal alternative', () => {
    const keep = runBellsMatch('neon_four_bells_standard', 15300000, 0, 0);
    const alignNear = runBellsMatch('neon_four_bells_standard', 15300000, 0, 1);

    expect(alignNear.openingMemory).toBe(keep.openingMemory);
    expect(alignNear.choices[0]).toMatchObject({ tick: 20, greedy: 0, selected: 1 });
    expect(alignNear.reviewTicks).toHaveLength(alignNear.reviews);
    expect(alignNear.openingOptions[1].assignments[0].z).not.toEqual(
      alignNear.openingOptions[2].assignments[0].z,
    );
    expect(keep.ordersAccepted).toBe(0);
    expect(alignNear.ordersAccepted).toBeGreaterThan(0);
    expect(alignNear.firstAcceptedTick).toBe(20);
    expect(alignNear.acceptedOrdersDigest).not.toBe(keep.acceptedOrdersDigest);
    expect(alignNear.acceptedOrders.some((o) => o.movedMeters > 1)).toBe(true);
  });

  it('never substitutes keep for a non-existent option', () => {
    expect(() => runBellsMatch('neon_four_bells_standard', 15300000, 0, 4)).toThrow(/unavailable/);
  });

  it('rejects or omits locked formations in the negative control', () => {
    const nc = runBellsNegativeControl('neon_four_bells_standard', 15300000, 0);
    expect(nc.lockedOneNeverAccepted).toBe(true);
    expect(nc.allLockedHadZeroAlternatives).toBe(true);
    expect(nc.allLockedAcceptedZeroOrders).toBe(true);
  });
});
