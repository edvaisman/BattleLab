import { describe, expect, it } from "vitest";
import {
  checkReplayStability,
  runInformationBoundaryProbes,
} from "../tools/neon-chain-sight/study.js";

describe("neon-chain-sight observation boundary and isolation probes", () => {
  it("proves deterministic replay stability of menu and tensor digests on District and Salt Plain", () => {
    const dist = checkReplayStability("v3_district", 16700000, 220);
    expect(dist.replayBitwiseIdentical).toBe(true);
    expect(dist.generalDecisions).toBeGreaterThan(0);
    expect(dist.commanderDecisions).toBeGreaterThan(0);

    const sp = checkReplayStability("neon_salt_plain_standard", 16700000, 220);
    expect(sp.replayBitwiseIdentical).toBe(true);
    expect(sp.generalDecisions).toBeGreaterThan(0);
    expect(sp.commanderDecisions).toBeGreaterThan(0);
  });

  it("enforces enemy secrecy, age 119/120 expiry, dispatch filtering, cross-command isolation, and catches leaky negative control", () => {
    const probes = runInformationBoundaryProbes("v3_district", 16700000, 0);
    expect(probes.length).toBeGreaterThanOrEqual(15);
    for (const p of probes) {
      expect(p.passed, `Probe "${p.name}" failed: ${JSON.stringify(p.firstDiff)}`).toBe(true);
    }
    const leaky = probes.find((p) => p.name === "negative-control-leaky-reader-caught");
    expect(leaky?.actualChanged).toBe(true);
    expect(leaky?.firstDiff?.tensor).toBe("context");
    expect(leaky?.firstDiff?.index).toBe(0);
  });

  it("passes all information-boundary probes on Salt Plain seat 1 as well", () => {
    const probes = runInformationBoundaryProbes("neon_salt_plain_standard", 16700000, 1);
    for (const p of probes) {
      expect(p.passed, `Probe "${p.name}" failed: ${JSON.stringify(p.firstDiff)}`).toBe(true);
    }
  });
});
