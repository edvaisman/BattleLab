import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  D155_ROUTER_V4_DIGEST,
  routeTheaterV4,
} from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import {
  assertD170Seed,
  buildD170DivisionScenario,
  buildD170Schedule,
  D170_ARENA_SEEDS,
  D170_EXPECTED_ROUTER_V4_DIGEST,
  D170_SOLDIERS_PER_ARMY,
  D170_TOTAL_DIVISION_SOLDIERS,
  D170_V3_PARITY_EXPECTED_DIGEST,
  runD170Match,
} from '../packages/simulation-core/src/v4/d170_division_scale_router_v4_soak/index.js';

describe('Delivery 170: 10,000-Soldier Division-Scale Router v4 Soak', () => {
  it('enforces seed namespace 239M and blocks Astra/Antigravity ranges', () => {
    expect(() => assertD170Seed(239_500_001)).not.toThrow();
    expect(() => assertD170Seed(239_500_002)).not.toThrow();
    expect(() => assertD170Seed(239_500_003)).not.toThrow();
    expect(() => assertD170Seed(67_000_001)).toThrow(RangeError);
    expect(() => assertD170Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD170Seed(202_000_001)).toThrow(RangeError);
    expect(() => assertD170Seed(238_999_999)).toThrow(RangeError);
    expect(() => assertD170Seed(240_000_000)).toThrow(RangeError);
  });

  it('pins promoted champion theater_meta_router_v4 digest and routing table', () => {
    expect(D155_ROUTER_V4_DIGEST).toBe(D170_EXPECTED_ROUTER_V4_DIGEST);
    expect(routeTheaterV4('v4_true_symmetric_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4('v4_true_symmetric_ridge').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV4('v4_true_symmetric_supply').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4('v3_mixed_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4('v3_contested_ridge').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV4('v4_supply_lines').selectedCommander).toBe('rules_baseline');
  });

  it('scales all 3 true-symmetric arenas to exact 5,000 vs 5,000 (10,000 total) and builds 6-match schedule', () => {
    const schedule = buildD170Schedule();
    expect(schedule).toHaveLength(6);
    for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
      const scenario = buildD170DivisionScenario(arena, D170_ARENA_SEEDS[arena]);
      const army0 = scenario.formations
        .filter((f) => f.armyId === 0)
        .reduce((acc, f) => acc + f.count, 0);
      const army1 = scenario.formations
        .filter((f) => f.armyId === 1)
        .reduce((acc, f) => acc + f.count, 0);
      expect(army0).toBe(D170_SOLDIERS_PER_ARMY);
      expect(army1).toBe(D170_SOLDIERS_PER_ARMY);
      expect(army0 + army1).toBe(D170_TOTAL_DIVISION_SOLDIERS);

      const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);
      const pop = sim.getPopulationCounts();
      expect(pop.totalRepresented).toBe(D170_TOTAL_DIVISION_SOLDIERS);
      expect(pop.individuallySimulated).toBe(D170_TOTAL_DIVISION_SOLDIERS);
      expect(pop.alive).toBe(D170_TOTAL_DIVISION_SOLDIERS);
    }
  });

  it('runs a 10,000-soldier division-scale match on Ridge with bit-exact checkpoint resume and zero violations', () => {
    const result = runD170Match({
      arena: 'v4_true_symmetric_ridge',
      seed: 239_500_002,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
      soldiersPerArmy: D170_SOLDIERS_PER_ARMY,
      maxTicks: 40,
      checkpointTick: 20,
      decisionIntervalTicks: 10,
    });

    expect(result.totalSoldiers).toBe(D170_TOTAL_DIVISION_SOLDIERS);
    expect(result.ticksCheckedForConservation).toBe(40);
    expect(result.conservationViolations).toBe(0);
    expect(result.trueDeadViolations).toBe(0);
    expect(result.fogLeakViolations).toBe(0);
    expect(result.nanInfinityViolations).toBe(0);
    expect(result.checkpoint.bitExactMatch).toBe(true);
    expect(result.checkpoint.primaryFinalDigest).toBe(result.checkpoint.resumedFinalDigest);
    expect(result.seat0RoutedCounts.attention_memory_v2).toBeGreaterThan(0);
  }, 60_000);

  it('preserves V3 determinism parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D170_V3_PARITY_EXPECTED_DIGEST);
  }, 30_000);
});
