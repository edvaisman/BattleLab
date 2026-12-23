import { describe, expect, it } from 'vitest';
import {
  BattleSimulation,
  enableV4Movement,
  evaluateCrossingOptions,
  isV4MovementEnabled,
} from '@battlelab/simulation-core';
import {
  make1500v1500Scenario,
  runLockImmunityCheck,
  runSaveResumeCheck,
  runStressOne,
  runV3PreservationCheck,
  STRESS_V4_CONFIG,
} from '../tools/neon/bridge.js';

describe('V4-Team 1b: 1,500 vs 1,500 Bridge Queue Stress, Route Change & Lock Immunity', () => {
  it('builds a valid 1,500 vs 1,500 opposed mixed-army multi-crossing scenario', () => {
    const s = make1500v1500Scenario(70500000);
    const a0 = s.formations.filter((f) => f.armyId === 0);
    const a1 = s.formations.filter((f) => f.armyId === 1);
    expect(a0.reduce((sum, f) => sum + f.count, 0)).toBe(1500);
    expect(a1.reduce((sum, f) => sum + f.count, 0)).toBe(1500);
    expect(new Set(a0.map((f) => f.unitType)).size).toBeGreaterThanOrEqual(3);

    const sim = new BattleSimulation(s, false);
    expect(sim.terrain.hasRiver).toBe(true);
    expect(sim.terrain.crossings.length).toBeGreaterThanOrEqual(3);
  });

  it('distinguishes new routes from changes and checks individual steps in opposed 1,500 vs 1,500 play', () => {
    const result = runStressOne(70500000, true, 600);
    expect(result.army0Total).toBe(1500);
    expect(result.army1Total).toBe(1500);
    expect(result.invalidSteps).toBe(0);
    expect(result.deepWaterSteps).toBe(0);
    expect(result.teleportSteps).toBe(0);
    expect(result.initialRoutes).toBeGreaterThan(1);
    expect(result.individualsNorth).toBe(125);
    expect(result.routeChanges).toContainEqual(expect.objectContaining({
      tick: 370, formationId: 'side0_4', oldCrossing: 'central_bridge', newCrossing: 'west_ford',
    }));
    for (const change of result.routeChanges) {
      expect(change.oldCrossing).not.toBe(change.newCrossing);
      expect(change.tick).toBeGreaterThan(1);
    }
  }, 120000);

  it('enforces strict player/held lock immunity and reroutes cleanly after release under congestion', () => {
    const check = runLockImmunityCheck(70500000);
    expect(check.stayedLocked).toBe(true);
    expect(check.lockedCrossingBefore).toBe('central_bridge');
    expect(check.lockedCrossingAfter).toBe('central_bridge');

    // Verify direct congestion evaluation matches release behavior when central_bridge has active queue.
    const s = make1500v1500Scenario(70500000);
    const sim = new BattleSimulation(s, false);
    const v4 = enableV4Movement(sim, STRESS_V4_CONFIG);
    const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge')!;
    const target = sim.formations.find((f) => f.armyId === 0 && Math.abs(f.centroidX) < 10)!;
    target.centroidX = central.x;
    target.centroidZ = central.z + 32;
    v4.queues[central.id] = sim.formations
      .filter((f) => f.index !== target.index && f.armyId === 0)
      .slice(0, 6)
      .map((f) => f.index);
    const dec = evaluateCrossingOptions(
      sim.terrain,
      target.centroidX,
      target.centroidZ,
      0,
      -100,
      target,
      sim.formations,
      v4,
      { x: central.x, z: central.z - 15 },
    )!;
    expect(dec.switchedFromShortest).toBe(true);
    expect(dec.chosen.crossingId).not.toBe('central_bridge');
  }, 120000);

  it('achieves bit-exact save/resume parity mid-jam under 1,500 vs 1,500', () => {
    const sr = runSaveResumeCheck(70500001);
    expect(sr.midMatch).toBe(true);
    expect(sr.bitExactMatch).toBe(true);
    expect(sr.fullDigest).toBe(sr.resumedDigest);
  }, 120000);

  it('preserves V3 bit-exact determinism with V4 movement off by default', () => {
    const v3 = runV3PreservationCheck(70500000);
    expect(v3.disabledByDefault).toBe(true);
    expect(v3.snapshotHasV4).toBe(false);
    expect(v3.bitExactMatch).toBe(true);
  }, 120000);

  it('keeps V4 movement disabled unless explicitly opted in', () => {
    const s = make1500v1500Scenario(70500002);
    const sim = new BattleSimulation(s, false);
    expect(isV4MovementEnabled(sim)).toBe(false);
    expect(sim.v4Movement).toBeUndefined();
  });
});
