import { describe, expect, it } from 'vitest';
import { runIntervention, scanGame, syntheticMemoryControl } from '../tools/neon-chain-recurrence/run.js';

describe('neon-chain-recurrence', () => {
  it('traces empty starts, nonzero shifts, single-option skips, and decision changes on v3_court 17800000', () => {
    const res = scanGame('v3_court', 17800000, 0);
    expect(res.general.emptyStarts).toBe(1);
    expect(res.general.nonzeroStates).toBeGreaterThan(0);
    expect(res.general.outputShifts).toBe(res.general.nonzeroStates);
    expect(res.general.decisionChanges).toBeGreaterThanOrEqual(1);
    expect(res.flips.length).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('verifies a single-choice intervention preserves prefix, changes play, and passes no-op & duplicate controls', () => {
    const base = scanGame('v3_court', 17800000, 0);
    const dup = scanGame('v3_court', 17800000, 0);
    expect(dup.digest).toBe(base.digest);

    const flip = base.flips[0]!;
    const iv = runIntervention('v3_court', 17800000, 0, flip.tick, flip.slot, flip.freshIndex);
    expect(iv.prefixIdentical).toBe(true);
    expect(iv.digestChanged).toBe(true);

    const noop = runIntervention('v3_court', 17800000, 0, flip.tick, flip.slot, flip.normalIndex);
    expect(noop.prefixIdentical).toBe(true);
    expect(noop.digestChanged).toBe(false);
    expect(noop.playerVisible).toBe(false);
    expect(noop.assignmentChanges).toEqual([]);
    expect(noop.firstDifferentTick).toBeNull();
    expect(iv.baseDigest).toBe(base.digest);
    expect(() => runIntervention('v3_court', 17800000, 0, flip.tick, flip.slot, 99)).toThrow();
  }, 60_000);

  it('verifies commander memory flip on neon_lantern_relay 17800002 seat 1', () => {
    const res = scanGame('neon_lantern_relay', 17800002, 1);
    const cmdFlip = res.flips.find((f) => f.role === 'commander');
    expect(cmdFlip).toBeDefined();
    const iv = runIntervention(
      'neon_lantern_relay',
      17800002,
      1,
      cmdFlip!.tick,
      cmdFlip!.slot,
      cmdFlip!.freshIndex,
    );
    expect(iv.prefixIdentical).toBe(true);
    expect(iv.changedRecipients.length).toBeGreaterThan(0);
    expect(iv.playerVisible).toBe(true);
    expect(iv.assignmentChanges.some((c) => c.physical && c.id === 'cob_shuttle')).toBe(true);
    expect(iv.firstDifferentTick).not.toBeNull();
    expect(iv.firstDifferentTick!).toBeLessThanOrEqual(iv.firstMotionTick!);
  }, 60_000);

  it('confirms synthetic known-positive memory shifts logits', () => {
    const ctrl = syntheticMemoryControl();
    expect(ctrl.memoryWidth).toBeGreaterThan(0);
    expect(ctrl.maxAbsLogitShift).toBeGreaterThan(0);
  });
});
