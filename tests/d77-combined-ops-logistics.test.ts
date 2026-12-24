import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  D77_DEV_SEEDS,
  D77_SEALED_SEEDS,
  assertConservationLedger,
  assertNonNegativeInt,
  runCombinedOpsTheater,
  runD77Benchmark,
} from '../packages/simulation-core/src/v4/s3/d77_combined_ops_logistics/index.js';

describe('Delivery 77 — Combined-Ops Multi-Bridge Logistics & Engineer Alternation', () => {
  it('enforces strict non-negative integer supply validation', () => {
    expect(assertNonNegativeInt(0, 'zero')).toBe(0);
    expect(assertNonNegativeInt(42, 'int')).toBe(42);
    expect(() => assertNonNegativeInt(-1, 'neg')).toThrow();
    expect(() => assertNonNegativeInt(1.5, 'frac')).toThrow();
    expect(() => assertNonNegativeInt(Number.NaN, 'nan')).toThrow();
    expect(() => assertNonNegativeInt(Number.POSITIVE_INFINITY, 'inf')).toThrow();
  });

  it('maintains exact integer conservation (0 drift) for all 4 commodities in both modes', () => {
    for (const mode of ['naive_baseline', 'combined_ops_v4'] as const) {
      const res = runCombinedOpsTheater(145000001, mode);
      expect(res.ledger.ok).toBe(true);
      expect(res.ledger.totalDrift).toBe(0);
      expect(() => assertConservationLedger(res.ledger)).not.toThrow();
      for (const commodity of ['ammo', 'rations', 'fuel', 'medkits'] as const) {
        const entry = res.ledger.byCommodity[commodity];
        expect(entry.drift).toBe(0);
        expect(entry.ok).toBe(true);
        expect(entry.inDepot + entry.inTransit + entry.delivered + entry.consumed + entry.lost).toBe(
          entry.spawned,
        );
      }
    }
  });

  it('reproduces head-on bridge deadlock in naive_baseline and eliminates it in combined_ops_v4', () => {
    const naive = runCombinedOpsTheater(145000001, 'naive_baseline');
    const combined = runCombinedOpsTheater(145000001, 'combined_ops_v4');

    expect(naive.metrics.headOnDeadlockOccurred).toBe(true);
    expect(naive.metrics.headOnDeadlockTicks).toBeGreaterThan(0);

    expect(combined.metrics.headOnDeadlockOccurred).toBe(false);
    expect(combined.metrics.headOnDeadlockTicks).toBe(0);
    expect(combined.metrics.supplyThroughput).toBeGreaterThan(naive.metrics.supplyThroughput);
    expect(combined.metrics.starvationRate).toBeLessThanOrEqual(naive.metrics.starvationRate);
  });

  it('completes interruptible live engineer bridge repair with preserved partial progress', () => {
    const res = runCombinedOpsTheater(145000003, 'combined_ops_v4');
    const bridge = res.crossings.find((c) => c.id === 'central_bridge')!;

    expect(bridge.demolishedAtTick).not.toBeNull();
    expect(bridge.repairedAtTick).not.toBeNull();
    expect(bridge.permanentlyCleared).toBe(true);
    expect(bridge.status).toBe('cleared');
    expect(bridge.interruptCount).toBeGreaterThanOrEqual(1);
    expect(bridge.threatTicks).toBeGreaterThan(0);
    expect(res.metrics.bridgeRepairCompletion).toBe(1);
    expect(res.metrics.convoyRecoveryCompletion).toBe(1);

    const interruptEvent = res.events.find((e) => e.type === 'engineer_interrupted');
    const resumeEvent = res.events.find((e) => e.type === 'engineer_resumed');
    expect(interruptEvent).toBeDefined();
    expect(resumeEvent).toBeDefined();
    expect(resumeEvent!.tick).toBeGreaterThan(interruptEvent!.tick);
  });

  it('fails to repair demolished bridge and recover disrupted convoys in naive_baseline', () => {
    const res = runCombinedOpsTheater(145000001, 'naive_baseline');
    const bridge = res.crossings.find((c) => c.id === 'central_bridge')!;

    expect(bridge.demolishedAtTick).not.toBeNull();
    expect(bridge.repairedAtTick).toBeNull();
    expect(bridge.permanentlyCleared).toBe(false);
    expect(res.metrics.bridgeRepairCompletion).toBe(0);
    expect(res.metrics.convoyRecoveryCompletion).toBeLessThan(1);
  });

  it('produces bit-exact deterministic digests across replays on dev and sealed seeds', () => {
    for (const seed of [...D77_DEV_SEEDS.slice(0, 3), ...D77_SEALED_SEEDS.slice(0, 2)]) {
      const a = runCombinedOpsTheater(seed, 'combined_ops_v4');
      const b = runCombinedOpsTheater(seed, 'combined_ops_v4');
      expect(a.metrics.digest).toBe(b.metrics.digest);
      expect(a.metrics.digest).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it('passes full dev (10 seeds) and sealed (6 seeds) benchmark contract', () => {
    const report = runD77Benchmark();

    expect(report.processEnvFlagsAdded).toBe(0);
    expect(report.deterministicReplayVerified).toBe(true);

    // Seed range hygiene: 145M–145.99M only, zero overlap with Astra's 67M–69.99M
    for (const s of report.seedAllocation.devSeeds) {
      expect(s).toBeGreaterThanOrEqual(145_000_000);
      expect(s).toBeLessThanOrEqual(145_849_999);
    }
    for (const s of report.seedAllocation.sealedSeeds) {
      expect(s).toBeGreaterThanOrEqual(145_850_000);
      expect(s).toBeLessThanOrEqual(145_999_999);
    }

    // Combined-ops invariants across both splits
    for (const summary of [report.summaries.devCombinedOps, report.summaries.sealedCombinedOps]) {
      expect(summary.headOnDeadlockRate).toBe(0);
      expect(summary.bridgeRepairCompletion).toBe(1);
      expect(summary.convoyRecoveryCompletion).toBe(1);
      expect(summary.maxConservationDrift).toBe(0);
      expect(summary.deterministicReplayPassRate).toBe(1);
    }

    // Naive baseline shows clear failures on both splits
    for (const summary of [report.summaries.devNaive, report.summaries.sealedNaive]) {
      expect(summary.headOnDeadlockRate).toBe(1);
      expect(summary.bridgeRepairCompletion).toBe(0);
      expect(summary.maxConservationDrift).toBe(0);
    }

    // Clear throughput improvement over naive baseline
    expect(report.summaries.devCombinedOps.meanSupplyThroughput).toBeGreaterThan(
      report.summaries.devNaive.meanSupplyThroughput,
    );
    expect(report.summaries.sealedCombinedOps.meanSupplyThroughput).toBeGreaterThan(
      report.summaries.sealedNaive.meanSupplyThroughput,
    );
  });

  it('contains zero process.env references in D77 module files', () => {
    const dir = join(
      process.cwd(),
      'packages/simulation-core/src/v4/s3/d77_combined_ops_logistics',
    );
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) {
      const content = readFileSync(join(dir, f), 'utf8');
      expect(content).not.toMatch(/process\.env/);
    }
  });
});
