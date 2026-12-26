import { describe, expect, it } from 'vitest';
import {
  aggregateD145Tournament,
  assertD145Seed,
  buildD145TournamentPairs,
  computeD145BradleyTerryElo,
  D145_ARENAS,
  D145_COMMANDER_IDS,
  D145_SEED_MAX,
  D145_SEED_MIN,
  D145_TOURNAMENT_SEEDS,
  D145_V3_PARITY_EXPECTED_DIGEST,
  runD145TournamentMatch,
  type D145MatchResult,
} from '../packages/simulation-core/src/v4/d145_12seed_trilogy_championship/index.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { resolveD142LogicalTheater } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';

describe('BattleLab D145 12-Seed True-Symmetric Trilogy Championship', () => {
  it('enforces the D145 seed partition and 12 sealed tournament seeds', () => {
    expect(D145_TOURNAMENT_SEEDS).toHaveLength(12);
    expect(D145_TOURNAMENT_SEEDS[0]).toBe(214_500_001);
    expect(D145_TOURNAMENT_SEEDS[11]).toBe(214_500_012);
    for (const s of D145_TOURNAMENT_SEEDS) {
      expect(() => assertD145Seed(s)).not.toThrow();
    }
    expect(() => assertD145Seed(D145_SEED_MIN - 1)).toThrow(RangeError);
    expect(() => assertD145Seed(D145_SEED_MAX + 1)).toThrow(RangeError);
    // Disjoint from Astra's 67M-69.99M partition
    expect(() => assertD145Seed(67_500_001)).toThrow(RangeError);
  });

  it('generates 12 ordered seat-swapped pairs for 4 commanders (432 total matches)', () => {
    const pairs = buildD145TournamentPairs(D145_COMMANDER_IDS);
    expect(pairs).toHaveLength(12);
    expect(D145_ARENAS).toHaveLength(3);
    expect(pairs.length * D145_ARENAS.length * D145_TOURNAMENT_SEEDS.length).toBe(432);
    for (const [a, b] of pairs) {
      expect(a).not.toBe(b);
    }
  });

  it('preserves exact V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.digest).toBe(D145_V3_PARITY_EXPECTED_DIGEST);
    expect(parity.pass).toBe(true);
  });

  it('runs a live symmetricExecution=true match with zero violations', () => {
    const res = runD145TournamentMatch({
      arena: 'v4_true_symmetric_crossing',
      seed: 214_500_001,
      seat0: 'attention_memory_v2',
      seat1: 'rules_baseline',
      maxTicks: 100,
      decisionIntervalTicks: 100,
    });
    expect(res.seed).toBe(214_500_001);
    expect(res.conservationViolations).toBe(0);
    expect(res.trueDeadViolations).toBe(0);
    expect(res.fogLeakViolations).toBe(0);
    expect(res.nanViolations).toBe(0);
  });

  it('computes dual-anchored BT Elo and evaluates Astra promotion gates accurately', () => {
    const syntheticMatches: D145MatchResult[] = [];
    for (const seed of D145_TOURNAMENT_SEEDS) {
      for (const arena of D145_ARENAS) {
        for (const [seat0, seat1] of buildD145TournamentPairs(D145_COMMANDER_IDS)) {
          const v2Involved = seat0 === 'attention_memory_v2' || seat1 === 'attention_memory_v2';
          const winnerArmyId: 0 | 1 =
            v2Involved && seat0 === 'attention_memory_v2'
              ? 0
              : v2Involved && seat1 === 'attention_memory_v2'
                ? 1
                : seat0 === 'rules_baseline'
                  ? 1
                  : 0;
          syntheticMatches.push({
            arena,
            logicalTheater: resolveD142LogicalTheater(arena),
            seed,
            seat0,
            seat1,
            ticks: 1600,
            winnerArmyId,
            winnerCommander: winnerArmyId === 0 ? seat0 : seat1,
            controlTicks: [winnerArmyId === 0 ? 100 : 50, winnerArmyId === 0 ? 50 : 100],
            casualties: [100, 100],
            scoreMarginSeat0MinusSeat1: winnerArmyId === 0 ? 0.1 : -0.1,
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
          });
        }
      }
    }

    const rulesElo = computeD145BradleyTerryElo(
      D145_COMMANDER_IDS,
      syntheticMatches,
      'rules_baseline',
    );
    const meanElo = computeD145BradleyTerryElo(
      D145_COMMANDER_IDS,
      syntheticMatches,
      'mean',
    );
    expect(rulesElo.rules_baseline).toBe(1500);
    const avgMean =
      Object.values(meanElo).reduce((acc, v) => acc + v, 0) / D145_COMMANDER_IDS.length;
    expect(Math.abs(avgMean - 1500)).toBeLessThan(0.05);

    const report = aggregateD145Tournament({
      matches: syntheticMatches,
      bootstrapReplicates: 100,
    });
    expect(report.delivery).toBe(145);
    expect(report.matchCount).toBe(432);
    expect(report.symmetricExecution).toBe(true);
    expect(report.bootstrapMethod).toBe('seed_cluster_bootstrap');
    expect(report.promotionGate.safetyPass).toBe(true);
    expect(report.promotionGate.verdict).toBe('PROMOTE');
    expect(report.promotionGate.promotedCommander).toBe('attention_memory_v2');
  });
});
