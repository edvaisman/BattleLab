import { describe, expect, it } from 'vitest';
import { runTransferPair } from '../tools/neon-chain-transfers/study.js';

describe('neon-chain-transfers deployed-unit transfer counterfactual', () => {
  it('enforces common-prefix invariance and reports ineligibility cleanly when no post-opening deployed transfer occurs', () => {
    const early = runTransferPair('neon_four_bells_standard', 17300000, 0, {
      mode: 'matched',
      maxTicks: 1200,
    });
    expect(early.commonPrefixIdentical).toBe(true);
    expect(early.eligible).toBe(false);
    expect(early.ineligibleReason).toBe('no-post-opening-deployed-unit-transfer-offered');
    expect(early.transferArm.digest).toBe(early.continueArm.digest);
  });

  it('passes duplicate determinism and null-continue zero-diff controls on a real post-opening transfer', () => {
    const pair = runTransferPair('neon_north_market_peer_40v40', 17300000, 1, {
      mode: 'matched',
    });
    expect(pair.eligible).toBe(true);
    expect(pair.commonPrefixIdentical).toBe(true);
    expect(pair.beforeDigest).toBeTruthy();
    expect(pair.inputDigest).toBeTruthy();
    expect(pair.movedUnitTracking!.persistenceEndTick).toBeLessThanOrEqual(pair.transferArm.tick);
    expect(pair.interventionTick).toBeGreaterThan(20);
    expect(pair.transfers!.every((t) => t.from >= 0 && t.to >= 0 && t.from !== t.to)).toBe(true);
    expect(pair.coupledChanges?.isPureSingleUnitEffect).toBe(false);

    // Unchanged-choice duplicate
    const dup = runTransferPair('neon_north_market_peer_40v40', 17300000, 1, {
      mode: 'matched',
    });
    expect(dup.interventionTick).toBe(pair.interventionTick);
    expect(dup.transferArm.digest).toBe(pair.transferArm.digest);
    expect(dup.continueArm.digest).toBe(pair.continueArm.digest);

    // Null-continue control
    const nul = runTransferPair('neon_north_market_peer_40v40', 17300000, 1, {
      mode: 'null-continue',
    });
    expect(nul.deltas?.digestsIdentical).toBe(true);
    expect(nul.movedUnitTracking).toBeUndefined();
    expect(nul.inputDigest).toBe(pair.inputDigest);
    expect(nul.firstMotionDivergence).toBeNull();
  });
});
