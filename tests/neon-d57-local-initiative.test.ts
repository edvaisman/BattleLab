import { describe, expect, it } from 'vitest';
import {
  DEV_SEED_BASE,
  SEALED_SEED_BASE,
  assertDevSeed,
  assertSealedSeed,
  deliverLocalComms,
  fitLearnedFormationWeights,
  hasLineOfSight,
  runComparisonSuite,
  runEncounter,
  runNeighborHelpDemonstration,
} from '../packages/simulation-core/src/v4/ch3/d57_local_initiative/index.js';
import { createSmallEncounter } from '../packages/simulation-core/src/v4/ch3/d57_local_initiative/encounter.js';

const DEV_SEEDS = [
  DEV_SEED_BASE + 101,
  DEV_SEED_BASE + 202,
  DEV_SEED_BASE + 303,
  DEV_SEED_BASE + 404,
  DEV_SEED_BASE + 505,
  DEV_SEED_BASE + 606,
];

const SEALED_SEEDS = [
  SEALED_SEED_BASE + 11,
  SEALED_SEED_BASE + 22,
  SEALED_SEED_BASE + 33,
  SEALED_SEED_BASE + 44,
  SEALED_SEED_BASE + 55,
  SEALED_SEED_BASE + 66,
  SEALED_SEED_BASE + 77,
  SEALED_SEED_BASE + 88,
  SEALED_SEED_BASE + 99,
  SEALED_SEED_BASE + 110,
];

describe('Neon #164 Delivery 57 — Initiative below the commander', () => {
  it('enforces strict dev/sealed seed partition in 125M-125.99M', () => {
    for (const s of DEV_SEEDS) assertDevSeed(s);
    for (const s of SEALED_SEEDS) assertSealedSeed(s);
    expect(() => assertDevSeed(67_000_001)).toThrow();
    expect(() => assertDevSeed(SEALED_SEED_BASE)).toThrow();
    expect(() => assertSealedSeed(DEV_SEED_BASE)).toThrow();
    expect(() => assertSealedSeed(126_000_000)).toThrow();
  });

  it('is strictly deterministic for identical seeds and modes', () => {
    const a = runEncounter(DEV_SEED_BASE + 77, 'soldier_initiative');
    const b = runEncounter(DEV_SEED_BASE + 77, 'soldier_initiative');
    expect(a.metrics).toEqual(b.metrics);
    expect(a.helpNeighborDemo).toEqual(b.helpNeighborDemo);
    expect(a.events.length).toBe(b.events.length);
  });

  it('preserves line-of-sight blocking and local radio range', () => {
    const scenario = createSmallEncounter(DEV_SEED_BASE + 88);
    // Obstacle pillar_n sits at (5.5, -3.2) with radius 1.1
    const losBlocked = hasLineOfSight({ x: 2.0, y: -3.2 }, { x: 10.0, y: -3.2 }, 18.0, scenario.obstacles);
    const losClear = hasLineOfSight({ x: 2.0, y: 0.0 }, { x: 10.0, y: 0.0 }, 18.0, scenario.obstacles);
    const losOutOfRange = hasLineOfSight({ x: 0.0, y: 0.0 }, { x: 25.0, y: 0.0 }, 18.0, scenario.obstacles);
    expect(losBlocked).toBe(false);
    expect(losClear).toBe(true);
    expect(losOutOfRange).toBe(false);

    // Move one soldier outside radioRangeM (12.0m) and confirm local comm does NOT reach them
    const s0 = scenario.soldiers[0]!;
    const farPeer = scenario.soldiers[5]!;
    farPeer.position = { x: s0.position.x - 15.0, y: s0.position.y };
    const inbox = deliverLocalComms(scenario.soldiers, [
      { fromId: s0.id, toId: '*', tick: 0, kind: 'help_needed', position: { ...s0.position } },
    ]);
    expect(inbox.get(farPeer.id)?.length).toBe(0);
    expect(inbox.get(scenario.soldiers[1]!.id)?.length).toBe(1);
  });

  it('keeps zero collision, sight, and authority violations across all modes', () => {
    const modes = ['control_noop', 'rules', 'learned_formation', 'soldier_initiative'] as const;
    for (const mode of modes) {
      const res = runEncounter(DEV_SEED_BASE + 99, mode);
      expect(res.metrics.collisionViolations).toBe(0);
      expect(res.metrics.sightViolations).toBe(0);
      expect(res.metrics.authorityViolations).toBe(0);
    }
  });

  it('demonstrates a soldier helping a neighbor without abandoning the objective (vs noop control)', () => {
    const { initiative, control } = runNeighborHelpDemonstration(SEALED_SEED_BASE + 5);
    expect(control.events.length).toBe(0);
    expect(control.metrics.neighborAssistsCompleted).toBe(0);
    expect(control.metrics.rescuesCompleted).toBe(0);
    expect(control.metrics.resuppliesCompleted).toBe(0);
    expect(control.metrics.rotationsCompleted).toBe(0);
    expect(control.metrics.localWithdrawalsCompleted).toBe(0);
    expect(control.helpNeighborDemo.changedFromControl).toBe(false);

    expect(initiative.helpNeighborDemo.changedFromControl).toBe(true);
    expect(initiative.helpNeighborDemo.assistActions + initiative.helpNeighborDemo.rescueActions).toBeGreaterThan(0);
    expect(initiative.metrics.objectiveHoldRate).toBeGreaterThan(0.8);
    expect(initiative.metrics.authorityViolations).toBe(0);
    expect(initiative.metrics.collisionViolations).toBe(0);
  });

  it('calibrates learned_formation on dev seeds and compares same officer on sealed seeds', () => {
    const fit = fitLearnedFormationWeights(DEV_SEEDS);
    expect(fit.candidatesEvaluated).toBeGreaterThan(0);

    const comparison = runComparisonSuite(SEALED_SEEDS, fit.bestWeights);
    // Same higher officer across all modes
    const officers = new Set([
      ...comparison.byMode.control_noop.map((r) => r.officerId),
      ...comparison.byMode.rules.map((r) => r.officerId),
      ...comparison.byMode.learned_formation.map((r) => r.officerId),
      ...comparison.byMode.soldier_initiative.map((r) => r.officerId),
    ]);
    expect(officers.size).toBe(1);

    // Zero invariant violations across entire sealed suite
    for (const mode of ['control_noop', 'rules', 'learned_formation', 'soldier_initiative'] as const) {
      expect(comparison.aggregates[mode].totalCollisionViolations).toBe(0);
      expect(comparison.aggregates[mode].totalSightViolations).toBe(0);
      expect(comparison.aggregates[mode].totalAuthorityViolations).toBe(0);
    }

    // Active modes outperform control_noop on neighbor assists / rescues / cover utilization
    expect(comparison.aggregates.soldier_initiative.meanNeighborAssists).toBeGreaterThan(0);
    expect(comparison.aggregates.soldier_initiative.meanCoverUtilization).toBeGreaterThan(
      comparison.aggregates.control_noop.meanCoverUtilization,
    );
    expect(comparison.aggregates.soldier_initiative.meanFinalScore).toBeGreaterThan(
      comparison.aggregates.control_noop.meanFinalScore,
    );
  });
});
