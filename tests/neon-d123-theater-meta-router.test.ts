import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  aggregateD123Tournament,
  assertD123SealedSeed,
  D123_COMMANDERS,
  D123_FALLBACK_COMMANDER,
  D123_ROUTER_DIGEST,
  D123_ROUTER_POLICY,
  D123_SEALED_EVAL_SEEDS,
  D123_SEALED_SEED_MAX,
  D123_SEALED_SEED_MIN,
  D123_THEATERS,
  routeTheater,
  runD123LiveMatch,
} from '../packages/simulation-core/src/v4/d123_theater_meta_router/index.js';

describe('D123 Theater-Specialized Meta-Router (191M-191.99M)', () => {
  it('enforces disjoint sealed seed bounds and rejects Astra seeds', () => {
    expect(D123_SEALED_EVAL_SEEDS).toHaveLength(6);
    for (const s of D123_SEALED_EVAL_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D123_SEALED_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D123_SEALED_SEED_MAX);
      expect(() => assertD123SealedSeed(s)).not.toThrow();
    }
    expect(() => assertD123SealedSeed(67_500_000)).toThrow(/Astra/);
    expect(() => assertD123SealedSeed(184_500_001)).toThrow(/outside/);
    expect(() => assertD123SealedSeed(191_000_001)).toThrow(/outside/);
  });

  it('routes all 3 theaters deterministically with rules_baseline fallback on unknown theater', () => {
    expect(D123_ROUTER_DIGEST).toMatch(/^[0-9a-f]{16}$/);
    expect(D123_ROUTER_POLICY.routerId).toBe('theater_meta_router_v1');
    expect(D123_FALLBACK_COMMANDER).toBe('rules_baseline');

    const r1 = routeTheater('v3_contested_ridge');
    expect(r1.selectedCommander).toBe('attention_memory_trained');
    expect(r1.usedFallback).toBe(false);

    const r2 = routeTheater('v3_mixed_crossing');
    expect(r2.selectedCommander).toBe('attention_memory_v2');
    expect(r2.usedFallback).toBe(false);

    const r3 = routeTheater('v4_supply_lines');
    expect(r3.selectedCommander).toBe('rules_baseline');
    expect(r3.usedFallback).toBe(false);

    expect(routeTheater('contested_ridge').selectedCommander).toBe('attention_memory_trained');
    expect(routeTheater('river_crossing').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheater('supply_lines').selectedCommander).toBe('rules_baseline');

    const unknown = routeTheater('unknown_theater_xyz');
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

  it('matches the delegated specialist exactly across all 3 theaters with zero violations', () => {
    const seed = D123_SEALED_EVAL_SEEDS[0];
    const mappings = [
      ['v3_contested_ridge', 'attention_memory_trained'],
      ['v3_mixed_crossing', 'attention_memory_v2'],
      ['v4_supply_lines', 'rules_baseline'],
    ] as const;

    for (const [theater, expectedDelegate] of mappings) {
      const mRouter = runD123LiveMatch({
        pairId: `eq-${theater}`,
        isSwapped: false,
        seed,
        theater,
        seat0: 'theater_meta_router_v1',
        seat1: 'attention_memory_v3',
        maxTicks: 300,
        decisionIntervalTicks: 100,
      });
      const mDirect = runD123LiveMatch({
        pairId: `eq-${theater}`,
        isSwapped: false,
        seed,
        theater,
        seat0: expectedDelegate,
        seat1: 'attention_memory_v3',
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

  it('aggregates a deterministic 5-commander mini-tournament with bootstrap CIs and verdict', () => {
    const seed = D123_SEALED_EVAL_SEEDS[0];
    const matches = [];
    for (let i = 0; i < D123_COMMANDERS.length; i += 1) {
      for (let j = i + 1; j < D123_COMMANDERS.length; j += 1) {
        const c0 = D123_COMMANDERS[i];
        const c1 = D123_COMMANDERS[j];
        const pairId = `mini-${seed}-${c0}-vs-${c1}`;
        matches.push(
          runD123LiveMatch({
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
          runD123LiveMatch({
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

    const report = aggregateD123Tournament({
      matches,
      seeds: [seed],
      commanders: D123_COMMANDERS,
      theaters: [D123_THEATERS[0]],
      maxTicks: 200,
      decisionIntervalTicks: 100,
      bootstrapResamples: 50,
      v3ParityDigest: '261fe2f9743dce02',
      replayParityDigest: matches[0].finalStateDigest,
    });

    expect(report.totalMatches).toBe(20);
    expect(report.ladder).toHaveLength(5);
    expect(report.metaRouterH2H).toHaveLength(4);
    expect(report.conservationViolations).toBe(0);
    expect(report.trueDeadViolations).toBe(0);
    expect(report.fogLeakViolations).toBe(0);
    expect(report.nanViolations).toBe(0);
    expect(report.verdict.summary.length).toBeGreaterThan(20);
  });
});
