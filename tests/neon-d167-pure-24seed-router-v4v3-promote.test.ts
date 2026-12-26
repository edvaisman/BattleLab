import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  D158_ROUTER_V4_V3_DIGEST,
  routeTheaterV4V3,
} from '../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';
import {
  assertD167Seed,
  buildD167Schedule,
  buildD167SeedClusterSummaries,
  D167_ANTIGRAVITY_SEED_MAX,
  D167_ANTIGRAVITY_SEED_MIN,
  D167_ASTRA_SEED_MAX,
  D167_ASTRA_SEED_MIN,
  D167_BOOTSTRAP_SEED,
  D167_DEFAULT_BOOTSTRAP_REPLICATES,
  D167_SEED_MAX,
  D167_SEED_MIN,
  D167_SEEDS,
  D167_V3_PARITY_EXPECTED_DIGEST,
  runD167PureSeedClusterBootstrap,
  scoreRateToEloDiff,
  wilsonCi95,
  type D167MatchResult,
  type D167PromotionReport,
} from '../packages/simulation-core/src/v4/d167_pure_24seed_router_v4v3_promote/index.js';

describe('D167 pure 24-seed cluster-bootstrap promotion test (theater_meta_router_v4_v3)', () => {
  it('enforces sealed 236M seed namespace disjoint from Astra and Antigravity', () => {
    expect(D167_SEEDS).toHaveLength(24);
    expect(D167_SEEDS[0]).toBe(236_500_001);
    expect(D167_SEEDS[23]).toBe(236_500_024);
    expect(new Set(D167_SEEDS).size).toBe(24);
    for (const seed of D167_SEEDS) {
      expect(seed).toBeGreaterThanOrEqual(D167_SEED_MIN);
      expect(seed).toBeLessThanOrEqual(D167_SEED_MAX);
      expect(seed < D167_ASTRA_SEED_MIN || seed > D167_ASTRA_SEED_MAX).toBe(true);
      expect(seed < D167_ANTIGRAVITY_SEED_MIN || seed > D167_ANTIGRAVITY_SEED_MAX).toBe(true);
      expect(() => assertD167Seed(seed)).not.toThrow();
    }
    expect(() => assertD167Seed(67_500_001)).toThrow(RangeError);
    expect(() => assertD167Seed(202_500_001)).toThrow(RangeError);
  });

  it('builds exact 144-match schedule across 3 true-symmetric arenas and both seat orders', () => {
    const schedule = buildD167Schedule();
    expect(schedule).toHaveLength(144);
    for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
      const aRows = schedule.filter((r) => r.arena === arena);
      expect(aRows).toHaveLength(48);
      expect(aRows.filter((r) => r.seat0 === 'theater_meta_router_v4_v3')).toHaveLength(24);
      expect(aRows.filter((r) => r.seat0 === 'rules_baseline')).toHaveLength(24);
    }
    expect(D158_ROUTER_V4_V3_DIGEST).toBe('4e694aabcb43368f');
    expect(routeTheaterV4V3('v4_true_symmetric_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4V3('v4_true_symmetric_ridge').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV4V3('v4_true_symmetric_supply').selectedCommander).toBe('rules_baseline');
  });

  it('computes deterministic pure 24-seed cluster bootstrap with zero hybrid approximation', () => {
    const synthetic: D167MatchResult[] = [];
    let idx = 0;
    for (let sIdx = 0; sIdx < D167_SEEDS.length; sIdx += 1) {
      const seed = D167_SEEDS[sIdx];
      for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
        for (const seatOrder of [0, 1] as const) {
          const routerV4V3Seat: 0 | 1 = seatOrder === 0 ? 0 : 1;
          const win = arena === 'v4_true_symmetric_ridge' ? sIdx % 4 !== 0 : (sIdx + seatOrder) % 3 === 0;
          const draw = !win && arena === 'v4_true_symmetric_crossing';
          const outcome: 'win' | 'draw' | 'loss' = win ? 'win' : draw ? 'draw' : 'loss';
          const winnerSide: 0 | 1 | 'draw' =
            outcome === 'draw' ? 'draw' : outcome === 'win' ? routerV4V3Seat : ((1 - routerV4V3Seat) as 0 | 1);
          synthetic.push({
            matchIndex: idx++,
            seed,
            arena,
            logicalTheater: arena,
            seat0: routerV4V3Seat === 0 ? 'theater_meta_router_v4_v3' : 'rules_baseline',
            seat1: routerV4V3Seat === 1 ? 'theater_meta_router_v4_v3' : 'rules_baseline',
            symmetricExecution: true,
            winner:
              winnerSide === 'draw'
                ? 'draw'
                : winnerSide === routerV4V3Seat
                  ? 'theater_meta_router_v4_v3'
                  : 'rules_baseline',
            winnerSide,
            routerV4V3Seat,
            routerV4V3Outcome: outcome,
            routerV4V3Score: outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0,
            margin: outcome === 'win' ? 0.05 : outcome === 'loss' ? -0.05 : 0,
            routerV4V3Margin: outcome === 'win' ? 0.05 : outcome === 'loss' ? -0.05 : 0,
            ticks: 1600,
            maxTicks: 1600,
            decisionIntervalTicks: 100,
            seat0Score: 0,
            seat1Score: 0,
            seat0LatencyMeanMs: 0.1,
            seat1LatencyMeanMs: 0.1,
            seat0RoutedCounts: {},
            seat1RoutedCounts: {},
            violations: { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 },
          });
        }
      }
    }

    const clusters = buildD167SeedClusterSummaries(synthetic);
    expect(clusters).toHaveLength(24);
    const boot1 = runD167PureSeedClusterBootstrap(clusters, {
      replicates: D167_DEFAULT_BOOTSTRAP_REPLICATES,
      rngSeed: D167_BOOTSTRAP_SEED,
    });
    const boot2 = runD167PureSeedClusterBootstrap(clusters, {
      replicates: D167_DEFAULT_BOOTSTRAP_REPLICATES,
      rngSeed: D167_BOOTSTRAP_SEED,
    });
    expect(boot1).toEqual(boot2);
    expect(boot1.method).toBe('pure_24_seed_cluster_bootstrap');
    expect(boot1.hybridApproximationUsed).toBe(false);
    expect(boot1.clusterCount).toBe(24);
    expect(boot1.replicates).toBe(10_000);
    expect(boot1.overallWinRateCi95.lower).toBeLessThanOrEqual(boot1.overallWinRateCi95.mean);
    expect(boot1.overallWinRateCi95.mean).toBeLessThanOrEqual(boot1.overallWinRateCi95.upper);
    expect(scoreRateToEloDiff(0.5)).toBeCloseTo(0, 6);
    const [wLo, wHi] = wilsonCi95(72, 144);
    expect(wLo).toBeLessThan(0.5);
    expect(wHi).toBeGreaterThan(0.5);
  });

  it('preserves exact V3 parity digest 261fe2f9743dce02', () => {
    const res = runD142V3ParityCheck();
    expect(res.digest).toBe(D167_V3_PARITY_EXPECTED_DIGEST);
  });

  it('validates saved D167 report artifact schema and match consistency if present', () => {
    const reportPath = resolve('artifacts/d167-router-v4v3-report.json');
    if (!existsSync(reportPath)) return;
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as D167PromotionReport;
    expect(report.delivery).toBe('D167');
    expect(report.symmetricExecution).toBe(true);
    expect(report.symmetryFixesActive.d143ChainFix).toBe(true);
    expect(report.symmetryFixesActive.d149SupplyNeuralFix).toBe(true);
    expect(report.matchCount).toBe(144);
    expect(report.matches).toHaveLength(144);
    expect(report.perSeedSummaries).toHaveLength(24);
    expect(report.clusterBootstrap.hybridApproximationUsed).toBe(false);
    expect(report.clusterBootstrap.clusterCount).toBe(24);
    expect(report.clusterBootstrap.replicates).toBe(10_000);
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe('261fe2f9743dce02');
    expect(report.violations).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });
    expect(report.secondaryPooled48Seed.totalSeeds).toBe(48);
    expect(report.secondaryPooled48Seed.totalH2HMatches).toBe(288);

    const w = report.matches.filter((m) => m.routerV4V3Outcome === 'win').length;
    const d = report.matches.filter((m) => m.routerV4V3Outcome === 'draw').length;
    const l = report.matches.filter((m) => m.routerV4V3Outcome === 'loss').length;
    expect(w).toBe(report.overall.wins);
    expect(d).toBe(report.overall.draws);
    expect(l).toBe(report.overall.losses);
  });
});
