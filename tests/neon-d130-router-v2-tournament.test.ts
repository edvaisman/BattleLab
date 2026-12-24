import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  aggregateD130Tournament,
  assertD130SealedSeed,
  D130_COMMANDERS,
  D130_FALLBACK_COMMANDER,
  D130_ROUTER_V2_DIGEST,
  D130_ROUTER_V2_POLICY,
  D130_SEALED_EVAL_SEEDS,
  D130_SEALED_SEED_MAX,
  D130_SEALED_SEED_MIN,
  D130_THEATERS,
  exactTwoSidedBinomialP,
  routeTheaterV2,
  runD130LiveMatch,
} from '../packages/simulation-core/src/v4/d130_router_v2_tournament/index.js';

describe('D130 2-Model Theater Router v2 Promotion-Gate Tournament (198M-198.99M)', () => {
  it('enforces disjoint sealed seed bounds and rejects Astra seeds', () => {
    expect(D130_SEALED_EVAL_SEEDS).toEqual([
      198_500_001,
      198_500_002,
      198_500_003,
      198_500_004,
      198_500_005,
      198_500_006,
    ]);
    for (const s of D130_SEALED_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D130_SEALED_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D130_SEALED_SEED_MAX);
      expect(() => assertD130SealedSeed(s)).not.toThrow();
    }
    expect(() => assertD130SealedSeed(67_500_000)).toThrow(/Astra/);
    expect(() => assertD130SealedSeed(191_500_001)).toThrow(/outside/);
    expect(() => assertD130SealedSeed(198_000_001)).toThrow(/outside/);
  });

  it('routes Ridge->v3, Crossing->v2, Supply->v2 (dropping v1) with rules_baseline fallback', () => {
    expect(D130_ROUTER_V2_DIGEST).toMatch(/^[0-9a-f]{16}$/);
    expect(D130_ROUTER_V2_POLICY.routerId).toBe('theater_meta_router_v2');
    expect(D130_ROUTER_V2_POLICY.version).toBe('2.0.0');
    expect(D130_FALLBACK_COMMANDER).toBe('rules_baseline');

    expect(Object.values(D130_ROUTER_V2_POLICY.routingTable)).not.toContain(
      'attention_memory_trained',
    );
    expect(Object.values(D130_ROUTER_V2_POLICY.d84RoutingTable)).not.toContain(
      'attention_memory_trained',
    );

    const ridge = routeTheaterV2('v3_contested_ridge');
    expect(ridge.selectedCommander).toBe('attention_memory_v3');
    expect(ridge.usedFallback).toBe(false);

    const crossing = routeTheaterV2('v3_mixed_crossing');
    expect(crossing.selectedCommander).toBe('attention_memory_v2');
    expect(crossing.usedFallback).toBe(false);

    const supply = routeTheaterV2('v4_supply_lines');
    expect(supply.selectedCommander).toBe('attention_memory_v2');
    expect(supply.usedFallback).toBe(false);

    expect(routeTheaterV2('contested_ridge').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV2('river_crossing').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV2('supply_lines').selectedCommander).toBe('attention_memory_v2');

    const unknown = routeTheaterV2('unknown_theater_xyz');
    expect(unknown.selectedCommander).toBe('rules_baseline');
    expect(unknown.usedFallback).toBe(true);
  });

  it('preserves exact V3 contestedRidge(133000010) tick 200 digest parity', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let i = 0; i < 200; i += 1) {
      sim.step(undefined, false);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });

  it('matches exact two-sided binomial p-value reference values', () => {
    expect(exactTwoSidedBinomialP(0, 0)).toBe(1);
    expect(exactTwoSidedBinomialP(5, 5)).toBe(1);
    expect(exactTwoSidedBinomialP(10, 0)).toBeCloseTo(2 / 1024, 5);
    expect(exactTwoSidedBinomialP(35, 37)).toBeCloseTo(0.906294, 4);
  });

  it('matches the delegated specialist exactly across all 3 theaters with zero violations', () => {
    const seed = D130_SEALED_EVAL_SEEDS[0];
    const mappings = [
      ['v3_contested_ridge', 'attention_memory_v3'],
      ['v3_mixed_crossing', 'attention_memory_v2'],
      ['v4_supply_lines', 'attention_memory_v2'],
    ] as const;

    for (const [theater, expectedDelegate] of mappings) {
      const mRouter = runD130LiveMatch({
        pairId: `eq-${theater}`,
        isSwapped: false,
        seed,
        theater,
        seat0: 'theater_meta_router_v2',
        seat1: 'rules_baseline',
        maxTicks: 300,
        decisionIntervalTicks: 100,
      });
      const mDirect = runD130LiveMatch({
        pairId: `eq-${theater}`,
        isSwapped: false,
        seed,
        theater,
        seat0: expectedDelegate,
        seat1: 'rules_baseline',
        maxTicks: 300,
        decisionIntervalTicks: 100,
      });
      expect(mRouter.finalStateDigest).toBe(mDirect.finalStateDigest);
      expect(mRouter.seat0ActionCounts).toEqual(mDirect.seat0ActionCounts);
      expect(mRouter.conservationViolations).toBe(0);
      expect(mRouter.trueDeadViolations).toBe(0);
      expect(mRouter.fogLeakViolations).toBe(0);
      expect(mRouter.nanViolations).toBe(0);
      expect(mRouter.seat0RoutedCounts[expectedDelegate]).toBe(mRouter.seat0Decisions);
    }
  });

  it('aggregates a deterministic 5-commander mini-tournament with binomial p-values and promotion gate', () => {
    const seed = D130_SEALED_EVAL_SEEDS[0];
    const matches = [];
    for (let i = 0; i < D130_COMMANDERS.length; i += 1) {
      for (let j = i + 1; j < D130_COMMANDERS.length; j += 1) {
        const c0 = D130_COMMANDERS[i];
        const c1 = D130_COMMANDERS[j];
        const pairId = `mini-${seed}-${c0}-vs-${c1}`;
        matches.push(
          runD130LiveMatch({
            pairId,
            isSwapped: false,
            seed,
            theater: 'v3_contested_ridge',
            seat0: c0,
            seat1: c1,
            maxTicks: 200,
            decisionIntervalTicks: 100,
          }),
        );
        matches.push(
          runD130LiveMatch({
            pairId,
            isSwapped: true,
            seed,
            theater: 'v3_contested_ridge',
            seat0: c1,
            seat1: c0,
            maxTicks: 200,
            decisionIntervalTicks: 100,
          }),
        );
      }
    }

    const report = aggregateD130Tournament({
      matches,
      seeds: [seed],
      commanders: D130_COMMANDERS,
      theaters: [D130_THEATERS[0]],
      maxTicks: 200,
      decisionIntervalTicks: 100,
      bootstrapResamples: 50,
      v3ParityDigest: '261fe2f9743dce02',
      replayParityDigest: matches[0].finalStateDigest,
    });

    expect(report.totalMatches).toBe(20);
    expect(report.ladder).toHaveLength(5);
    expect(report.routerV2H2H).toHaveLength(4);
    expect(report.vsRulesH2H).toHaveLength(4);
    expect(report.conservationViolations).toBe(0);
    expect(report.trueDeadViolations).toBe(0);
    expect(report.fogLeakViolations).toBe(0);
    expect(report.nanViolations).toBe(0);
    expect(['PROMOTE', 'HOLD', 'REJECT']).toContain(report.promotionGate.verdict);
    expect(report.promotionGate.summary.length).toBeGreaterThan(20);
  }, 90_000);
});
