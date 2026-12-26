import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildD168ReportFromMatches,
  buildD168SeedClusters,
  computeD168ClusterBootstrap,
  d168ExactTwoSidedBinomialP,
  D165_RIDGE_H2H_REFERENCE,
  D168_BOOTSTRAP_SEED,
  D168_DEFAULT_BOOTSTRAP_REPLICATES,
  D168_SEED_MAX,
  D168_SEED_MIN,
  D168_SEEDS,
  D168_V3_PARITY_EXPECTED_DIGEST,
  type D168RidgeCrownReport,
} from '../packages/simulation-core/src/v4/d168_48seed_ridge_crown/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';

const REPORT_PATH = resolve('evidence-d168/d168-ridge-crown-report.json');

describe('D168 48-Seed Direct Ridge Head-to-Head Showdown', () => {
  it('uses 48 fresh sealed seeds in namespace 237M disjoint from Astra and Antigravity', () => {
    expect(D168_SEEDS).toHaveLength(48);
    expect(D168_SEEDS[0]).toBe(237_500_001);
    expect(D168_SEEDS[47]).toBe(237_500_048);
    expect(new Set(D168_SEEDS).size).toBe(48);
    for (const s of D168_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D168_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D168_SEED_MAX);
      expect(s < 67_000_000 || s > 69_999_999).toBe(true);
      expect(s < 202_000_000 || s > 202_999_999).toBe(true);
    }
  });

  it('preserves exact V3 contestedRidge(133000010) tick 200 parity digest', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.digest).toBe(D168_V3_PARITY_EXPECTED_DIGEST);
  });

  const hasD168Report = existsSync(REPORT_PATH);

  it.skipIf(!hasD168Report)('validates D168 report schema, 96 archived matches, routing, and 0 violations', () => {
    expect(existsSync(REPORT_PATH)).toBe(true);
    const report = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as D168RidgeCrownReport;
    expect(report.delivery).toBe('D168');
    expect(report.arena).toBe('v4_true_symmetric_ridge');
    expect(report.symmetricExecution).toBe(true);
    expect(report.symmetryFixesActive.d143ChainFix).toBe(true);
    expect(report.symmetryFixesActive.d149SupplyNeuralFix).toBe(true);
    expect(report.matchCount).toBe(96);
    expect(report.matches).toHaveLength(96);
    expect(report.seeds).toHaveLength(48);
    expect(report.seedClusters).toHaveLength(48);
    expect(report.ridgeSpecialistRouting.theater_meta_router_v4_v3).toBe('attention_memory_v3');
    expect(report.ridgeSpecialistRouting.theater_meta_router_v4).toBe('attention_memory_v2');
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe(D168_V3_PARITY_EXPECTED_DIGEST);
    expect(report.violations).toEqual({
      conservation: 0,
      trueDead: 0,
      fogLeak: 0,
      nan: 0,
    });
    for (const m of report.matches) {
      expect(m.symmetricExecution).toBe(true);
      expect(m.arena).toBe('v4_true_symmetric_ridge');
      expect(m.violations).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });
    }
  });

  it.skipIf(!hasD168Report)('produces deterministic pure 48-seed cluster bootstrap results with hybridApproximationUsed=false', () => {
    const report = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as D168RidgeCrownReport;
    const clusters = buildD168SeedClusters(report.matches);
    const b1 = computeD168ClusterBootstrap(
      clusters,
      D168_DEFAULT_BOOTSTRAP_REPLICATES,
      D168_BOOTSTRAP_SEED,
    );
    const b2 = computeD168ClusterBootstrap(
      clusters,
      D168_DEFAULT_BOOTSTRAP_REPLICATES,
      D168_BOOTSTRAP_SEED,
    );
    expect(b1.method).toBe('pure_48_seed_cluster_bootstrap');
    expect(b1.replicates).toBe(10_000);
    expect(b1.clusterCount).toBe(48);
    expect(b1.matchesPerCluster).toBe(2);
    expect(b1.hybridApproximationUsed).toBe(false);
    expect(b1).toEqual(b2);
    expect(b1).toEqual(report.clusterBootstrap);
  });

  it.skipIf(!hasD168Report)('recomputes exact report digest and secondary 60-seed pooled Ridge H2H totals', () => {
    const report = JSON.parse(readFileSync(REPORT_PATH, 'utf8')) as D168RidgeCrownReport;
    const recomputed = buildD168ReportFromMatches(report.matches, {
      bootstrapReplicates: D168_DEFAULT_BOOTSTRAP_REPLICATES,
      bootstrapSeed: D168_BOOTSTRAP_SEED,
      runParityCheck: false,
    });
    expect(recomputed.reportDigest).toBe(report.reportDigest);
    expect(report.secondaryPooled60Seed.d165Component.v4v3Wins).toBe(
      D165_RIDGE_H2H_REFERENCE.v4v3Wins,
    );
    expect(report.secondaryPooled60Seed.d165Component.draws).toBe(D165_RIDGE_H2H_REFERENCE.draws);
    expect(report.secondaryPooled60Seed.d165Component.v4Wins).toBe(D165_RIDGE_H2H_REFERENCE.v4Wins);
    expect(report.secondaryPooled60Seed.combined.seedsCount).toBe(60);
    expect(report.secondaryPooled60Seed.combined.matches).toBe(120);
    expect(
      report.secondaryPooled60Seed.combined.v4v3Wins +
        report.secondaryPooled60Seed.combined.draws +
        report.secondaryPooled60Seed.combined.v4Wins,
    ).toBe(120);
    expect(report.primaryResult.exactBinomialP).toBe(
      d168ExactTwoSidedBinomialP(report.primaryResult.v4v3Wins, report.primaryResult.v4Wins),
    );
  });
});
