import { describe, expect, it } from "vitest";
import {
  runBrokenTraceControls,
  runDisruptionTrial,
  runNoChangeAndCheckpointControls,
  scanBaseline,
} from "../tools/neon-chain-audit/study.js";

describe("neon-chain-audit falsification study of #119 command-rules", () => {
  it("audits Salt Plain baseline, derives transfer, runs T-1/T/T+1 holds, and catches 4 broken controls", () => {
    const { scan, frames } = scanBaseline("neon_salt_plain_standard", 16200000, 0);
    expect(scan.baselineAuditOk).toBe(true);
    expect(scan.firstTransfer).not.toBeNull();
    expect(scan.sawReinforceOrRegroup).toBe(true);
    expect(scan.sawLossOrRallyRosterChange).toBe(true);

    for (const offset of [-1, 0, 1] as const) {
      const trial = runDisruptionTrial(
        "neon_salt_plain_standard",
        16200000,
        0,
        scan.firstTransfer!,
        offset,
      );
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

  it("verifies no-change deterministic replay and checkpoint restore either side of transfer", () => {
    const { scan } = scanBaseline("neon_salt_plain_standard", 16200000, 0);
    expect(scan.firstTransfer).not.toBeNull();
    const cp = runNoChangeAndCheckpointControls(
      "neon_salt_plain_standard",
      16200000,
      scan.firstTransfer!.tick,
    );
    expect(cp.noChangeReplayIdentical).toBe(true);
    expect(cp.beforeRestoreIdentical).toBe(true);
    expect(cp.afterRestoreIdentical).toBe(true);
  });

  it("audits mixed-force Ridge transfer and disruption cleanly", () => {
    const { scan } = scanBaseline("v3_ridge", 16200000, 0, 420);
    expect(scan.baselineAuditOk).toBe(true);
    expect(scan.firstTransfer).not.toBeNull();
    const trial = runDisruptionTrial("v3_ridge", 16200000, 0, scan.firstTransfer!, 0);
    expect(trial.auditOk).toBe(true);
  });

  it("reproduces Discrepancy #1: phantom reserve deploy transfer (from: -1 -> 0) for active unit sp_b2 on Salt Plain 16200002 seat 1", () => {
    const { scan } = scanBaseline("neon_salt_plain_standard", 16200002, 1, 1220);
    expect(scan.baselineAuditOk).toBe(false);
    expect(scan.baselineDiscrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "TRANSFER_SOURCE_MISMATCH",
          tick: 1220,
          seat: 1,
          unitId: "sp_b2",
        }),
      ]),
    );
  });

  it("reproduces Discrepancy #2: stale pre-lock source slot (from: 2 -> 1) after hold/release on Ridge 16200001 seat 1", () => {
    const { scan } = scanBaseline("v3_ridge", 16200001, 1, 1120);
    expect(scan.firstTransfer).not.toBeNull();
    expect(scan.firstTransfer!.unitId).toBe("side1_6");
    expect(scan.firstTransfer!.tick).toBe(1020);

    const trial = runDisruptionTrial("v3_ridge", 16200001, 1, scan.firstTransfer!, 0);
    expect(trial.holdAccepted).toBe(true);
    expect(trial.releaseAccepted).toBe(true);
    expect(trial.transferOccurredAtT).toBe(false);
    expect(trial.auditOk).toBe(false);
    expect(trial.discrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "TRANSFER_SOURCE_MISMATCH",
          tick: 1120,
          seat: 1,
          unitId: "side1_6",
        }),
      ]),
    );
  });
});
