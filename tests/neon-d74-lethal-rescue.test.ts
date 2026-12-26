import { describe, expect, it } from 'vitest';
import {
  ALL_MODES,
  ALL_THEATERS,
  DEFAULT_DEV_SEEDS,
  DEFAULT_SEALED_SEEDS,
  DEV_SEED_BASE,
  SEALED_SEED_BASE,
  assertDevSeed,
  assertSealedSeed,
  createTheaterEncounter,
  deliverLocalComms,
  enforceAuthorityAndDoctrine,
  fitLearnedFormationWeights,
  hasLineOfSight,
  runMultiTheaterBenchmark,
  runTheaterEncounter,
} from '../packages/simulation-core/src/v4/ch3/d74_lethal_rescue/index.js';

describe('BattleLab Delivery 74 — Lethal-Start Downed-Soldier Rescue & Multi-Theater Local Initiative', () => {
  it('enforces strict dev/sealed seed partition in 142M-142.99M and rejects Astra seeds', () => {
    for (const s of DEFAULT_DEV_SEEDS) assertDevSeed(s);
    for (const s of DEFAULT_SEALED_SEEDS) assertSealedSeed(s);

    expect(() => assertDevSeed(67_000_001)).toThrow();
    expect(() => assertDevSeed(69_999_999)).toThrow();
    expect(() => assertDevSeed(SEALED_SEED_BASE)).toThrow();
    expect(() => assertSealedSeed(DEV_SEED_BASE)).toThrow();
    expect(() => assertSealedSeed(143_000_000)).toThrow();
  });

  it('is strictly deterministic across identical seed, theater, and mode', () => {
    for (const theater of ALL_THEATERS) {
      const a = runTheaterEncounter(DEV_SEED_BASE + 77, theater, 'soldier_initiative');
      const b = runTheaterEncounter(DEV_SEED_BASE + 77, theater, 'soldier_initiative');
      expect(a.metrics).toEqual(b.metrics);
      expect(a.conservation).toEqual(b.conservation);
      expect(a.rescueEvents.length).toBe(b.rescueEvents.length);
    }
  });

  it('preserves line-of-sight blocking and local radio range boundaries', () => {
    const scenario = createTheaterEncounter(DEV_SEED_BASE + 88, 'contested_ridge');
    // outcrop_n is at (5.8, -3.5) with radius 1.15
    expect(hasLineOfSight({ x: 2.0, y: -3.5 }, { x: 10.0, y: -3.5 }, 18.0, scenario.obstacles)).toBe(false);
    expect(hasLineOfSight({ x: 2.0, y: 0.0 }, { x: 10.0, y: 0.0 }, 18.0, scenario.obstacles)).toBe(true);
    expect(hasLineOfSight({ x: 0.0, y: 0.0 }, { x: 25.0, y: 0.0 }, 18.0, scenario.obstacles)).toBe(false);

    const s0 = scenario.soldiers[0]!;
    const farPeer = scenario.soldiers[5]!;
    farPeer.position = { x: s0.position.x - 16.0, y: s0.position.y };
    const inbox = deliverLocalComms(scenario.soldiers, [
      {
        fromId: s0.id,
        toId: '*',
        tick: 0,
        kind: 'soldier_down',
        position: { ...s0.position },
        subjectSoldierId: s0.id,
      },
    ]);
    expect(inbox.get(farPeer.id)?.length).toBe(0);
    expect(inbox.get(scenario.soldiers[1]!.id)?.length).toBe(1);
  });

  it('blocks disallowed local_withdraw and out-of-objective drift during strictHold', () => {
    const scenario = createTheaterEncounter(DEV_SEED_BASE + 99, 'river_crossing');
    const s = scenario.soldiers[0]!;
    const withdrawDecision = {
      soldierId: s.id,
      action: 'local_withdraw' as const,
      targetPos: { x: -10.0, y: 0.0 },
      reason: 'test_withdraw',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
    const guarded = enforceAuthorityAndDoctrine(
      withdrawDecision,
      s,
      scenario.soldiers,
      scenario.mission,
      true,
    );
    expect(guarded.action).toBe('hold');
    expect(guarded.commandOverrideRespected).toBe(true);
    expect(guarded.doctrineCompliant).toBe(true);
    expect(guarded.withinAuthority).toBe(true);

    const driftDecision = {
      soldierId: s.id,
      action: 'rescue' as const,
      targetPos: { x: -25.0, y: 0.0 },
      reason: 'test_far_rescue',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
    const clamped = enforceAuthorityAndDoctrine(
      driftDecision,
      s,
      scenario.soldiers,
      scenario.mission,
      true,
    );
    const radius = Math.hypot(clamped.targetPos.x, clamped.targetPos.y);
    expect(radius).toBeLessThanOrEqual(scenario.mission.objectiveRadiusM);
    expect(clamped.commandOverrideRespected).toBe(true);
    expect(clamped.doctrineCompliant).toBe(true);
  });

  it('triggers genuine downed-soldier casualties and rescues under soldier_initiative across all 3 theaters', () => {
    for (const theater of ALL_THEATERS) {
      const res = runTheaterEncounter(SEALED_SEED_BASE + 11, theater, 'soldier_initiative');
      expect(res.metrics.totalDownEvents).toBeGreaterThan(0);
      expect(res.metrics.rescuesCompleted).toBeGreaterThan(0);
      expect(res.metrics.commandOverrideViolations).toBe(0);
      expect(res.metrics.doctrineBoundaryViolations).toBe(0);
      expect(res.metrics.conservationViolations).toBe(0);
      expect(res.metrics.collisionViolations).toBe(0);
      expect(res.metrics.sightViolations).toBe(0);
      expect(res.metrics.authorityViolations).toBe(0);
      expect(res.conservation.finalAlive + res.conservation.finalDowned + res.conservation.finalKia).toBe(
        res.conservation.initialSquadSize,
      );
      expect(res.conservation.medkitsUsed + res.conservation.finalMedkitsRemaining).toBe(
        res.conservation.initialMedkits,
      );
      expect(
        res.conservation.ammoSpent + res.conservation.finalSquadAmmo + res.conservation.finalDepotAmmo,
      ).toBe(res.conservation.initialTotalAmmo);
    }
  });

  it('calibrates on dev seeds and verifies zero violations and measurable initiative gains on sealed seeds', () => {
    const fit = fitLearnedFormationWeights(DEFAULT_DEV_SEEDS);
    expect(fit.candidatesEvaluated).toBeGreaterThan(0);

    const devSuite = runMultiTheaterBenchmark(DEFAULT_DEV_SEEDS, fit.bestWeights);
    const sealedSuite = runMultiTheaterBenchmark(DEFAULT_SEALED_SEEDS, fit.bestWeights);

    for (const suite of [devSuite, sealedSuite]) {
      for (const mode of ALL_MODES) {
        const agg = suite.overallAggregates[mode];
        expect(agg.totalCollisionViolations).toBe(0);
        expect(agg.totalSightViolations).toBe(0);
        expect(agg.totalAuthorityViolations).toBe(0);
        expect(agg.totalCommandOverrideViolations).toBe(0);
        expect(agg.totalDoctrineBoundaryViolations).toBe(0);
        expect(agg.totalConservationViolations).toBe(0);
      }

      const rules = suite.overallAggregates.rules;
      const learned = suite.overallAggregates.learned_formation;
      const init = suite.overallAggregates.soldier_initiative;

      // Genuine lethal-start downs occur in every mode
      expect(rules.totalDownEvents).toBeGreaterThan(0);
      expect(learned.totalDownEvents).toBeGreaterThan(0);
      expect(init.totalDownEvents).toBeGreaterThan(0);

      // Soldier initiative completes downed-soldier rescues & improves survival + composite score
      expect(init.totalRescuesCompleted).toBeGreaterThan(0);
      expect(init.meanRescueCompletionRate).toBeGreaterThan(rules.meanRescueCompletionRate);
      expect(init.meanRescueCompletionRate).toBeGreaterThan(learned.meanRescueCompletionRate);
      expect(init.meanSurvivalRate).toBeGreaterThan(rules.meanSurvivalRate);
      expect(init.meanCompositeInitiativeScore).toBeGreaterThan(learned.meanCompositeInitiativeScore);
      expect(init.meanCompositeInitiativeScore).toBeGreaterThan(rules.meanCompositeInitiativeScore);
    }
  });
});
