import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeD165ClusterBootstrap,
  buildD165Schedule,
  buildGrandPooled60SeedSummary,
  D165_ARENAS,
  D165_BOOTSTRAP_SEED,
  D165_COMMANDER_IDS,
  D165_DEFAULT_BOOTSTRAP_REPLICATES,
  D165_DEFAULT_DECISION_INTERVAL_TICKS,
  D165_DEFAULT_MAX_TICKS,
  D165_SEED_MAX,
  D165_SEED_MIN,
  D165_SEEDS,
  D165_V3_PARITY_EXPECTED_DIGEST,
  runD165Match,
  type D165EliteChampionshipReport,
} from '../packages/simulation-core/src/v4/d165_elite_4way_championship/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D155_ROUTER_V4_POLICY } from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import { D158_ROUTER_V4_V3_POLICY } from '../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';

describe('BattleLab D165 — 12-Seed 4-Commander Elite Championship', () => {
  it('uses isolated 234M seed namespace disjoint from Astra and Antigravity', () => {
    expect(D165_SEEDS.length).toBe(12);
    expect(D165_SEEDS[0]).toBe(234_500_001);
    expect(D165_SEEDS[11]).toBe(234_500_012);
    for (const s of D165_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D165_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D165_SEED_MAX);
      expect(s < 67_000_000 || s > 69_999_999).toBe(true);
      expect(s < 202_000_000 || s > 202_999_999).toBe(true);
    }
  });

  it('builds 432 ordered round-robin matches across 12 seeds × 3 arenas × 12 pairs', () => {
    expect(D165_COMMANDER_IDS).toEqual([
      'theater_meta_router_v4',
      'theater_meta_router_v4_v3',
      'attention_memory_v3',
      'rules_baseline',
    ]);
    expect(D165_ARENAS).toEqual([
      'v4_true_symmetric_crossing',
      'v4_true_symmetric_ridge',
      'v4_true_symmetric_supply',
    ]);
    expect(D155_ROUTER_V4_POLICY.trueSymmetricRoutingTable.v4_true_symmetric_ridge).toBe(
      'attention_memory_v2',
    );
    expect(D158_ROUTER_V4_V3_POLICY.trueSymmetricRoutingTable.v4_true_symmetric_ridge).toBe(
      'attention_memory_v3',
    );

    const schedule = buildD165Schedule();
    expect(schedule.length).toBe(432);
    expect(schedule.every((m) => m.seat0 !== m.seat1)).toBe(true);
    expect(schedule.every((m) => m.maxTicks === D165_DEFAULT_MAX_TICKS)).toBe(true);
    expect(
      schedule.every((m) => m.decisionIntervalTicks === D165_DEFAULT_DECISION_INTERVAL_TICKS),
    ).toBe(true);
  });

  it('preserves V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.seed).toBe(133_000_010);
    expect(parity.tick).toBe(200);
    expect(parity.digest).toBe(D165_V3_PARITY_EXPECTED_DIGEST);
  });

  it('executes a live symmetric match with zero violations', () => {
    const match = runD165Match({
      arena: 'v4_true_symmetric_ridge',
      seed: 234_500_001,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
      maxTicks: 400,
      decisionIntervalTicks: 100,
    });
    expect(match.symmetricExecution).toBe(true);
    expect(match.violations).toEqual({
      conservation: 0,
      trueDead: 0,
      fogLeak: 0,
      nan: 0,
    });
  });

  const d165ReportPath = resolve('evidence/d165-elite-championship-report.json');
  it.skipIf(!existsSync(d165ReportPath))(
    'validates the full archived D165 report JSON, bootstrap determinism, and 60-seed pool',
    () => {
      const reportPath = d165ReportPath;
      expect(existsSync(reportPath)).toBe(true);
      const report = JSON.parse(readFileSync(reportPath, 'utf8')) as D165EliteChampionshipReport;

    expect(report.delivery).toBe('D165');
    expect(report.symmetricExecution).toBe(true);
    expect(report.symmetryFixesActive).toEqual({
      d143ChainFix: true,
      d149SupplyNeuralFix: true,
    });
    expect(report.matchCount).toBe(432);
    expect(report.matches.length).toBe(432);
    expect(report.violations).toEqual({
      conservation: 0,
      trueDead: 0,
      fogLeak: 0,
      nan: 0,
    });
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe(D165_V3_PARITY_EXPECTED_DIGEST);
    expect(report.standings.length).toBe(4);
    expect(report.headToHead.length).toBe(6);

    // Every match archived with symmetricExecution=true and 0 violations
    for (const m of report.matches) {
      expect(m.symmetricExecution).toBe(true);
      expect(m.violations).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });
    }

    // Cluster bootstrap determinism check
    expect(report.clusterBootstrap.method).toBe('pure_12_seed_cluster_bootstrap');
    expect(report.clusterBootstrap.hybridApproximationUsed).toBe(false);
    expect(report.clusterBootstrap.clusterCount).toBe(12);
    expect(report.clusterBootstrap.replicates).toBe(D165_DEFAULT_BOOTSTRAP_REPLICATES);

    const replayCb = computeD165ClusterBootstrap({
      commanders: D165_COMMANDER_IDS,
      matches: report.matches,
      anchorCommander: 'rules_baseline',
      replicates: D165_DEFAULT_BOOTSTRAP_REPLICATES,
      rngSeed: D165_BOOTSTRAP_SEED,
    });
    expect(replayCb).toEqual(report.clusterBootstrap);

    // Verify 60-seed grand-pooled arithmetic
    const v4VsRules = report.headToHead.find(
      (h) => h.commanderA === 'theater_meta_router_v4' && h.commanderB === 'rules_baseline',
    )!;
    expect(v4VsRules.games).toBe(72);
    const expectedPooled = buildGrandPooled60SeedSummary({
      games: v4VsRules.games,
      wins: v4VsRules.winsA,
      draws: v4VsRules.draws,
      losses: v4VsRules.winsB,
    });
    expect(report.secondaryGrandPooled60Seed).toEqual(expectedPooled);
    expect(report.secondaryGrandPooled60Seed.totalSeeds).toBe(60);
    expect(report.secondaryGrandPooled60Seed.totalH2HMatches).toBe(360);
  });
});
