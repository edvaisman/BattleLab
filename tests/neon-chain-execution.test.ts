import { describe, expect, it } from "vitest";
import {
  crossCheckWithMatchRunner,
  runNullControl,
  traceMatch,
} from "../tools/neon-chain-execution/study.js";

describe("neon-chain-execution policy-agnostic order tracker", () => {
  it("matches tools/neural/match.ts counts and official winner on Salt Plain", () => {
    const check = crossCheckWithMatchRunner("neon_salt_plain_standard", 16000000, 0);
    expect(check.winnerMatches).toBe(true);
    expect(check.countsMatch).toBe(true);
    expect(check.tracker.accepted[0] + check.tracker.accepted[1]).toBeGreaterThan(0);
  });

  it("classifies null control no-op repeat and live manual-lock interruption cleanly", () => {
    const ctrl = runNullControl();
    expect(ctrl.syntheticNoopOutcome).toBe("noop-repeat");
    expect(ctrl.syntheticNoopArrived).toBe(0);
    expect(ctrl.syntheticNoopProgress).toBe(0);
    expect(ctrl.liveManualLockOutcome).toBe("interrupted-manual-lock");
    expect(ctrl.liveManualLockEndedTick).toBeGreaterThan(ctrl.liveManualLockAcceptedTick);
  });

  it("traces orders with physical progress and without physical effect on District", () => {
    const traced = traceMatch("v3_district", 16000000, 0);
    expect(traced.records.length).toBeGreaterThan(0);
    const withEffect = traced.records.find(
      (r) => r.firstProgressTick !== null && r.maxProgressMeters >= 2,
    );
    expect(withEffect).toBeDefined();
    expect(traced.sides[0].accepted + traced.sides[1].accepted).toBe(traced.records.length);
  });
});
