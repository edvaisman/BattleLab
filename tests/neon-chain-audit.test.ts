import { auditChainTrace } from '../tools/neon-chain-audit/auditor.js';
import { describe, expect, it } from 'vitest';
import {
  runBrokenTraceControls,
  runDisruptionTrial,
  runNoChangeAndCheckpointControls,
  scanBaseline,
} from '../tools/neon-chain-audit/study.js';

describe('neon-chain-audit falsification study of #119 command-rules', () => {
  it('audits Salt Plain baseline, derives transfer, runs T-1/T/T+1 holds, and catches 4 broken controls', () => {
    const { scan, frames } = scanBaseline('neon_salt_plain_standard', 16200000, 0);
    expect(scan.baselineAuditOk).toBe(true);
    expect(scan.firstTransfer).not.toBeNull();
    expect(scan.sawReinforceOrRegroup).toBe(true);
    expect(scan.sawLossOrRallyRosterChange).toBe(true);

    for (const offset of [-1, 0, 1] as const) {
      const trial = runDisruptionTrial('neon_salt_plain_standard', 16200000, 0, scan.firstTransfer!, offset);
      expect(trial.holdAccepted).toBe(true);
      expect(trial.releaseAccepted).toBe(true);
      expect(trial.auditOk).toBe(true);
    }

    const broken = runBrokenTraceControls(frames);
    expect(broken.length).toBe(4);
    for (const b of broken) {
      expect(b.caught, `Expected broken control "${b.name}" to be caught`).toBe(true);
    }
  });

  it('verifies no-change deterministic replay and checkpoint restore either side of transfer', () => {
    const { scan } = scanBaseline('neon_salt_plain_standard', 16200000, 0);
    expect(scan.firstTransfer).not.toBeNull();
    const cp = runNoChangeAndCheckpointControls(
      'neon_salt_plain_standard',
      16200000,
      scan.firstTransfer!.tick,
    );
    expect(cp.noChangeReplayIdentical).toBe(true);
    expect(cp.beforeRestoreIdentical).toBe(true);
    expect(cp.afterRestoreIdentical).toBe(true);
  });

  it('finds the real return to reserve between Salt Plain reviews and rejects it without a witness', () => {
    const { frames, scan } = scanBaseline('neon_salt_plain_standard', 16200002, 1, 1220);
    expect(scan.baselineAuditOk).toBe(true);
    const frame = frames.at(-1)!;
    expect(frame.transfers).toContainEqual({ unit: 5, from: -1, to: 0 });
    expect(frame.heldBefore).toContainEqual({ unit: 5, since: 1180 });
    frame.heldBefore = [];
    expect(auditChainTrace(frames).discrepancies).toContainEqual(
      expect.objectContaining({ code: 'TRANSFER_SOURCE_MISMATCH', tick: 1220, unitId: 'sp_b2' }),
    );
  });
  it('distinguishes rejoining after a lock from a loan by a former commander', () => {
    // Reproduce the Ridge violation with just two frames. The full CLI
    // plays the original Ridge case at 16200001 ticks 1019–1120.
    const { frames } = scanBaseline('neon_salt_plain_standard', 16200000, 0, 1120);
    const before = frames.at(-2)!;
    const t = frames.at(-1)!.transfers[0];
    before.commanders[t.from].members = before.commanders[t.from].members.filter((i) => i !== t.unit);
    before.units[t.unit].locked = true;
    before.unavailable.push(t.unit);
    expect(auditChainTrace(frames).discrepancies).toContainEqual(
      expect.objectContaining({ code: 'TRANSFER_SOURCE_MISMATCH', tick: 1120, unitIndex: t.unit }),
    );
    t.from = -2;
    expect(auditChainTrace(frames).discrepancies).toEqual([]);
  });
});
