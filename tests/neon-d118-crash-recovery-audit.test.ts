import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  D118_DEFAULT_SEED,
  D118_EXPECTED_ATTENTION_V3_DIGEST,
  assertD118Seed,
  parseAndValidateCheckpoint,
  runAdversarialCheckpointFuzz,
  runD118BattalionCampaign,
  runD118CrashRecoveryAudit,
  serializeCheckpoint,
} from '../packages/simulation-core/src/v4/d118_crash_recovery_audit/index.js';

describe('BattleLab Delivery 118 — Full-Stack Crash-Recovery, Worker Parity & Determinism Audit', () => {
  it('enforces seed partition 186,000,000-186,999,999 and rejects Astra range', () => {
    expect(assertD118Seed(186_000_001)).toBe('dev');
    expect(assertD118Seed(186_850_000)).toBe('sealed');
    expect(() => assertD118Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD118Seed(180_000_001)).toThrow(RangeError);
    expect(() => assertD118Seed(187_000_000)).toThrow(RangeError);
  });

  it('produces bit-exact identical digests across uninterrupted, Day 1/2/3 checkpoint resume, and structuredClone handoff at 3,000-soldier battalion scale', () => {
    const report = runD118CrashRecoveryAudit(D118_DEFAULT_SEED);

    expect(report.stack.commanderWeightDigest).toBe(D118_EXPECTED_ATTENTION_V3_DIGEST);
    expect(report.scale.totalBattalionSoldiers).toBe(3_000);
    expect(report.allChecksPassed).toBe(true);

    // Mid-campaign checkpoint save & resume bit-exact equality
    expect(report.checkpointParity.afterDay1.bitExactMatch).toBe(true);
    expect(report.checkpointParity.afterDay2.bitExactMatch).toBe(true);
    expect(report.checkpointParity.afterDay3.bitExactMatch).toBe(true);

    // Explicit component-level digest checks
    for (const cp of [
      report.checkpointParity.afterDay1,
      report.checkpointParity.afterDay2,
      report.checkpointParity.afterDay3,
      report.structuredCloneParity,
    ]) {
      expect(cp.rosterMatch).toBe(true);
      expect(cp.supplyMatch).toBe(true);
      expect(cp.bridgeMatch).toBe(true);
      expect(cp.refusalsMatch).toBe(true);
      expect(cp.rescuesMatch).toBe(true);
      expect(cp.campaignMatch).toBe(true);
    }

    // Adversarial checkpoint fuzzing
    expect(report.fuzzing.totalCases).toBeGreaterThanOrEqual(150);
    expect(report.fuzzing.silentAcceptCount).toBe(0);
    expect(report.fuzzing.uncaughtCrashCount).toBe(0);
    expect(report.fuzzing.rejectedCount).toBe(report.fuzzing.totalCases);

    // Zero violations across all runs
    expect(report.totalViolations.simConservation).toBe(0);
    expect(report.totalViolations.trueDead).toBe(0);
    expect(report.totalViolations.nonFinite).toBe(0);
    expect(report.totalViolations.outOfBounds).toBe(0);
    expect(report.totalViolations.fogLeak).toBe(0);
    expect(report.totalViolations.maxRosterDrift).toBe(0);
    expect(report.totalViolations.maxSupplyDrift).toBe(0);
  });

  it('rejects malformed, proto-polluted, and tampered checkpoint strings cleanly', () => {
    const partial = runD118BattalionCampaign({
      seed: 186_000_002,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      stopAfterDay: 1,
    });
    expect(partial.checkpoint).not.toBeNull();
    const validJson = serializeCheckpoint(partial.checkpoint!);
    const okRes = parseAndValidateCheckpoint(validJson);
    expect(okRes.ok).toBe(true);

    const fuzz = runAdversarialCheckpointFuzz(partial.checkpoint!);
    expect(fuzz.totalCases).toBeGreaterThanOrEqual(150);
    expect(fuzz.silentAcceptCount).toBe(0);
    expect(fuzz.uncaughtCrashCount).toBe(0);
    expect(fuzz.rejectedCount).toBe(fuzz.totalCases);
  });

  it('preserves V3 contestedRidge(133000010) tick 200 digest exact match', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let t = 0; t < 200; t++) {
      sim.step(undefined, false);
    }
    expect(sim.tick).toBe(200);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });
});
