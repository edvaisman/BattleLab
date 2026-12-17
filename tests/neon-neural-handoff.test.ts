import { describe, expect, it } from 'vitest';
import {
  getHandoffWeightsSha256,
  runHandoffControlsForSeed,
  runNoReserveHandoffControl,
} from '../tools/neon-neural-handoff/study.js';

const EXPECTED_WEIGHTS_SHA256 =
  '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90';

describe('PR #115: offline matched-opening handoff to Fair General', () => {
  it('pins the frozen update-40 weights.json SHA-256 hash', () => {
    expect(getHandoffWeightsSha256()).toBe(EXPECTED_WEIGHTS_SHA256);
  });

  it('verifies no-reserve Salt Plain 15750000 control and stale-metadata invariance', () => {
    const neg = runNoReserveHandoffControl(15_750_000);
    expect(neg.initialHeldBackCounts).toEqual([0, 0]);
    expect(neg.tick20AcceptedCounts).toEqual([0, 0]);
    expect(neg.allReservesReleasedAt20).toBe(false);
    expect(neg.fairRetainedReportsVision).toBe(true);
    expect(neg.activeNeuralNormalInference).toBe(true);
    expect(neg.staleMetadataIdentical).toBe(true);
  });

  it('falsifies stale neural metadata and checks duplicate, self-play, and both-Fair on Long Orchard 15750000', () => {
    const ctrl = runHandoffControlsForSeed('neon_long_orchard_wooded', 15_750_000);
    expect(ctrl.allOpeningsIdentical).toBe(true);
    expect(ctrl.allReservesReleasedAt20).toBe(true);
    expect(ctrl.duplicateMatches).toBe(true);
    for (const key of ['fairSeat0', 'fairSeat1', 'bothFair'] as const) {
      const check = ctrl.staleMetadataFalsification[key];
      expect(check.decisionsIdentical).toBe(true);
      expect(check.ordersIdentical).toBe(true);
      expect(check.motionIdentical).toBe(true);
      expect(check.winnerIdentical).toBe(true);
      expect(check.tickIdentical).toBe(true);
      expect(check.pointsIdentical).toBe(true);
    }
  });
});
