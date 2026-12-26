import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import {
  ALL_MOVEMENT_PRIMITIVES,
  BattleSimulation,
  buildMovingArmyScenario,
  checkLineOfSight,
  compareMovementPrimitives,
  createAllEnabledPrimitives,
  createDisabledPrimitives,
  parseDrawableRoute,
  runMovingArmySimulation,
  sampleTerrainEffects,
  type TerrainZone,
} from '@battlelab/simulation-core';

const DEV_SEEDS = [116000101, 116000202, 116000303, 116000404, 116000505];

describe('Delivery 48 — A moving army (Issue #164)', () => {
  it('preserves V3 BattleSimulation determinism unchanged', () => {
    const s = createMission('gate', { bridge: true });
    s.seed = DEV_SEEDS[0];
    const a = new BattleSimulation(s, false);
    const b = new BattleSimulation(s, false);
    for (let i = 0; i < 40; i++) {
      a.step();
      b.step();
    }
    expect(a.getStateDigest()).toBe(b.getStateDigest());
    expect(a.captureSnapshot().v4Movement).toBeUndefined();
  });

  it('produces bit-exact identical output for no-op control (enabled: false vs all primitives off)', () => {
    for (const scenario of ['clear_road', 'choke_point', 'road_cut_after_departure'] as const) {
      const controlCfg = buildMovingArmyScenario(scenario, DEV_SEEDS[0], {
        enabled: false,
        primitives: createAllEnabledPrimitives(), // must be ignored when enabled=false
      });
      const baselineCfg = buildMovingArmyScenario(scenario, DEV_SEEDS[0], {
        enabled: true,
        primitives: createDisabledPrimitives(),
      });
      const control = runMovingArmySimulation(scenario, controlCfg, 'control');
      const baseline = runMovingArmySimulation(scenario, baselineCfg, 'baseline');
      expect(control.digest).toBe(baseline.digest);
      expect(control.metrics).toEqual(baseline.metrics);
      expect(control.enabledPrimitives).toEqual([]);
    }
  });

  it('applies woodland, mud, gradient, and constriction through both motion and sight', () => {
    const zones: TerrainZone[] = [
      { id: 'w', kind: 'woodland', x: 0, z: 0, radiusX: 15, radiusZ: 15, intensity: 0.8 },
      { id: 'm', kind: 'mud', x: 50, z: 0, radiusX: 15, radiusZ: 15, intensity: 0.8 },
      { id: 'g', kind: 'gradient', x: 100, z: 0, radiusX: 15, radiusZ: 15, intensity: 0.75 },
      { id: 'c', kind: 'constriction', x: 150, z: 0, radiusX: 15, radiusZ: 15, intensity: 0.9, width: 8 },
    ];

    const clear = sampleTerrainEffects(-80, 0, 0, 1, 'infantry', zones, 0);
    const wood = sampleTerrainEffects(0, 0, 0, 1, 'cavalry', zones, 0);
    const mud = sampleTerrainEffects(50, 0, 0, 1, 'wagon', zones, 0);
    const grad = sampleTerrainEffects(100, 0, 0, 1, 'infantry', zones, 0);
    const choke = sampleTerrainEffects(150, 0, 0, 1, 'infantry', zones, 0);

    expect(clear.speedMultiplier).toBe(1);
    expect(clear.sightRangeMultiplier).toBe(1);

    expect(wood.inWoodland).toBe(true);
    expect(wood.speedMultiplier).toBeLessThan(0.75);
    expect(wood.sightRangeMultiplier).toBeLessThan(0.6);

    expect(mud.inMud).toBe(true);
    expect(mud.speedMultiplier).toBeLessThan(0.5);
    expect(mud.fatigueMultiplier).toBeGreaterThan(1.5);

    expect(grad.inGradient).toBe(true);
    expect(grad.speedMultiplier).toBeLessThan(0.75);
    expect(grad.fatigueMultiplier).toBeGreaterThan(1.4);
    expect(grad.sightRangeMultiplier).toBeLessThan(0.75);

    expect(choke.inConstriction).toBe(true);
    expect(choke.constrictionWidth).toBe(8);
    expect(choke.speedMultiplier).toBeLessThan(0.5);
    expect(choke.sightRangeMultiplier).toBeLessThan(0.8);

    // Line-of-sight occluded across dense woodland.
    const losClear = checkLineOfSight(-40, -40, -40, 20, 75, zones, 0);
    const losWood = checkLineOfSight(0, -30, 0, 30, 75, zones, 0);
    expect(losClear.visible).toBe(true);
    expect(losWood.visible).toBe(false);
    expect(losWood.blockedBy).toBe('woodland');
  });

  it('validates and resamples drawable routes and flags blocked segments', () => {
    const valid = parseDrawableRoute(
      {
        id: 'drawn-1',
        label: 'Player flank',
        waypoints: [
          { x: 0, z: -100 },
          { x: 30, z: 0 },
          { x: 0, z: 100 },
        ],
        sampleStep: 25,
      },
      180,
      180,
      [{ id: 'cut', kind: 'road_cut', x: 30, z: 0, radiusX: 10, radiusZ: 10, intensity: 1, activeFromTick: 0, blocked: true }],
    );
    expect(valid.valid).toBe(true);
    expect(valid.waypoints.length).toBeGreaterThan(3);
    expect(valid.warnings.length).toBeGreaterThan(0);

    const tooShort = parseDrawableRoute({ id: 'bad-1', waypoints: [{ x: 0, z: 0 }] }, 180, 180);
    expect(tooShort.valid).toBe(false);

    const oob = parseDrawableRoute(
      {
        id: 'bad-2',
        waypoints: [
          { x: 0, z: 0 },
          { x: 500, z: 0 },
        ],
      },
      180,
      180,
    );
    expect(oob.valid).toBe(false);
  });

  it('compares all 8 primitives and improves road-cut and choke-point outcomes (before vs after)', () => {
    // Choke point: before vs after
    const chokeRows = compareMovementPrimitives('choke_point', DEV_SEEDS[0]);
    expect(chokeRows.length).toBe(ALL_MOVEMENT_PRIMITIVES.length + 2);
    const chokeBase = chokeRows.find((r) => r.primitive === 'baseline_off')!;
    const chokeAfter = chokeRows.find((r) => r.primitive === 'all_enabled')!;
    expect(chokeAfter.metrics.crowding).toBeLessThanOrEqual(chokeBase.metrics.crowding);
    expect(chokeAfter.metrics.transitions).toBeGreaterThan(0);
    expect(chokeAfter.metrics.success).toBeGreaterThanOrEqual(chokeBase.metrics.success);

    // Road cut after departure: before vs after
    const cutBase = runMovingArmySimulation(
      'road_cut_after_departure',
      buildMovingArmyScenario('road_cut_after_departure', DEV_SEEDS[1], {
        enabled: false,
        primitives: createDisabledPrimitives(),
      }),
      'cut-before',
    );
    const cutAfter = runMovingArmySimulation(
      'road_cut_after_departure',
      buildMovingArmyScenario('road_cut_after_departure', DEV_SEEDS[1], {
        enabled: true,
        primitives: createAllEnabledPrimitives(),
      }),
      'cut-after',
    );
    expect(cutAfter.metrics.scoutDetections).toBeGreaterThan(0);
    expect(cutAfter.metrics.reroutesTriggered).toBeGreaterThan(0);
    expect(cutAfter.metrics.blockedFailures).toBeLessThan(cutBase.metrics.blockedFailures);
    expect(cutAfter.metrics.success).toBeGreaterThan(cutBase.metrics.success);
    expect(cutAfter.metrics.stoppages).toBeLessThan(cutBase.metrics.stoppages);

    // Explainable "why a unit is late" diagnostics backed by real events.
    const lateReport = cutBase.delayReports.find((r) => r.unitId === 'inf-1')!;
    expect(lateReport.events.length).toBeGreaterThan(0);
    expect(lateReport.summary.length).toBeGreaterThan(10);
    expect(lateReport.lateByTicks).toBeGreaterThan(0);
    expect(lateReport.topCause).not.toBe('none');
  });

  it('exposes a true failure case when road is cut with no alternate bypass route', () => {
    const cfg = buildMovingArmyScenario('road_cut_after_departure', DEV_SEEDS[2], {
      enabled: true,
      primitives: createAllEnabledPrimitives(),
      alternateRoute: undefined,
    });
    const res = runMovingArmySimulation('road_cut_after_departure', cfg, 'failure-no-bypass');
    expect(res.metrics.allArrived).toBe(false);
    expect(res.metrics.blockedFailures).toBeGreaterThan(0);
    expect(res.metrics.reroutesTriggered).toBe(0);
    const stalled = res.delayReports.find((r) => !r.arrived && r.unitId === 'inf-1')!;
    expect(stalled.topCause === 'road_cut' || stalled.topCause === 'stoppage').toBe(true);
  });

  it('is 100% deterministic across repeated runs with identical seed', () => {
    const cfg = buildMovingArmyScenario('choke_point', DEV_SEEDS[3], {
      enabled: true,
      primitives: createAllEnabledPrimitives(),
    });
    const r1 = runMovingArmySimulation('choke_point', cfg, 'r1');
    const r2 = runMovingArmySimulation('choke_point', cfg, 'r2');
    expect(r1.digest).toBe(r2.digest);
    expect(r1.metrics).toEqual(r2.metrics);
  });
});
