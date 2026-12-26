import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertD184Seed,
  buildD184Schedule,
  D184_ARENA,
  D184_DEFAULT_CHECKPOINT_TICKS,
  D184_DEFAULT_MAX_TICKS,
  D184_EXPECTED_ROUTER_V4_DIGEST,
  D184_EXPECTED_ROUTER_V4_V3_DIGEST,
  D184_PRIMARY_MATCH_SEED,
  D184_SEED_MAX,
  D184_SEED_MIN,
  D184_SOLDIERS_PER_ARMY,
  D184_TOTAL_DIVISION_SOLDIERS,
  D184_V3_PARITY_EXPECTED_DIGEST,
  runD184MatchWithSamples,
  type D184MarathonSoakReport,
} from '../packages/simulation-core/src/v4/d184_marathon_4800tick_soak/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D155_ROUTER_V4_DIGEST } from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import { D158_ROUTER_V4_V3_DIGEST } from '../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';

describe('Delivery 184 — 10,000-Soldier 4,800-Tick Marathon Endurance Combat Soak (253M namespace)', () => {
  it('enforces 253M seed namespace and blocks Astra/Antigravity/prior ranges', () => {
    expect(D184_SEED_MIN).toBe(253_000_001);
    expect(D184_SEED_MAX).toBe(253_000_010);
    expect(() => assertD184Seed(253_000_001)).not.toThrow();
    expect(() => assertD184Seed(253_000_010)).not.toThrow();
    expect(() => assertD184Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD184Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD184Seed(202_000_001)).toThrow(RangeError);
    expect(() => assertD184Seed(245_500_001)).toThrow(RangeError);
    expect(() => assertD184Seed(253_000_000)).toThrow(RangeError);
    expect(() => assertD184Seed(253_000_011)).toThrow(RangeError);
  });

  it('builds the paired seat-swap Ridge schedule for router_v4 vs router_v4_v3', () => {
    const schedule = buildD184Schedule();
    expect(schedule).toHaveLength(2);
    for (const req of schedule) {
      expect(req.arena).toBe(D184_ARENA);
      expect(req.seed).toBe(D184_PRIMARY_MATCH_SEED);
      expect(() => assertD184Seed(req.seed)).not.toThrow();
    }
    expect(schedule[0]).toMatchObject({
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
    });
    expect(schedule[1]).toMatchObject({
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
    });
  });

  it('verifies router digests and V3 default parity 261fe2f9743dce02', () => {
    expect(D155_ROUTER_V4_DIGEST).toBe(D184_EXPECTED_ROUTER_V4_DIGEST);
    expect(D158_ROUTER_V4_V3_DIGEST).toBe(D184_EXPECTED_ROUTER_V4_V3_DIGEST);
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D184_V3_PARITY_EXPECTED_DIGEST);
  });

  it('passes a fast live multi-stage chained checkpoint smoke test (10->20->30->40)', () => {
    const { result, chainedResumeTicks } = runD184MatchWithSamples({
      arena: D184_ARENA,
      seed: D184_PRIMARY_MATCH_SEED,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
      soldiersPerArmy: 250,
      maxTicks: 40,
      checkpointTicks: [10, 20, 30],
      decisionIntervalTicks: 10,
      snapshotIntervalTicks: 10,
    });
    expect(result.symmetricExecution).toBe(true);
    expect(result.totalSoldiers).toBe(500);
    expect(result.finalAlive + result.finalDead + result.finalWithdrawn).toBe(500);
    expect(result.conservationViolations).toBe(0);
    expect(result.trueDeadViolations).toBe(0);
    expect(result.fogLeakViolations).toBe(0);
    expect(result.nanInfinityViolations).toBe(0);
    expect(result.checkpointChain.legs).toHaveLength(3);
    expect(result.checkpointChain.allLegsBitExact).toBe(true);
    expect(result.checkpointChain.finalChainedDigestMatch).toBe(true);
    expect(chainedResumeTicks).toBe(30);
    expect(result.quarterLatency).toHaveLength(4);
    expect(result.memory.boundedGrowthPass).toBe(true);
  });

  it('validates the full D184 4,800-tick marathon soak report when present', () => {
    const candidates = [
      resolve(process.cwd(), 'evidence/d184-marathon-4800tick-soak-report.json'),
      resolve(process.cwd(), '../evidence/d184-marathon-4800tick-soak-report.json'),
    ];
    const reportPath = candidates.find((p) => existsSync(p));
    if (!reportPath) {
      return;
    }
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as D184MarathonSoakReport;
    expect(report.delivery).toBe(184);
    expect(report.seedMin).toBe(D184_SEED_MIN);
    expect(report.seedMax).toBe(D184_SEED_MAX);
    expect(report.arena).toBe(D184_ARENA);
    expect(report.symmetricExecution).toBe(true);
    expect(report.championRouterDigest).toBe(D184_EXPECTED_ROUTER_V4_DIGEST);
    expect(report.challengerRouterDigest).toBe(D184_EXPECTED_ROUTER_V4_V3_DIGEST);
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe(D184_V3_PARITY_EXPECTED_DIGEST);
    expect(report.allGatesPass).toBe(true);
    expect(report.matches).toHaveLength(2);
    expect(report.summary.totalSoldiersPerMatch).toBe(D184_TOTAL_DIVISION_SOLDIERS);
    expect(report.summary.totalTicksSimulated).toBe(D184_DEFAULT_MAX_TICKS * 2);
    expect(report.summary.checkpointMatchesPassed).toBe(2);
    expect(report.summary.totalConservationViolations).toBe(0);
    expect(report.summary.totalTrueDeadViolations).toBe(0);
    expect(report.summary.totalFogLeakViolations).toBe(0);
    expect(report.summary.totalNanInfinityViolations).toBe(0);
    expect(report.marathonDigest).toMatch(/^[0-9a-f]{16}$/);

    for (const m of report.matches) {
      expect(m.soldiersPerArmy).toBe(D184_SOLDIERS_PER_ARMY);
      expect(m.totalSoldiers).toBe(D184_TOTAL_DIVISION_SOLDIERS);
      expect(m.ticks).toBe(D184_DEFAULT_MAX_TICKS);
      expect(m.totalCasualties).toBeGreaterThan(0);
      expect(m.finalAlive + m.finalDead + m.finalWithdrawn).toBe(D184_TOTAL_DIVISION_SOLDIERS);
      expect(m.conservationViolations).toBe(0);
      expect(m.trueDeadViolations).toBe(0);
      expect(m.fogLeakViolations).toBe(0);
      expect(m.nanInfinityViolations).toBe(0);
      expect(m.checkpointChain.checkpointTicks).toEqual([...D184_DEFAULT_CHECKPOINT_TICKS]);
      expect(m.checkpointChain.allLegsBitExact).toBe(true);
      expect(m.checkpointChain.finalChainedDigestMatch).toBe(true);
      expect(m.quarterLatency).toHaveLength(4);
      expect(m.memory.boundedGrowthPass).toBe(true);
    }
  });
});
