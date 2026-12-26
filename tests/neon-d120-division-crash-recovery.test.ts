import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  D120_DEFAULT_SEED,
  D120_EXPECTED_ATTENTION_V3_DIGEST,
  D120_TOTAL_DIVISION_SOLDIERS,
  assertD120Seed,
  parseAndValidateCheckpoint,
  runAdversarialCheckpointFuzz,
  runD120DivisionCampaign,
  runD120DivisionCrashRecoveryAudit,
  serializeCheckpoint,
} from '../packages/simulation-core/src/v4/d120_division_crash_recovery/index.js';

describe('BattleLab Delivery 120 — Division-Scale (10,000-Soldier) Crash-Recovery, Checkpoint Serialization & Worker Parity Audit', () => {
  it('enforces seed partition 188,000,000-188,999,999 and rejects Astra range', () => {
    expect(assertD120Seed(188_000_001)).toBe('dev');
    expect(assertD120Seed(188_850_000)).toBe('sealed');
    expect(() => assertD120Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD120Seed(186_000_001)).toThrow(RangeError);
    expect(() => assertD120Seed(187_999_999)).toThrow(RangeError);
    expect(() => assertD120Seed(189_000_000)).toThrow(RangeError);
  });

  it('produces bit-exact identical digests across uninterrupted, Day 1/2/3 checkpoint resume, and structuredClone handoff at 10,000-soldier division scale', () => {
    const report = runD120DivisionCrashRecoveryAudit(D120_DEFAULT_SEED);

    expect(report.stack.commanderWeightDigest).toBe(D120_EXPECTED_ATTENTION_V3_DIGEST);
    expect(report.scale.totalDivisionSoldiers).toBe(D120_TOTAL_DIVISION_SOLDIERS);
    expect(report.scale.initialBlueRoster).toBe(5_000);
    expect(report.scale.enemyPerDay).toBe(5_000);
    expect(report.uninterrupted.peakTotalSoldiersOnField).toBe(10_000);
    expect(report.allChecksPassed).toBe(true);

    // Mid-campaign checkpoint save & resume bit-exact equality
    expect(report.checkpointParity.afterDay1.bitExactMatch).toBe(true);
    expect(report.checkpointParity.afterDay2.bitExactMatch).toBe(true);
    expect(report.checkpointParity.afterDay3.bitExactMatch).toBe(true);

    // Checkpoint latency & size sanity checks
    for (const cp of [
      report.checkpointParity.afterDay1,
      report.checkpointParity.afterDay2,
      report.checkpointParity.afterDay3,
    ]) {
      expect(cp.checkpointBytes).toBeGreaterThan(0);
      expect(cp.serializeMs).toBeGreaterThanOrEqual(0);
      expect(cp.deserializeMs).toBeGreaterThanOrEqual(0);
    }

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

    // Adversarial checkpoint fuzzing (>= 200 vectors)
    expect(report.fuzzing.totalCases).toBeGreaterThanOrEqual(200);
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
  }, 180_000);

  it('rejects >= 200 malformed, proto-polluted, 10k-tampered, and oversized checkpoint vectors cleanly', () => {
    const partial = runD120DivisionCampaign({
      seed: 188_000_002,
      opponentMode: 'neural_nemesis',
      friendlyOpsMode: 'mlp_v4_plus_rescue_logistics',
      stopAfterDay: 1,
    });
    expect(partial.checkpoint).not.toBeNull();
    const validJson = serializeCheckpoint(partial.checkpoint!);
    const okRes = parseAndValidateCheckpoint(validJson);
    expect(okRes.ok).toBe(true);

    const fuzz = runAdversarialCheckpointFuzz(partial.checkpoint!);
    expect(fuzz.totalCases).toBeGreaterThanOrEqual(200);
    expect(fuzz.silentAcceptCount).toBe(0);
    expect(fuzz.uncaughtCrashCount).toBe(0);
    expect(fuzz.rejectedCount).toBe(fuzz.totalCases);
  }, 120_000);

  it('preserves V3 contestedRidge(133000010) tick 200 digest exact match', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let t = 0; t < 200; t++) {
      sim.step(undefined, false);
    }
    expect(sim.tick).toBe(200);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });
});
