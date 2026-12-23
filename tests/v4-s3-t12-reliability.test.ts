import { describe, expect, it } from 'vitest';
import { profileGame } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  FIXED_DT,
  assertTeam12Seed,
  buildOppositionScenario,
  runAllRedTeamProbes,
  runCrashRecoveryProbe,
  runLoadBenchmark,
  runOppositionComparison,
} from '@battlelab/simulation-core';

const DEV_SEEDS = [104_000_001, 104_000_002, 104_000_003];
const SEALED_SEEDS = [104_850_001, 104_850_002];

describe('V4 S3 Team 12 — Independent Opposition & Reliability', () => {
  it('enforces strict Team 12 seed partition (104M) and blocks Astra 67-69M', () => {
    expect(() => assertTeam12Seed(104_000_000, 'dev')).not.toThrow();
    expect(() => assertTeam12Seed(104_849_999, 'dev')).not.toThrow();
    expect(() => assertTeam12Seed(104_850_000, 'sealed')).not.toThrow();
    expect(() => assertTeam12Seed(104_999_999, 'sealed')).not.toThrow();

    expect(() => assertTeam12Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertTeam12Seed(68_500_000)).toThrow(RangeError);
    expect(() => assertTeam12Seed(104_850_000, 'dev')).toThrow(RangeError);
    expect(() => assertTeam12Seed(104_849_999, 'sealed')).toThrow(RangeError);
  });

  it('passes all 5 independent red-team probes', () => {
    const results = runAllRedTeamProbes(104_000_001, 104_000_002);
    expect(results).toHaveLength(5);
    for (const r of results) {
      expect(r.passed, `${r.id} (${r.name}) failed: ${r.details}`).toBe(true);
    }
  });

  it('rejects corrupted checkpoints and recovers bit-exactly from last valid checkpoint', () => {
    const scenario = buildOppositionScenario(104_000_007, 'flanking', 120);
    const report = runCrashRecoveryProbe(scenario, 40, 80);

    expect(report.corruptionsRejected.truncatedJson.rejected).toBe(true);
    expect(report.corruptionsRejected.staleChecksum.rejected).toBe(true);
    expect(report.corruptionsRejected.badVersionTag.rejected).toBe(true);
    expect(report.corruptionsRejected.missingTickState.rejected).toBe(true);
    expect(report.exactMatch).toBe(true);
    expect(report.recoveredDigest).toBe(report.baselineDigest);
    expect(report.recoveredHash).toBe(report.baselineHash);
    expect(report.checkpointBytes).toBeGreaterThan(0);
  });

  it('survives 10,000-agent load stress test with bounded health and deterministic digest', () => {
    const run1 = runLoadBenchmark({
      seed: 104_000_010,
      ticks: 10,
      armySizePerSide: 5000,
    });
    const run2 = runLoadBenchmark({
      seed: 104_000_010,
      ticks: 10,
      armySizePerSide: 5000,
    });

    expect(run1.agentCount).toBe(10_000);
    expect(run1.allFinite).toBe(true);
    expect(run1.conservationOk).toBe(true);
    expect(run1.outOfBoundsAgents).toBe(0);
    expect(run1.maxStepDisplacement).toBeLessThan(4.0);
    expect(run1.digest).toBe(run2.digest);
    expect(run1.stateHash).toBe(run2.stateHash);
  });

  it('compares fair baseline opposition vs adaptive flanking red-team in dev and sealed splits', () => {
    const devReport = runOppositionComparison('dev', DEV_SEEDS, 260, 240);
    const sealedReport = runOppositionComparison('sealed', SEALED_SEEDS, 260, 240);

    expect(devReport.summary.pairedCount).toBe(DEV_SEEDS.length);
    expect(devReport.summary.zeroHiddenStateLeakage).toBe(true);
    expect(devReport.flanking.every((r) => r.side1OrdersIssued > 0)).toBe(true);

    expect(sealedReport.summary.pairedCount).toBe(SEALED_SEEDS.length);
    expect(sealedReport.summary.zeroHiddenStateLeakage).toBe(true);
    expect(sealedReport.flanking.every((r) => r.side1OrdersIssued > 0)).toBe(true);
  });

  it('preserves ordinary V3 v3_contested_ridge digests bit-for-bit', () => {
    const expected = [
      { seed: 18_100_000, digest: '80f9f8b2c3e714a9', hash: '2bb26874' },
      { seed: 104_000_001, digest: '2fd35614ff73fa63', hash: '64194fe5' },
    ];
    for (const row of expected) {
      const scenario = profileGame('v3_contested_ridge', row.seed);
      expect(scenario).toBeTruthy();
      const sim = new BattleSimulation(scenario!, false);
      for (let i = 0; i < 60; i++) sim.step(FIXED_DT, false);
      expect(sim.getStateDigest()).toBe(row.digest);
      expect(sim.getStateHash()).toBe(row.hash);
    }
  });
});
