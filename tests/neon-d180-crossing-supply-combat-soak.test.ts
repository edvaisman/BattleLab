import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertD180Seed,
  buildD180Schedule,
  D180_CROSSING_ARENA,
  D180_CROSSING_SEED,
  D180_DEFAULT_CHECKPOINT_TICK,
  D180_DEFAULT_MAX_TICKS,
  D180_EXPECTED_ROUTER_V4_DIGEST,
  D180_SEED_MAX,
  D180_SEED_MIN,
  D180_SOLDIERS_PER_ARMY,
  D180_SUPPLY_ARENA,
  D180_SUPPLY_SEED,
  D180_TOTAL_DIVISION_SOLDIERS,
  D180_V3_PARITY_EXPECTED_DIGEST,
  runD180MatchWithSamples,
  type D180CrossingSupplySoakReport,
} from '../packages/simulation-core/src/v4/d180_crossing_supply_combat_soak/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D155_ROUTER_V4_DIGEST } from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';

describe('Delivery 180 — 10,000-Soldier Crossing & Supply Combat Soak (249M namespace)', () => {
  it('enforces 249M seed namespace and blocks Astra/Antigravity ranges', () => {
    expect(D180_SEED_MIN).toBe(249_000_000);
    expect(D180_SEED_MAX).toBe(249_999_999);
    expect(() => assertD180Seed(D180_CROSSING_SEED)).not.toThrow();
    expect(() => assertD180Seed(D180_SUPPLY_SEED)).not.toThrow();
    expect(() => assertD180Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD180Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD180Seed(202_000_001)).toThrow(RangeError);
    expect(() => assertD180Seed(245_500_001)).toThrow(RangeError);
    expect(() => assertD180Seed(248_999_999)).toThrow(RangeError);
    expect(() => assertD180Seed(250_000_000)).toThrow(RangeError);
  });

  it('builds the 4-match symmetric Crossing & Supply schedule', () => {
    const schedule = buildD180Schedule();
    expect(schedule).toHaveLength(4);
    for (const req of schedule) {
      expect(() => assertD180Seed(req.seed)).not.toThrow();
    }
    expect(schedule[0]).toMatchObject({
      category: 'crossing_v4_vs_baseline',
      arena: D180_CROSSING_ARENA,
      seed: 249_500_001,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
    });
    expect(schedule[1]).toMatchObject({
      category: 'crossing_v4_vs_baseline',
      arena: D180_CROSSING_ARENA,
      seed: 249_500_001,
      seat0: 'rules_baseline',
      seat1: 'theater_meta_router_v4',
    });
    expect(schedule[2]).toMatchObject({
      category: 'supply_v4_vs_baseline',
      arena: D180_SUPPLY_ARENA,
      seed: 249_500_002,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
    });
    expect(schedule[3]).toMatchObject({
      category: 'supply_v4_vs_baseline',
      arena: D180_SUPPLY_ARENA,
      seed: 249_500_002,
      seat0: 'rules_baseline',
      seat1: 'theater_meta_router_v4',
    });
  });

  it('verifies router_v4 digest and V3 default parity', () => {
    expect(D155_ROUTER_V4_DIGEST).toBe(D180_EXPECTED_ROUTER_V4_DIGEST);
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D180_V3_PARITY_EXPECTED_DIGEST);
  });

  it('passes fast live symmetric Crossing & Supply checks with bit-exact checkpoint resume', () => {
    for (const [category, arena, seed] of [
      ['crossing_v4_vs_baseline', D180_CROSSING_ARENA, D180_CROSSING_SEED],
      ['supply_v4_vs_baseline', D180_SUPPLY_ARENA, D180_SUPPLY_SEED],
    ] as const) {
      const { result } = runD180MatchWithSamples({
        category,
        arena,
        seed,
        seat0: 'theater_meta_router_v4',
        seat1: 'rules_baseline',
        soldiersPerArmy: 250,
        maxTicks: 40,
        checkpointTick: 20,
        decisionIntervalTicks: 20,
        snapshotIntervalTicks: 20,
      });
      expect(result.symmetricExecution).toBe(true);
      expect(result.totalSoldiers).toBe(500);
      expect(result.finalAlive + result.finalDead + result.finalWithdrawn).toBe(500);
      expect(result.conservationViolations).toBe(0);
      expect(result.trueDeadViolations).toBe(0);
      expect(result.fogLeakViolations).toBe(0);
      expect(result.nanInfinityViolations).toBe(0);
      expect(result.checkpoint.checkpointTick).toBe(20);
      expect(result.checkpoint.snapshotApproxBytes).toBeGreaterThan(0);
      expect(result.checkpoint.bitExactMatch).toBe(true);
      expect(result.progression.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('validates the full D180 10k-soldier Crossing & Supply combat soak report when present', () => {
    const candidates = [
      resolve(process.cwd(), 'evidence/d180-crossing-supply-combat-soak-report.json'),
      resolve(process.cwd(), '../evidence/d180-crossing-supply-combat-soak-report.json'),
    ];
    const reportPath = candidates.find((p) => existsSync(p));
    if (!reportPath) {
      return;
    }
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as D180CrossingSupplySoakReport;
    expect(report.delivery).toBe(180);
    expect(report.seedMin).toBe(249_000_000);
    expect(report.seedMax).toBe(249_999_999);
    expect(report.arenas).toEqual([D180_CROSSING_ARENA, D180_SUPPLY_ARENA]);
    expect(report.symmetricExecution).toBe(true);
    expect(report.championRouterDigest).toBe(D180_EXPECTED_ROUTER_V4_DIGEST);
    expect(report.championRouterDigestMatch).toBe(true);
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe(D180_V3_PARITY_EXPECTED_DIGEST);
    expect(report.allGatesPass).toBe(true);
    expect(report.matches).toHaveLength(4);
    expect(report.seatSwapSymmetry).toHaveLength(2);
    expect(report.summary.totalSoldiersPerMatch).toBe(D180_TOTAL_DIVISION_SOLDIERS);
    expect(report.summary.totalTicksSimulated).toBe(D180_DEFAULT_MAX_TICKS * 4);
    expect(report.summary.totalResumedTicksSimulated).toBe(
      (D180_DEFAULT_MAX_TICKS - D180_DEFAULT_CHECKPOINT_TICK) * 4,
    );
    expect(report.summary.totalAllTicksSimulated).toBe(14_400);
    expect(report.summary.checkpointMatchesPassed).toBe(4);
    expect(report.summary.totalConservationViolations).toBe(0);
    expect(report.summary.totalTrueDeadViolations).toBe(0);
    expect(report.summary.totalFogLeakViolations).toBe(0);
    expect(report.summary.totalNanInfinityViolations).toBe(0);

    for (const m of report.matches) {
      expect(m.soldiersPerArmy).toBe(D180_SOLDIERS_PER_ARMY);
      expect(m.totalSoldiers).toBe(D180_TOTAL_DIVISION_SOLDIERS);
      expect(m.ticks).toBe(D180_DEFAULT_MAX_TICKS);
      expect(m.finalAlive + m.finalDead + m.finalWithdrawn).toBe(D180_TOTAL_DIVISION_SOLDIERS);
      expect(m.conservationViolations).toBe(0);
      expect(m.trueDeadViolations).toBe(0);
      expect(m.fogLeakViolations).toBe(0);
      expect(m.nanInfinityViolations).toBe(0);
      expect(m.checkpoint.checkpointTick).toBe(D180_DEFAULT_CHECKPOINT_TICK);
      expect(m.checkpoint.bitExactMatch).toBe(true);
      expect(m.checkpoint.snapshotApproxBytes).toBeGreaterThan(0);
      expect(m.tickTimeMeanMs).toBeGreaterThan(0);
    }
  });
});
