import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertD188Seed,
  buildD188Schedule,
  D188_ARENAS,
  D188_CROSSING_ARENA,
  D188_CROSSING_SEED,
  D188_DEFAULT_CHECKPOINT_TICKS,
  D188_DEFAULT_MAX_TICKS,
  D188_EXPECTED_ROUTER_V4_DIGEST,
  D188_EXPECTED_ROUTER_V4_V3_DIGEST,
  D188_SEED_MAX,
  D188_SEED_MIN,
  D188_SOLDIERS_PER_ARMY,
  D188_SUPPLY_ARENA,
  D188_SUPPLY_SEED,
  D188_TOTAL_DIVISION_SOLDIERS,
  D188_V3_PARITY_EXPECTED_DIGEST,
  runD188MatchWithSamples,
  type D188CrossingSupplyMarathonReport,
} from '../packages/simulation-core/src/v4/d188_crossing_supply_marathon_soak/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D155_ROUTER_V4_DIGEST } from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import { D158_ROUTER_V4_V3_DIGEST } from '../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';

describe('Delivery 188 — 10,000-Soldier 4,800-Tick Crossing & Supply Marathon Soak (257M namespace)', () => {
  it('enforces 257M seed namespace and blocks Astra/Antigravity/prior ranges', () => {
    expect(D188_SEED_MIN).toBe(257_000_001);
    expect(D188_SEED_MAX).toBe(257_000_010);
    expect(() => assertD188Seed(257_000_001)).not.toThrow();
    expect(() => assertD188Seed(257_000_002)).not.toThrow();
    expect(() => assertD188Seed(257_000_010)).not.toThrow();
    expect(() => assertD188Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD188Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD188Seed(202_000_001)).toThrow(RangeError);
    expect(() => assertD188Seed(249_500_001)).toThrow(RangeError);
    expect(() => assertD188Seed(253_000_001)).toThrow(RangeError);
    expect(() => assertD188Seed(257_000_000)).toThrow(RangeError);
    expect(() => assertD188Seed(257_000_011)).toThrow(RangeError);
  });

  it('builds the paired 4-match seat-swap schedule across Crossing and Supply', () => {
    const schedule = buildD188Schedule();
    expect(schedule).toHaveLength(4);
    for (const req of schedule) {
      expect(D188_ARENAS).toContain(req.arena);
      expect(() => assertD188Seed(req.seed)).not.toThrow();
    }
    expect(schedule[0]).toMatchObject({
      arena: D188_CROSSING_ARENA,
      seed: D188_CROSSING_SEED,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
    });
    expect(schedule[1]).toMatchObject({
      arena: D188_CROSSING_ARENA,
      seed: D188_CROSSING_SEED,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
    });
    expect(schedule[2]).toMatchObject({
      arena: D188_SUPPLY_ARENA,
      seed: D188_SUPPLY_SEED,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
    });
    expect(schedule[3]).toMatchObject({
      arena: D188_SUPPLY_ARENA,
      seed: D188_SUPPLY_SEED,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
    });
  });

  it('verifies router digests and V3 default parity 261fe2f9743dce02', () => {
    expect(D155_ROUTER_V4_DIGEST).toBe(D188_EXPECTED_ROUTER_V4_DIGEST);
    expect(D158_ROUTER_V4_V3_DIGEST).toBe(D188_EXPECTED_ROUTER_V4_V3_DIGEST);
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D188_V3_PARITY_EXPECTED_DIGEST);
  });

  it('passes a fast live multi-stage chained checkpoint smoke test on Crossing (10->20->30->40)', () => {
    const { result, chainedResumeTicks } = runD188MatchWithSamples({
      arena: D188_CROSSING_ARENA,
      seed: D188_CROSSING_SEED,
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

  it('passes a fast live multi-stage chained checkpoint smoke test on Supply (10->20->30->40)', () => {
    const { result, chainedResumeTicks } = runD188MatchWithSamples({
      arena: D188_SUPPLY_ARENA,
      seed: D188_SUPPLY_SEED,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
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

  it('validates the full D188 4,800-tick Crossing & Supply marathon soak report when present', () => {
    const candidates = [
      resolve(process.cwd(), 'evidence/d188-crossing-supply-marathon-soak-report.json'),
      resolve(process.cwd(), '../evidence/d188-crossing-supply-marathon-soak-report.json'),
    ];
    const reportPath = candidates.find((p) => existsSync(p));
    if (!reportPath) {
      return;
    }
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as D188CrossingSupplyMarathonReport;
    expect(report.delivery).toBe(188);
    expect(report.seedMin).toBe(D188_SEED_MIN);
    expect(report.seedMax).toBe(D188_SEED_MAX);
    expect(report.arenas).toEqual([...D188_ARENAS]);
    expect(report.symmetricExecution).toBe(true);
    expect(report.championRouterDigest).toBe(D188_EXPECTED_ROUTER_V4_DIGEST);
    expect(report.challengerRouterDigest).toBe(D188_EXPECTED_ROUTER_V4_V3_DIGEST);
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe(D188_V3_PARITY_EXPECTED_DIGEST);
    expect(report.allGatesPass).toBe(true);
    expect(report.matches).toHaveLength(4);
    expect(report.seatSwapSymmetry).toHaveLength(2);
    expect(report.seatSwapSymmetry.every((s) => s.digestsMatch)).toBe(true);
    expect(report.summary.totalSoldiersPerMatch).toBe(D188_TOTAL_DIVISION_SOLDIERS);
    expect(report.summary.totalTicksSimulated).toBeGreaterThan(0);
    expect(report.summary.totalTicksSimulated).toBeLessThanOrEqual(D188_DEFAULT_MAX_TICKS * 4);
    expect(report.summary.totalChainedResumeTicks).toBeGreaterThan(0);
    expect(report.summary.checkpointMatchesPassed).toBe(4);
    expect(report.summary.totalCheckpointLegsPassed).toBe(report.summary.totalCheckpointLegs);
    expect(report.summary.totalCheckpointLegs).toBeGreaterThanOrEqual(8);
    expect(report.summary.seatSwapSymmetryChecked).toBe(2);
    expect(report.summary.seatSwapSymmetryMatched).toBe(2);
    expect(report.summary.totalConservationViolations).toBe(0);
    expect(report.summary.totalTrueDeadViolations).toBe(0);
    expect(report.summary.totalFogLeakViolations).toBe(0);
    expect(report.summary.totalNanInfinityViolations).toBe(0);
    expect(report.marathonDigest).toMatch(/^[0-9a-f]{16}$/);

    for (const m of report.matches) {
      expect(m.soldiersPerArmy).toBe(D188_SOLDIERS_PER_ARMY);
      expect(m.totalSoldiers).toBe(D188_TOTAL_DIVISION_SOLDIERS);
      expect(m.ticks).toBeGreaterThan(0);
      expect(m.ticks).toBeLessThanOrEqual(D188_DEFAULT_MAX_TICKS);
      if (m.ticks < D188_DEFAULT_MAX_TICKS) {
        expect(m.winnerArmyId).toBeGreaterThanOrEqual(0);
      }
      expect(m.totalCasualties).toBeGreaterThan(0);
      expect(m.finalAlive + m.finalDead + m.finalWithdrawn).toBe(D188_TOTAL_DIVISION_SOLDIERS);
      expect(m.conservationViolations).toBe(0);
      expect(m.trueDeadViolations).toBe(0);
      expect(m.fogLeakViolations).toBe(0);
      expect(m.nanInfinityViolations).toBe(0);
      expect(m.checkpointChain.checkpointTicks).toEqual([...D188_DEFAULT_CHECKPOINT_TICKS]);
      const expectedLegs = D188_DEFAULT_CHECKPOINT_TICKS.filter((t) => t < m.ticks).length;
      expect(m.checkpointChain.legs).toHaveLength(expectedLegs);
      expect(m.checkpointChain.allLegsBitExact).toBe(true);
      expect(m.checkpointChain.finalChainedDigestMatch).toBe(true);
      expect(m.quarterLatency).toHaveLength(4);
      expect(m.memory.boundedGrowthPass).toBe(true);
    }
  });
});
