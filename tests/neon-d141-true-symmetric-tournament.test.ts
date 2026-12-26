import { describe, expect, it } from 'vitest';
import {
  assertD141Seed,
  buildD141Scenario,
  buildD141SeedSchedule,
  computeD141V3ParityDigest,
  D141_SEALED_SEEDS,
  D141_SEED_MAX,
  D141_SEED_MIN,
  D141_TOURNAMENT_ARENAS,
  D141_V3_PARITY_DIGEST,
  evaluatePromotionGate,
  runD141LiveMatch,
} from '../packages/simulation-core/src/v4/d141_true_symmetric_tournament/index.js';

describe('BattleLab D141 — True-Zero-Bias 12-Seed Symmetric Tournament', () => {
  it('enforces seed partition 210M-210.99M disjoint from Astra (67M-69.99M)', () => {
    expect(D141_SEALED_SEEDS).toHaveLength(12);
    for (const seed of D141_SEALED_SEEDS) {
      expect(() => assertD141Seed(seed)).not.toThrow();
      expect(seed).toBeGreaterThanOrEqual(D141_SEED_MIN);
      expect(seed).toBeLessThanOrEqual(D141_SEED_MAX);
      expect(seed < 67_000_000 || seed > 69_999_999).toBe(true);
    }
    expect(() => assertD141Seed(67_500_000)).toThrow();
    expect(() => assertD141Seed(206_500_001)).toThrow();
  });

  it('preserves exact V3 parity digest 261fe2f9743dce02', () => {
    expect(computeD141V3ParityDigest()).toBe(D141_V3_PARITY_DIGEST);
  });

  it('builds 36 scheduled matches per seed across 3 arenas including v4_true_symmetric_ridge', () => {
    expect(D141_TOURNAMENT_ARENAS).toEqual([
      'v4_symmetric_crossing',
      'v4_true_symmetric_ridge',
      'v4_supply_lines',
    ]);
    const sched = buildD141SeedSchedule(D141_SEALED_SEEDS[0]);
    expect(sched).toHaveLength(36);
    expect(sched.every((r) => r.symmetricExecution === true)).toBe(true);
    const ridge = buildD141Scenario('v4_true_symmetric_ridge', D141_SEALED_SEEDS[0]);
    expect(ridge.id).toBe('v4_true_symmetric_ridge');
    expect(ridge.terrain.layout).toBe('rotation-v1');
  });

  it('runs a deterministic live match with symmetricExecution=true and zero violations', () => {
    const req = {
      pairId: 'smoke:210500001:rules_vs_router',
      isSwapped: false,
      seed: D141_SEALED_SEEDS[0],
      arena: 'v4_true_symmetric_ridge' as const,
      seat0: 'rules_baseline' as const,
      seat1: 'theater_meta_router_v2' as const,
      maxTicks: 200,
      decisionIntervalTicks: 100,
      symmetricExecution: true,
    };
    const r1 = runD141LiveMatch(req);
    const r2 = runD141LiveMatch(req);
    expect(r1.symmetricExecution).toBe(true);
    expect(r1.conservationViolations).toBe(0);
    expect(r1.trueDeadViolations).toBe(0);
    expect(r1.fogLeakViolations).toBe(0);
    expect(r1.nanViolations).toBe(0);
    expect(r1.finalStateDigest).toBe(r2.finalStateDigest);
  });

  it('evaluates promotion gate verdicts cleanly', () => {
    const hold = evaluatePromotionGate(
      [
        {
          rank: 1,
          commander: 'theater_meta_router_v2',
          btElo: 1510,
          ciLow: 1485,
          ciHigh: 1535,
          wins: 110,
          draws: 6,
          losses: 100,
          games: 216,
          winRate: 0.5093,
          scoreRate: 0.5231,
          meanScoreDelta: 0.005,
          medianLatencyMs: 0.03,
          p95LatencyMs: 0.09,
        },
        {
          rank: 2,
          commander: 'rules_baseline',
          btElo: 1490,
          ciLow: 1465,
          ciHigh: 1515,
          wins: 102,
          draws: 6,
          losses: 108,
          games: 216,
          winRate: 0.4722,
          scoreRate: 0.4861,
          meanScoreDelta: -0.005,
          medianLatencyMs: 0.01,
          p95LatencyMs: 0.03,
        },
      ],
      [
        {
          challenger: 'theater_meta_router_v2',
          wins: 37,
          draws: 2,
          losses: 33,
          games: 72,
          winRate: 0.5139,
          scoreRate: 0.5278,
          binomialP: 0.7202,
          eloDiff: 20,
          ciSeparated: false,
          meanScoreDelta: 0.005,
        },
      ],
      { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 },
    );
    expect(hold.verdict).toBe('HOLD');
  });
});
