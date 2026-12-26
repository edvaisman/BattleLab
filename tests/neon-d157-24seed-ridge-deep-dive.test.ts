import { describe, expect, it } from 'vitest';
import {
  aggregateD157DeepDive,
  assertD157Seed,
  buildD157MatchPairs,
  buildD157Schedule,
  D157_ARENA,
  D157_ASTRA_SEED_MAX,
  D157_ASTRA_SEED_MIN,
  D157_COMMANDER_IDS,
  D157_DEEP_DIVE_SEEDS,
  D157_SEED_MAX,
  D157_SEED_MIN,
  D157_V3_PARITY_EXPECTED_DIGEST,
  getD157CommanderProfile,
  runD157Match,
} from '../packages/simulation-core/src/v4/d157_24seed_ridge_deep_dive/index.js';
import { routeTheaterV2 } from '../packages/simulation-core/src/v4/d130_router_v2_tournament/router.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';

describe('BattleLab D157 — 24-Seed Ridge Deep-Dive Verification', () => {
  it('enforces sealed 24-seed partition disjoint from Astra seeds', () => {
    expect(D157_DEEP_DIVE_SEEDS).toHaveLength(24);
    expect(D157_DEEP_DIVE_SEEDS[0]).toBe(226_500_001);
    expect(D157_DEEP_DIVE_SEEDS[23]).toBe(226_500_024);
    for (const s of D157_DEEP_DIVE_SEEDS) {
      expect(() => assertD157Seed(s)).not.toThrow();
      expect(s).toBeGreaterThanOrEqual(D157_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D157_SEED_MAX);
      expect(s < D157_ASTRA_SEED_MIN || s > D157_ASTRA_SEED_MAX).toBe(true);
    }
    expect(() => assertD157Seed(67_000_001)).toThrow(RangeError);
    expect(() => assertD157Seed(225_999_999)).toThrow(RangeError);
    expect(() => assertD157Seed(227_000_000)).toThrow(RangeError);
  });

  it('builds 12 ordered seat-swapped pairs x 24 seeds = 288 matches on v4_true_symmetric_ridge', () => {
    const pairs = buildD157MatchPairs(D157_COMMANDER_IDS);
    expect(pairs).toHaveLength(12);
    const schedule = buildD157Schedule();
    expect(schedule).toHaveLength(288);
    expect(schedule.every((m) => m.arena === D157_ARENA)).toBe(true);
    expect(schedule.every((m) => m.seat0 !== m.seat1)).toBe(true);
  });

  it('routes theater_meta_router_v2 to attention_memory_v3 on Ridge', () => {
    const res = routeTheaterV2('v3_contested_ridge');
    expect(res.selectedCommander).toBe('attention_memory_v3');
    expect(res.usedFallback).toBe(false);
    expect(getD157CommanderProfile('theater_meta_router_v2').isNeuralTrained).toBe(true);
    expect(getD157CommanderProfile('attention_memory_v2').isNeuralTrained).toBe(true);
    expect(getD157CommanderProfile('attention_memory_v3').isNeuralTrained).toBe(true);
    expect(getD157CommanderProfile('rules_baseline').isNeuralTrained).toBe(false);
  });

  it('preserves exact V3 parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D157_V3_PARITY_EXPECTED_DIGEST);
  });

  it('runs a live Ridge smoke match with zero violations and exact D143+D149 aggregation metadata', () => {
    const m1 = runD157Match({
      arena: D157_ARENA,
      seed: 226_500_001,
      seat0: 'attention_memory_v2',
      seat1: 'rules_baseline',
      maxTicks: 100,
      decisionIntervalTicks: 100,
    });
    const m2 = runD157Match({
      arena: D157_ARENA,
      seed: 226_500_001,
      seat0: 'rules_baseline',
      seat1: 'attention_memory_v2',
      maxTicks: 100,
      decisionIntervalTicks: 100,
    });
    for (const m of [m1, m2]) {
      expect(m.conservationViolations).toBe(0);
      expect(m.trueDeadViolations).toBe(0);
      expect(m.fogLeakViolations).toBe(0);
      expect(m.nanViolations).toBe(0);
      expect(m.logicalTheater).toBe('v3_contested_ridge');
    }

    const report = aggregateD157DeepDive({
      matches: [m1, m2],
      seeds: [226_500_001],
      maxTicks: 100,
      decisionIntervalTicks: 100,
      bootstrapReplicates: 50,
    });
    expect(report.delivery).toBe('D157');
    expect(report.symmetricExecution).toBe(true);
    expect(report.symmetryFixesActive).toEqual({
      d143ChainFix: true,
      d149SupplyNeuralFix: true,
    });
    expect(report.matchCount).toBe(2);
    expect(report.standings).toHaveLength(4);
    expect(report.headToHead).toHaveLength(6);
    expect(report.v3Parity.digest).toBe(D157_V3_PARITY_EXPECTED_DIGEST);
    expect(report.overallSeatBias.games).toBe(2);
  });
});
