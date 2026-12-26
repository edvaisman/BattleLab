import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertD176Seed,
  buildD176Schedule,
  D176_ARENA,
  D176_DEFAULT_CHECKPOINT_TICK,
  D176_DEFAULT_MAX_TICKS,
  D176_EXPECTED_ROUTER_V4_DIGEST,
  D176_EXPECTED_ROUTER_V4_V3_DIGEST,
  D176_SEED_MAX,
  D176_SEED_MIN,
  D176_SOLDIERS_PER_ARMY,
  D176_TOTAL_DIVISION_SOLDIERS,
  D176_V3_PARITY_EXPECTED_DIGEST,
  D176_V4_VS_BASELINE_SEED,
  D176_V4V3_VS_V4_SEED,
  runD176MatchWithSamples,
  type D176DivisionCombatSoakReport,
} from '../packages/simulation-core/src/v4/d176_division_combat_soak/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D155_ROUTER_V4_DIGEST } from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import { D158_ROUTER_V4_V3_DIGEST } from '../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';

describe('Delivery 176 — 10,000-Soldier Full-Engagement Combat Soak (245M namespace)', () => {
  it('enforces 245M seed namespace and blocks Astra/Antigravity ranges', () => {
    expect(D176_SEED_MIN).toBe(245_000_000);
    expect(D176_SEED_MAX).toBe(245_999_999);
    expect(() => assertD176Seed(D176_V4_VS_BASELINE_SEED)).not.toThrow();
    expect(() => assertD176Seed(D176_V4V3_VS_V4_SEED)).not.toThrow();
    expect(() => assertD176Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD176Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD176Seed(202_000_001)).toThrow(RangeError);
    expect(() => assertD176Seed(243_500_001)).toThrow(RangeError);
    expect(() => assertD176Seed(244_999_999)).toThrow(RangeError);
    expect(() => assertD176Seed(246_000_000)).toThrow(RangeError);
  });

  it('builds the 4-match symmetric Contested Ridge schedule', () => {
    const schedule = buildD176Schedule();
    expect(schedule).toHaveLength(4);
    for (const req of schedule) {
      expect(req.arena).toBe(D176_ARENA);
      expect(() => assertD176Seed(req.seed)).not.toThrow();
    }
    expect(schedule[0]).toMatchObject({
      category: 'v4_vs_baseline',
      seed: 245_500_001,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
    });
    expect(schedule[1]).toMatchObject({
      category: 'v4_vs_baseline',
      seed: 245_500_001,
      seat0: 'rules_baseline',
      seat1: 'theater_meta_router_v4',
    });
    expect(schedule[2]).toMatchObject({
      category: 'v4v3_vs_v4',
      seed: 245_500_002,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
    });
    expect(schedule[3]).toMatchObject({
      category: 'v4v3_vs_v4',
      seed: 245_500_002,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
    });
  });

  it('verifies router digests and V3 default parity', () => {
    expect(D155_ROUTER_V4_DIGEST).toBe(D176_EXPECTED_ROUTER_V4_DIGEST);
    expect(D158_ROUTER_V4_V3_DIGEST).toBe(D176_EXPECTED_ROUTER_V4_V3_DIGEST);
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D176_V3_PARITY_EXPECTED_DIGEST);
  });

  it('passes a fast live symmetric Ridge check with bit-exact checkpoint resume', () => {
    const { result } = runD176MatchWithSamples({
      category: 'v4v3_vs_v4',
      arena: D176_ARENA,
      seed: D176_V4V3_VS_V4_SEED,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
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
  });

  it('validates the full D176 10k-soldier combat soak report when present', () => {
    const candidates = [
      resolve(process.cwd(), 'evidence/d176-division-combat-soak-report.json'),
      resolve(process.cwd(), '../evidence/d176-division-combat-soak-report.json'),
    ];
    const reportPath = candidates.find((p) => existsSync(p));
    if (!reportPath) {
      return;
    }
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as D176DivisionCombatSoakReport;
    expect(report.delivery).toBe(176);
    expect(report.seedMin).toBe(245_000_000);
    expect(report.seedMax).toBe(245_999_999);
    expect(report.arena).toBe(D176_ARENA);
    expect(report.symmetricExecution).toBe(true);
    expect(report.championRouterDigest).toBe(D176_EXPECTED_ROUTER_V4_DIGEST);
    expect(report.challengerRouterDigest).toBe(D176_EXPECTED_ROUTER_V4_V3_DIGEST);
    expect(report.championRouterDigestMatch).toBe(true);
    expect(report.challengerRouterDigestMatch).toBe(true);
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe(D176_V3_PARITY_EXPECTED_DIGEST);
    expect(report.allGatesPass).toBe(true);
    expect(report.matches).toHaveLength(4);
    expect(report.summary.totalSoldiersPerMatch).toBe(D176_TOTAL_DIVISION_SOLDIERS);
    expect(report.summary.totalTicksSimulated).toBe(D176_DEFAULT_MAX_TICKS * 4);
    expect(report.summary.matchesWithCasualties).toBe(4);
    expect(report.summary.checkpointMatchesPassed).toBe(4);
    expect(report.summary.totalConservationViolations).toBe(0);
    expect(report.summary.totalTrueDeadViolations).toBe(0);
    expect(report.summary.totalFogLeakViolations).toBe(0);
    expect(report.summary.totalNanInfinityViolations).toBe(0);

    for (const m of report.matches) {
      expect(m.soldiersPerArmy).toBe(D176_SOLDIERS_PER_ARMY);
      expect(m.totalSoldiers).toBe(D176_TOTAL_DIVISION_SOLDIERS);
      expect(m.ticks).toBe(D176_DEFAULT_MAX_TICKS);
      expect(m.totalCasualties).toBeGreaterThan(0);
      expect(m.finalAlive + m.finalDead + m.finalWithdrawn).toBe(D176_TOTAL_DIVISION_SOLDIERS);
      expect(m.conservationViolations).toBe(0);
      expect(m.trueDeadViolations).toBe(0);
      expect(m.fogLeakViolations).toBe(0);
      expect(m.nanInfinityViolations).toBe(0);
      expect(m.checkpoint.checkpointTick).toBe(D176_DEFAULT_CHECKPOINT_TICK);
      expect(m.checkpoint.bitExactMatch).toBe(true);
      expect(m.checkpoint.snapshotApproxBytes).toBeGreaterThan(0);
      expect(m.tickTimeMeanMs).toBeGreaterThan(0);
    }
  });
});
