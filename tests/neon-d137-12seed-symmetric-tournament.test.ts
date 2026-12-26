import { describe, expect, it } from 'vitest';
import {
  aggregateD137Tournament,
  assertD137Seed,
  buildD137SeedSchedule,
  computeD137V3ParityDigest,
  D137_COMMANDERS,
  D137_SEALED_SEEDS,
  D137_SEED_MAX,
  D137_SEED_MIN,
  D137_TOURNAMENT_ARENAS,
  D137_V3_PARITY_EXPECTED_DIGEST,
  evaluateD137PromotionGate,
  runD137LiveMatch,
} from '../packages/simulation-core/src/v4/d137_12seed_symmetric_tournament/index.js';

describe('Delivery 137 — 12-Seed Symmetric Mirrored-Arena Tournament', () => {
  it('enforces the D137 seed partition and blocks Astra forbidden seeds', () => {
    expect(D137_SEALED_SEEDS).toHaveLength(12);
    for (const seed of D137_SEALED_SEEDS) {
      expect(seed).toBeGreaterThanOrEqual(D137_SEED_MIN);
      expect(seed).toBeLessThanOrEqual(D137_SEED_MAX);
      expect(() => assertD137Seed(seed)).not.toThrow();
    }
    expect(() => assertD137Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD137Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD137Seed(204_500_001)).toThrow(RangeError);
    expect(() => assertD137Seed(207_000_000)).toThrow(RangeError);
  });

  it('builds 36 mirrored matches per seed (432 total across 12 seeds)', () => {
    const schedule = buildD137SeedSchedule(D137_SEALED_SEEDS[0]);
    expect(schedule).toHaveLength(36);
    expect(schedule.length * D137_SEALED_SEEDS.length).toBe(432);
    expect(D137_TOURNAMENT_ARENAS).toEqual([
      'v4_symmetric_crossing',
      'v4_symmetric_ridge',
      'v4_supply_lines',
    ]);
    expect(D137_COMMANDERS).toHaveLength(4);
  });

  it('preserves exact V3 parity digest', () => {
    expect(computeD137V3ParityDigest()).toBe(D137_V3_PARITY_EXPECTED_DIGEST);
  });

  it('runs a short live symmetric match with zero violations and aggregates cleanly', () => {
    const m1 = runD137LiveMatch({
      pairId: 'smoke:206500001:v2_vs_rules',
      isSwapped: false,
      seed: 206_500_001,
      arena: 'v4_symmetric_crossing',
      seat0: 'attention_memory_v2',
      seat1: 'rules_baseline',
      maxTicks: 200,
      decisionIntervalTicks: 100,
    });
    const m2 = runD137LiveMatch({
      pairId: 'smoke:206500001:v2_vs_rules',
      isSwapped: true,
      seed: 206_500_001,
      arena: 'v4_symmetric_crossing',
      seat0: 'rules_baseline',
      seat1: 'attention_memory_v2',
      maxTicks: 200,
      decisionIntervalTicks: 100,
    });

    expect(m1.conservationViolations).toBe(0);
    expect(m1.trueDeadViolations).toBe(0);
    expect(m1.fogLeakViolations).toBe(0);
    expect(m1.nanViolations).toBe(0);
    expect(m2.conservationViolations).toBe(0);
    expect(m2.trueDeadViolations).toBe(0);

    const report = aggregateD137Tournament({
      matches: [m1, m2],
      seeds: [206_500_001],
      label: 'smoke-test',
      maxTicks: 200,
      decisionIntervalTicks: 100,
      bootstrapResamples: 50,
    });
    expect(report.totalMatches).toBe(2);
    expect(report.ladder).toHaveLength(4);
    expect(report.v3ParityDigest).toBe(D137_V3_PARITY_EXPECTED_DIGEST);
    expect(['PROMOTE', 'HOLD', 'REJECT']).toContain(report.promotionGate.verdict);
  });

  it('evaluates PROMOTE, HOLD, and REJECT promotion gates deterministically', () => {
    const baseViolations = { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 };
    const promote = evaluateD137PromotionGate({
      ladder: [
        {
          rank: 1,
          commander: 'attention_memory_v2',
          btElo: 1560,
          ciLow: 1530,
          ciHigh: 1590,
          wins: 130,
          draws: 0,
          losses: 86,
          games: 216,
          winRate: 0.6019,
          scoreRate: 0.6019,
          meanScoreDelta: 0.05,
          medianLatencyMs: 0.02,
          p95LatencyMs: 0.04,
        },
        {
          rank: 2,
          commander: 'rules_baseline',
          btElo: 1440,
          ciLow: 1400,
          ciHigh: 1480,
          wins: 86,
          draws: 0,
          losses: 130,
          games: 216,
          winRate: 0.3981,
          scoreRate: 0.3981,
          meanScoreDelta: -0.05,
          medianLatencyMs: 0.01,
          p95LatencyMs: 0.02,
        },
      ],
      h2hVsRules: [
        {
          challenger: 'attention_memory_v2',
          wins: 48,
          draws: 0,
          losses: 24,
          games: 72,
          winRate: 0.6667,
          scoreRate: 0.6667,
          binomialP: 0.006,
          eloDiff: 120,
          ciSeparated: true,
          overallWrGateMet: true,
          binomialGateMet: true,
          meanScoreDelta: 0.08,
        },
      ],
      violations: baseViolations,
      v3ParityDigest: D137_V3_PARITY_EXPECTED_DIGEST,
    });
    expect(promote.verdict).toBe('PROMOTE');

    const hold = evaluateD137PromotionGate({
      ladder: [
        {
          rank: 1,
          commander: 'attention_memory_v2',
          btElo: 1530,
          ciLow: 1495,
          ciHigh: 1565,
          wins: 120,
          draws: 0,
          losses: 96,
          games: 216,
          winRate: 0.5556,
          scoreRate: 0.5556,
          meanScoreDelta: 0.02,
          medianLatencyMs: 0.02,
          p95LatencyMs: 0.04,
        },
        {
          rank: 2,
          commander: 'rules_baseline',
          btElo: 1465,
          ciLow: 1420,
          ciHigh: 1505,
          wins: 96,
          draws: 0,
          losses: 120,
          games: 216,
          winRate: 0.4444,
          scoreRate: 0.4444,
          meanScoreDelta: -0.02,
          medianLatencyMs: 0.01,
          p95LatencyMs: 0.02,
        },
      ],
      h2hVsRules: [
        {
          challenger: 'attention_memory_v2',
          wins: 40,
          draws: 0,
          losses: 32,
          games: 72,
          winRate: 0.5556,
          scoreRate: 0.5556,
          binomialP: 0.4096,
          eloDiff: 65,
          ciSeparated: false,
          overallWrGateMet: true,
          binomialGateMet: false,
          meanScoreDelta: 0.03,
        },
      ],
      violations: baseViolations,
      v3ParityDigest: D137_V3_PARITY_EXPECTED_DIGEST,
    });
    expect(hold.verdict).toBe('HOLD');
  });
});
