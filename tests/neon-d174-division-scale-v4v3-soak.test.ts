import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  D155_ROUTER_V4_DIGEST,
  routeTheaterV4,
} from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import {
  D158_ROUTER_V4_V3_DIGEST,
  routeTheaterV4V3,
} from '../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';
import {
  assertD174Seed,
  buildD174DivisionScenario,
  buildD174Schedule,
  D174_ARENA_SEEDS,
  D174_EXPECTED_ROUTER_V4_DIGEST,
  D174_EXPECTED_ROUTER_V4_V3_DIGEST,
  D174_RIDGE_H2H_SEED,
  D174_SOLDIERS_PER_ARMY,
  D174_TOTAL_DIVISION_SOLDIERS,
  D174_V3_PARITY_EXPECTED_DIGEST,
  runD174Match,
  type D174DivisionSoakReport,
} from '../packages/simulation-core/src/v4/d174_division_scale_v4v3_soak/index.js';

describe('Delivery 174: 10,000-Soldier Division-Scale Router v4_v3 Soak & H2H Audit', () => {
  it('enforces seed namespace 243M and blocks Astra/Antigravity ranges', () => {
    expect(() => assertD174Seed(243_500_001)).not.toThrow();
    expect(() => assertD174Seed(243_500_002)).not.toThrow();
    expect(() => assertD174Seed(243_500_003)).not.toThrow();
    expect(() => assertD174Seed(243_500_004)).not.toThrow();
    expect(() => assertD174Seed(67_000_001)).toThrow(RangeError);
    expect(() => assertD174Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD174Seed(202_000_001)).toThrow(RangeError);
    expect(() => assertD174Seed(242_999_999)).toThrow(RangeError);
    expect(() => assertD174Seed(244_000_000)).toThrow(RangeError);
  });

  it('pins challenger theater_meta_router_v4_v3 and champion theater_meta_router_v4 digests and routing tables', () => {
    expect(D158_ROUTER_V4_V3_DIGEST).toBe(D174_EXPECTED_ROUTER_V4_V3_DIGEST);
    expect(D155_ROUTER_V4_DIGEST).toBe(D174_EXPECTED_ROUTER_V4_DIGEST);

    expect(routeTheaterV4V3('v4_true_symmetric_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4V3('v4_true_symmetric_ridge').selectedCommander).toBe('attention_memory_v3');
    expect(routeTheaterV4V3('v4_true_symmetric_supply').selectedCommander).toBe('rules_baseline');

    expect(routeTheaterV4('v4_true_symmetric_crossing').selectedCommander).toBe('rules_baseline');
    expect(routeTheaterV4('v4_true_symmetric_ridge').selectedCommander).toBe('attention_memory_v2');
    expect(routeTheaterV4('v4_true_symmetric_supply').selectedCommander).toBe('rules_baseline');
  });

  it('scales all 3 true-symmetric arenas to exact 5,000 vs 5,000 (10,000 total) and builds 8-match schedule', () => {
    const schedule = buildD174Schedule();
    expect(schedule).toHaveLength(8);
    expect(schedule.filter((m) => m.category === 'challenger_vs_baseline')).toHaveLength(6);
    expect(schedule.filter((m) => m.category === 'h2h_ridge')).toHaveLength(2);

    for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
      const scenario = buildD174DivisionScenario(arena, D174_ARENA_SEEDS[arena]);
      const army0 = scenario.formations
        .filter((f) => f.armyId === 0)
        .reduce((acc, f) => acc + f.count, 0);
      const army1 = scenario.formations
        .filter((f) => f.armyId === 1)
        .reduce((acc, f) => acc + f.count, 0);
      expect(army0).toBe(D174_SOLDIERS_PER_ARMY);
      expect(army1).toBe(D174_SOLDIERS_PER_ARMY);
      expect(army0 + army1).toBe(D174_TOTAL_DIVISION_SOLDIERS);

      const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);
      const pop = sim.getPopulationCounts();
      expect(pop.totalRepresented).toBe(D174_TOTAL_DIVISION_SOLDIERS);
      expect(pop.individuallySimulated).toBe(D174_TOTAL_DIVISION_SOLDIERS);
      expect(pop.alive).toBe(D174_TOTAL_DIVISION_SOLDIERS);
    }
  });

  it('runs a live 10,000-soldier Ridge H2H match (router_v4_v3 vs router_v4) with bit-exact checkpoint resume and zero violations', () => {
    const result = runD174Match({
      category: 'h2h_ridge',
      arena: 'v4_true_symmetric_ridge',
      seed: D174_RIDGE_H2H_SEED,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
      soldiersPerArmy: D174_SOLDIERS_PER_ARMY,
      maxTicks: 40,
      checkpointTick: 20,
      decisionIntervalTicks: 10,
    });

    expect(result.totalSoldiers).toBe(D174_TOTAL_DIVISION_SOLDIERS);
    expect(result.ticksCheckedForConservation).toBe(40);
    expect(result.conservationViolations).toBe(0);
    expect(result.trueDeadViolations).toBe(0);
    expect(result.fogLeakViolations).toBe(0);
    expect(result.nanInfinityViolations).toBe(0);
    expect(result.checkpoint.bitExactMatch).toBe(true);
    expect(result.checkpoint.primaryFinalDigest).toBe(result.checkpoint.resumedFinalDigest);
    expect(result.seat0RoutedCounts.attention_memory_v3).toBeGreaterThan(0);
    expect(result.seat1RoutedCounts.attention_memory_v2).toBeGreaterThan(0);
  }, 60_000);

  it('validates generated evidence/d174-division-v4v3-soak-report.json schema and all gates', () => {
    const reportPath = resolve('evidence/d174-division-v4v3-soak-report.json');
    if (!existsSync(reportPath)) {
      return;
    }
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as D174DivisionSoakReport;
    expect(report.delivery).toBe(174);
    expect(report.challengerRouterDigest).toBe(D174_EXPECTED_ROUTER_V4_V3_DIGEST);
    expect(report.championRouterDigest).toBe(D174_EXPECTED_ROUTER_V4_DIGEST);
    expect(report.symmetricExecution).toBe(true);
    expect(report.matches).toHaveLength(8);
    expect(report.summary.totalTicksSimulated).toBe(3200);
    expect(report.summary.checkpointMatchesPassed).toBe(8);
    expect(report.summary.totalConservationViolations).toBe(0);
    expect(report.summary.totalTrueDeadViolations).toBe(0);
    expect(report.summary.totalFogLeakViolations).toBe(0);
    expect(report.summary.totalNanInfinityViolations).toBe(0);
    expect(report.summary.seatSwapSymmetryPassed).toBe(2);
    expect(report.summary.seatSwapSymmetryTotal).toBe(2);
    expect(report.v3Parity.pass).toBe(true);
    expect(report.v3Parity.digest).toBe(D174_V3_PARITY_EXPECTED_DIGEST);
    expect(report.allGatesPass).toBe(true);
  });

  it('preserves V3 determinism parity digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D174_V3_PARITY_EXPECTED_DIGEST);
  }, 30_000);
});
