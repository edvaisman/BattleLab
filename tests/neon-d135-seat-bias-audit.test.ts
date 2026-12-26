import { describe, expect, it } from 'vitest';
import { contestedRidge, mixedCrossing } from '@battlelab/scenario-schema';
import {
  assertD135Seed,
  buildD135SeedSchedule,
  computeD135V3ParityDigest,
  D135_SEALED_SEEDS,
  D135_V3_PARITY_EXPECTED_DIGEST,
  measureArenaSymmetry,
  runD135LiveMatch,
  symmetricCrossing,
  symmetricRidge,
  withSwappedGenerals,
} from '../packages/simulation-core/src/v4/d135_seat_bias_audit/index.js';

describe('Delivery 135 — Seat-Bias Root-Cause Audit & Mirrored Arenas', () => {
  it('enforces strict D135 seed partition (204M-204.99M) and rejects Astra seeds', () => {
    for (const s of D135_SEALED_SEEDS) {
      expect(() => assertD135Seed(s)).not.toThrow();
    }
    expect(() => assertD135Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD135Seed(198_500_001)).toThrow(RangeError);
    expect(() => assertD135Seed(205_000_000)).toThrow(RangeError);
  });

  it('preserves bit-exact V3 parity digest on contestedRidge(133000010) tick 200', () => {
    expect(computeD135V3ParityDigest()).toBe(D135_V3_PARITY_EXPECTED_DIGEST);
  });

  it('detects legacy V3 asymmetries in both v3_mixed_crossing and v3_contested_ridge', () => {
    const crossing = measureArenaSymmetry('v3_mixed_crossing', mixedCrossing(204_500_001));
    expect(crossing.generalsSymmetric).toBe(false);
    expect(crossing.generals).toEqual(['daring-v1', 'disciplined-v1']);
    expect(crossing.crossingZSwing).toBeGreaterThan(50);
    expect(crossing.zReflectionMeanAbsDiff).toBeGreaterThan(0.1);

    const ridge = measureArenaSymmetry('v3_contested_ridge', contestedRidge(204_500_001));
    expect(ridge.generalsSymmetric).toBe(false);
    expect(ridge.generals).toEqual(['daring-v1', 'disciplined-v1']);
    expect(ridge.seat0LowerFormationCount).toBe(10);
    expect(Math.abs(ridge.spawnHeightDiffMean)).toBeGreaterThan(2);
    expect(ridge.zReflectionMaxAbsDiff).toBeGreaterThan(5);
  });

  it('produces exact mirror symmetry in opt-in V4 arenas without mutating V3 defaults', () => {
    const symCross = measureArenaSymmetry(
      'v4_symmetric_crossing',
      symmetricCrossing(204_500_001),
    );
    expect(symCross.layout).toBe('rotation-v1');
    expect(symCross.generalsSymmetric).toBe(true);
    expect(symCross.generals).toEqual(['disciplined-v1', 'disciplined-v1']);
    expect(symCross.riverPhase).toBe(0);
    expect(symCross.maxCrossingOffsetAbsZ).toBe(0);
    expect(symCross.zReflectionMeanAbsDiff).toBe(0);
    expect(symCross.zReflectionMaxAbsDiff).toBe(0);
    expect(symCross.spawnHeightDiffMean).toBe(0);

    const symRidge = measureArenaSymmetry('v4_symmetric_ridge', symmetricRidge(204_500_001));
    expect(symRidge.layout).toBe('rotation-v1');
    expect(symRidge.generalsSymmetric).toBe(true);
    expect(symRidge.generals).toEqual(['disciplined-v1', 'disciplined-v1']);
    expect(symRidge.zReflectionMeanAbsDiff).toBe(0);
    expect(symRidge.zReflectionMaxAbsDiff).toBe(0);
    expect(symRidge.spawnHeightDiffMean).toBe(0);
    expect(symRidge.objectiveHeightDiff).toBe(0);

    // Ensure V3 defaults were not mutated
    expect(mixedCrossing(204_500_001).mission?.generals).toEqual([
      'daring-v1',
      'disciplined-v1',
    ]);
    expect(contestedRidge(204_500_001).terrain.layout).toBeUndefined();
  });

  it('swaps generals cleanly and builds balanced mirrored schedule (36 matches/seed)', () => {
    const swapped = withSwappedGenerals(mixedCrossing(204_500_001));
    expect(swapped.mission?.generals).toEqual(['disciplined-v1', 'daring-v1']);

    const sched = buildD135SeedSchedule(204_500_001);
    expect(sched).toHaveLength(36);
    expect(sched.filter((m) => m.isSwapped)).toHaveLength(18);
  });

  it('runs a short smoke match on v4_symmetric_crossing with zero invariant violations', () => {
    const res = runD135LiveMatch({
      pairId: 'smoke-d135',
      isSwapped: false,
      seed: 204_500_001,
      arena: 'v4_symmetric_crossing',
      seat0: 'theater_meta_router_v2',
      seat1: 'rules_baseline',
      maxTicks: 200,
    });
    expect(res.logicalTheater).toBe('v3_mixed_crossing');
    expect(res.conservationViolations).toBe(0);
    expect(res.trueDeadViolations).toBe(0);
    expect(res.fogLeakViolations).toBe(0);
    expect(res.nanViolations).toBe(0);
    expect(res.seat0RoutedCounts.attention_memory_v2).toBeGreaterThan(0);
  });
});
