import { describe, expect, it } from 'vitest';
import {
  aggregateD146Championship,
  assertD146Seed,
  buildD146MatchPairs,
  buildD146Schedule,
  computeD146DualAnchoredBradleyTerryElo,
  D146_ASTRA_SEED_MAX,
  D146_ASTRA_SEED_MIN,
  D146_CHAMPIONSHIP_SEEDS,
  D146_COMMANDER_IDS,
  D146_SEED_MAX,
  D146_SEED_MIN,
  D146_V3_PARITY_EXPECTED_DIGEST,
  runD146Match,
} from '../packages/simulation-core/src/v4/d146_gold_standard_championship/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';

describe('Delivery 146 — Gold-Standard 12-Seed Zero-Bias Promotion Championship', () => {
  it('enforces seed partition 215M-215.99M and stays disjoint from Astra 67M-69.99M', () => {
    expect(D146_CHAMPIONSHIP_SEEDS).toHaveLength(12);
    expect(D146_CHAMPIONSHIP_SEEDS[0]).toBe(215_500_001);
    expect(D146_CHAMPIONSHIP_SEEDS[11]).toBe(215_500_012);
    for (const s of D146_CHAMPIONSHIP_SEEDS) {
      expect(() => assertD146Seed(s)).not.toThrow();
      expect(s).toBeGreaterThanOrEqual(D146_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D146_SEED_MAX);
      expect(s < D146_ASTRA_SEED_MIN || s > D146_ASTRA_SEED_MAX).toBe(true);
    }
    expect(() => assertD146Seed(68_000_001)).toThrow(RangeError);
    expect(() => assertD146Seed(214_500_001)).toThrow(RangeError);
  });

  it('builds 432 ordered seat-swapped matches across 4 commanders x 3 arenas x 12 seeds', () => {
    const pairs = buildD146MatchPairs(D146_COMMANDER_IDS);
    expect(pairs).toHaveLength(12);
    const schedule = buildD146Schedule();
    expect(schedule).toHaveLength(432);
    expect(new Set(schedule.map((r) => r.arena)).size).toBe(3);
    expect(new Set(schedule.map((r) => r.seed)).size).toBe(12);
  });

  it('computes dual-anchored BT Elo (rules=1500 and mean=1500) accurately', () => {
    const synthetic = D146_CHAMPIONSHIP_SEEDS.slice(0, 2).flatMap((seed) =>
      buildD146MatchPairs(D146_COMMANDER_IDS).map(([seat0, seat1]) => ({
        arena: 'v4_true_symmetric_crossing' as const,
        logicalTheater: 'v3_mixed_crossing' as const,
        seed,
        seat0,
        seat1,
        ticks: 1600,
        winnerArmyId: (seat0 === 'attention_memory_v3' ? 0 : seat1 === 'attention_memory_v3' ? 1 : -1) as -1 | 0 | 1,
        winnerCommander:
          seat0 === 'attention_memory_v3' || seat1 === 'attention_memory_v3'
            ? ('attention_memory_v3' as const)
            : ('draw' as const),
        controlTicks: [100, 100] as [number, number],
        casualties: [10, 10] as [number, number],
        scoreMarginSeat0MinusSeat1: 0,
        conservationViolations: 0,
        trueDeadViolations: 0,
        fogLeakViolations: 0,
        nanViolations: 0,
        seat0LatencyMeanMs: 0.1,
        seat1LatencyMeanMs: 0.1,
        seat0LatencyP95Ms: 0.2,
        seat1LatencyP95Ms: 0.2,
        seat0RoutedCounts: {},
        seat1RoutedCounts: {},
      })),
    );
    const { rulesAnchored, meanAnchored } = computeD146DualAnchoredBradleyTerryElo(
      D146_COMMANDER_IDS,
      synthetic,
    );
    expect(rulesAnchored.rules_baseline).toBe(1500);
    expect(rulesAnchored.attention_memory_v3).toBeGreaterThan(rulesAnchored.rules_baseline);
    const meanVal =
      (meanAnchored.attention_memory_v2 +
        meanAnchored.attention_memory_v3 +
        meanAnchored.theater_meta_router_v2 +
        meanAnchored.rules_baseline) /
      4;
    expect(Math.abs(meanVal - 1500)).toBeLessThan(0.05);

    const report = aggregateD146Championship({
      matches: synthetic,
      seeds: D146_CHAMPIONSHIP_SEEDS.slice(0, 2),
      arenas: ['v4_true_symmetric_crossing'],
      bootstrapReplicates: 50,
    });
    expect(report.symmetryFixActive).toBe(true);
    expect(report.symmetricExecution).toBe(true);
    expect(report.bootstrapMethod).toBe('seed_cluster_bootstrap');
    expect(report.d145VsD146ArenaBias).toHaveLength(1);
  });

  it('executes live matches with zero violations across all 3 arenas', () => {
    for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
      const res = runD146Match({
        arena,
        seed: 215_500_001,
        seat0: 'attention_memory_v3',
        seat1: 'rules_baseline',
        maxTicks: 200,
        decisionIntervalTicks: 100,
      });
      expect(res.conservationViolations).toBe(0);
      expect(res.trueDeadViolations).toBe(0);
      expect(res.fogLeakViolations).toBe(0);
      expect(res.nanViolations).toBe(0);
    }
  });

  it('preserves exact V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D146_V3_PARITY_EXPECTED_DIGEST);
  });
});
