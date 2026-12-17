import { firstMovementDifference } from '../tools/neon-neural-sensitivity/geometry.js';
import { describe, expect, it } from 'vitest';
import {
  checkInitialPoseParity,
  getSensitivityWeightsSha256,
  runSensitivityRow,
  verifyOpeningUnchanged,
  verifyPlayMatchAgreement,
} from '../tools/neon-neural-sensitivity/audit.js';

describe('PR #110 roster-order sensitivity on District and Salt Plain', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getSensitivityWeightsSha256()).toBe(
      '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    );
  });

  it('preserves initial poses and tick-20 openings under reversed team blocks', () => {
    for (const id of ['v3_district', 'neon_salt_plain_standard'] as const) {
      expect(checkInitialPoseParity(id, 15_500_000, 0).poseMatched).toBe(true);
      expect(verifyOpeningUnchanged(id, 15_500_000, 0).openingMatched).toBe(true);
    }
  });

  it('matches literal duplicate and ordinary playMatch on Salt Plain 15500000', () => {
    const dup = runSensitivityRow('neon_salt_plain_standard', 15_500_000, 0, 'current', true);
    expect(dup.identical).toBe(true);
    expect(dup.digests[0]).toBe(dup.digests[1]);

    const pm = verifyPlayMatchAgreement('neon_salt_plain_standard', 15_500_000, 0);
    expect(pm.matchesPlayMatch).toBe(true);
  }, 30_000);

  it('reproduces Valley Seals 15000003 Neural-on-B reversal under current and eliminates it under two-list', () => {
    const cur = runSensitivityRow('neon_valley_seals', 15_000_003, 1, 'current', false);
    const two = runSensitivityRow('neon_valley_seals', 15_000_003, 1, 'two-list', false);
    expect(cur.winnerChanged).toBe(true);
    expect(two.winnerChanged).toBe(false);
    expect(two.identical).toBe(true);
  }, 45_000);
});

it('finds a crowd displacement nine ticks before the first sight discrepancy', () => {
  const d = firstMovementDifference(1)!;
  expect(d).toMatchObject({
    tick: 673,
    id: 'side0_2',
    offset: 3,
    normal: { index: 53, nearest: 56, other: 'side0_2', ordinal: 6, degrees: 261 },
    reversed: { index: 1053, nearest: 1056, other: 'side0_2', ordinal: 6, degrees: 253 },
  });
  expect(d.normal.previous).toEqual(d.reversed.previous);
  expect(d.normal.distance).toBeGreaterThan(0);
  expect(d.normal.distance).toBeLessThanOrEqual(1e-4);
  expect(d.normal.distance).toBe(d.reversed.distance);
  for (const axis of [0, 1]) expect(Math.abs(d.displacement[axis] - d.predicted[axis])).toBeLessThan(8e-6);
  expect(firstMovementDifference(1, true)).toBeNull();
}, 45_000);
