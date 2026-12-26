import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  D142_AUDIT_SEEDS,
  D142_COMMANDER_IDS,
  D142_ROUTER_V3_DIGEST,
  D142_ROUTER_V3_POLICY,
  D142_SEED_MAX,
  D142_SEED_MIN,
  D142_TOURNAMENT_SEEDS,
  D142_TRUE_SYMMETRIC_ARENAS,
  buildD142TournamentPairs,
  measureSpawnAsymmetry,
  routeTheaterV3,
  runD142TournamentMatch,
  runD142V3ParityCheck,
  trueSymmetricCrossing,
  trueSymmetricSupply,
} from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/index.js';

describe('BattleLab D142: True-Zero-Bias Crossing/Supply & theater_meta_router_v3', () => {
  it('keeps D142 seed partition disjoint from Astra (67M-69.99M)', () => {
    expect(D142_SEED_MIN).toBe(211_000_000);
    expect(D142_SEED_MAX).toBe(211_999_999);
    expect(D142_AUDIT_SEEDS).toHaveLength(12);
    expect(D142_TOURNAMENT_SEEDS).toHaveLength(6);
    expect(D142_TRUE_SYMMETRIC_ARENAS).toHaveLength(3);
    expect(buildD142TournamentPairs(D142_COMMANDER_IDS)).toHaveLength(20);
  });

  it('preserves V3 contestedRidge(133000010) tick 200 digest bit-for-bit', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
  });

  it('builds exact 180-deg point-symmetric Crossing & Supply with 0.000000 m spawn asymmetry', () => {
    for (const seed of [211_500_001, 211_500_002]) {
      const crossing = trueSymmetricCrossing(seed);
      expect(crossing.id).toBe('v4_true_symmetric_crossing');
      expect(crossing.terrain.layout).toBe('rotation-v1');
      expect(crossing.mission?.generals).toEqual(['disciplined-v1', 'disciplined-v1']);

      const cSim = new BattleSimulation(crossing, false, undefined, undefined, undefined, undefined, true);
      const cAsym = measureSpawnAsymmetry(cSim, true);
      expect(cAsym.maxAbsDx).toBe(0);
      expect(cAsym.maxAbsDz).toBe(0);

      const supply = trueSymmetricSupply(seed);
      expect(supply.id).toBe('v4_true_symmetric_supply');
      expect(supply.terrain.layout).toBe('rotation-v1');
      expect(supply.mission?.generals).toEqual(['disciplined-v1', 'disciplined-v1']);

      const sSim = new BattleSimulation(supply, false, undefined, undefined, undefined, undefined, true);
      const sAsym = measureSpawnAsymmetry(sSim, true);
      expect(sAsym.maxAbsDx).toBe(0);
      expect(sAsym.maxAbsDz).toBe(0);
    }
  });

  it('routes theater_meta_router_v3 deterministically with zero v1', () => {
    expect(D142_ROUTER_V3_POLICY.routerId).toBe('theater_meta_router_v3');
    expect(D142_ROUTER_V3_DIGEST).toHaveLength(16);

    expect(routeTheaterV3('v3_mixed_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV3('river_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV3('v4_true_symmetric_crossing').selectedCommander).toBe('rules_baseline');

    expect(routeTheaterV3('v3_contested_ridge').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV3('contested_ridge').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV3('v4_true_symmetric_ridge').selectedCommander).toBe('attention_memory_v3');

    expect(routeTheaterV3('v4_supply_lines').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV3('supply_lines').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV3('v4_true_symmetric_supply').selectedCommander).toBe('attention_memory_v2');

    const fallback = routeTheaterV3('unknown_theater');
    expect(fallback.usedFallback).toBe(true);
    expect(fallback.selectedCommander).toBe('rules_baseline');
  });

  it('runs a smoke live match with router_v3 and zero violations', () => {
    const res = runD142TournamentMatch({
      arena: 'v4_true_symmetric_crossing',
      seed: 211_600_001,
      seat0: 'theater_meta_router_v3',
      seat1: 'rules_baseline',
      maxTicks: 200,
    });
    expect(res.conservationViolations).toBe(0);
    expect(res.trueDeadViolations).toBe(0);
    expect(res.fogLeakViolations).toBe(0);
    expect(res.nanViolations).toBe(0);
    expect(res.seat0RoutedCounts.rules_baseline).toBeGreaterThan(0);
  });
});
