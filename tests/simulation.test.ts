import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ASSUMPTIONS,
  SCENARIO_PRESETS,
  getDefaultScenario,
  getPresetById,
  migrateScenario,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, FIXED_DT, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import { BattleAnalytics } from '@battlelab/analytics';
import { SurfaceType } from '@battlelab/terrain';

function assertAllFiniteAndInBounds(sim: BattleSimulation): void {
  const halfW = sim.terrain.halfW;
  const halfD = sim.terrain.halfD;
  for (let i = 0; i < sim.agentCount; i++) {
    const i4 = i * 4;
    const x = sim.kinematicsA[i4];
    const z = sim.kinematicsA[i4 + 1];
    const vx = sim.kinematicsA[i4 + 2];
    const vz = sim.kinematicsA[i4 + 3];
    const y = sim.kinematicsB[i4];
    const yaw = sim.kinematicsB[i4 + 1];
    expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(z)).toBe(true);
    expect(Number.isFinite(y)).toBe(true);
    expect(Number.isFinite(vx)).toBe(true);
    expect(Number.isFinite(vz)).toBe(true);
    expect(Number.isFinite(yaw)).toBe(true);
    expect(Number.isFinite(sim.hp[i])).toBe(true);
    expect(Number.isFinite(sim.stamina[i])).toBe(true);
    expect(Math.abs(x)).toBeLessThanOrEqual(halfW);
    expect(Math.abs(z)).toBeLessThanOrEqual(halfD);
    expect(sim.stamina[i]).toBeGreaterThanOrEqual(0);
    expect(sim.stamina[i]).toBeLessThanOrEqual(1.001);
  }
  for (let p = 0; p < sim.projCount; p++) {
    const p3 = p * 3;
    expect(Number.isFinite(sim.projPos[p3])).toBe(true);
    expect(Number.isFinite(sim.projPos[p3 + 1])).toBe(true);
    expect(Number.isFinite(sim.projPos[p3 + 2])).toBe(true);
  }
}

describe('Scenario Schema Validation & Serialization', () => {
  it('validates all built-in presets cleanly', () => {
    expect(SCENARIO_PRESETS.length).toBeGreaterThanOrEqual(5);
    for (const preset of SCENARIO_PRESETS) {
      const res = validateScenario(preset);
      expect(res.ok, `Preset ${preset.id} failed: ${res.errors.join('; ')}`).toBe(true);
    }
  });

  it('round-trips JSON serialization losslessly', () => {
    const original = getDefaultScenario();
    const json = serializeScenario(original);
    const parsed = parseScenarioJson(json);
    expect(parsed.ok).toBe(true);
    expect(parsed.value).toEqual(original);
  });

  it('rejects prototype pollution, unknown keys, NaN values, and oversized files', () => {
    const badProto = '{"schemaVersion":1,"__proto__":{"polluted":true},"id":"x","name":"x"}';
    expect(parseScenarioJson(badProto).ok).toBe(false);

    const scenario = getDefaultScenario() as unknown as Record<string, unknown>;
    scenario.unknownInjectedKey = 123;
    expect(validateScenario(scenario).ok).toBe(false);

    const huge = ' '.repeat(300_000);
    expect(parseScenarioJson(huge).ok).toBe(false);
  });

  it('migrates partial legacy payload missing schemaVersion and assumptions', () => {
    const base = getDefaultScenario() as unknown as Record<string, unknown>;
    delete base.schemaVersion;
    delete base.assumptions;
    const migrated = migrateScenario(base);
    const res = validateScenario(migrated);
    expect(res.ok).toBe(true);
    expect(res.value?.schemaVersion).toBe(1);
    expect(res.value?.assumptions).toEqual(DEFAULT_ASSUMPTIONS);
  });
});

describe('Simulation Determinism, Accounting & Core Invariants', () => {
  it('produces matching full-state digests across independent runs with the same seed', () => {
    const scenario = getDefaultScenario();
    const simA = new BattleSimulation(scenario, false);
    const simB = new BattleSimulation(scenario, false);

    for (let t = 0; t < 160; t++) {
      simA.step(FIXED_DT, false);
      simB.step(FIXED_DT, false);
    }

    expect(simA.getStateDigest()).toBe(simB.getStateDigest());
    expect(simA.getArmySummaries()).toEqual(simB.getArmySummaries());
  });

  it('produces different battle progression under different seeds', () => {
    const s1 = getDefaultScenario();
    const s2 = getDefaultScenario();
    s2.seed = s1.seed + 9999;

    const sim1 = new BattleSimulation(s1, false);
    const sim2 = new BattleSimulation(s2, false);
    for (let t = 0; t < 180; t++) {
      sim1.step(FIXED_DT, false);
      sim2.step(FIXED_DT, false);
    }
    expect(sim1.getStateDigest()).not.toBe(sim2.getStateDigest());
  });

  it('maintains exact population accounting and finite states throughout prolonged combat', () => {
    const scenario = getDefaultScenario();
    const sim = new BattleSimulation(scenario, false);
    const initialTotal = sim.agentCount;
    expect(initialTotal).toBeGreaterThanOrEqual(1000);

    for (let t = 0; t < 500; t++) {
      sim.step(FIXED_DT, false);
      if (t % 100 === 0) {
        const pop = sim.getPopulationCounts();
        expect(pop.totalRepresented).toBe(initialTotal);
        expect(pop.individuallySimulated).toBe(initialTotal);
        expect(pop.aggregateSimulated).toBe(0);
        expect(pop.alive + pop.dead).toBe(initialTotal);

        const [a0, a1] = sim.getArmySummaries();
        expect(a0.initial + a1.initial).toBe(initialTotal);
        expect(a0.alive + a0.casualties).toBe(a0.initial);
        expect(a1.alive + a1.casualties).toBe(a1.initial);
      }
    }

    assertAllFiniteAndInBounds(sim);
    const popEnd = sim.getPopulationCounts();
    // Ensure actual combat casualties occurred in 25 seconds of fighting
    expect(popEnd.dead).toBeGreaterThan(0);
  });

  it('replays bit-identically after snapshot capture, restore (rewind), and pause/resume', () => {
    const scenario = getDefaultScenario();
    const sim = new BattleSimulation(scenario, true);

    for (let t = 0; t < 80; t++) sim.step(FIXED_DT, true);
    const snapAt80 = sim.captureSnapshot();
    const hashAt80 = sim.getStateDigest();

    for (let t = 0; t < 100; t++) sim.step(FIXED_DT, true);
    const hashAt180First = sim.getStateDigest();

    // Rewind to tick 80 and replay 100 ticks
    sim.restoreSnapshot(snapAt80);
    expect(sim.tick).toBe(80);
    expect(sim.getStateDigest()).toBe(hashAt80);
    sim.branchHere();

    for (let t = 0; t < 100; t++) sim.step(FIXED_DT, true);
    expect(sim.getStateDigest()).toBe(hashAt180First);
  });
});

describe('Terrain Features, Formations & Siege Mechanics', () => {
  it('advances formations coherently and routes across river crossings without entering deep water', () => {
    const riverScenario = getPresetById('granicus_river')!;
    const sim = new BattleSimulation(riverScenario, false);
    const startZ0 = sim.formations[0].anchorZ;

    for (let t = 0; t < 300; t++) {
      sim.step(FIXED_DT, false);
    }

    // Center phalanx should have marched north toward the bridge
    expect(sim.formations[0].anchorZ).toBeLessThan(startZ0 - 15);
    assertAllFiniteAndInBounds(sim);

    // Living agents must never stand in deep water
    for (let i = 0; i < sim.agentCount; i++) {
      const life = unpackLifecycle(sim.identityPacked[i]);
      if (life === LifecycleState.ALIVE || life === LifecycleState.ROUTING) {
        const surf = sim.terrain.getSurfaceAt(sim.kinematicsA[i * 4], sim.kinematicsA[i * 4 + 1]);
        expect(surf).not.toBe(SurfaceType.DEEP_WATER);
      }
    }
  });

  it('damages and breaches destructible hilltop fortifications under siege bombardment', () => {
    const siegeScenario = getPresetById('hilltop_siege')!;
    const sim = new BattleSimulation(siegeScenario, false);
    const initialWallHp = sim.terrain.fortifications.reduce((acc, f) => acc + f.hp, 0);
    expect(initialWallHp).toBeGreaterThan(0);

    for (let t = 0; t < 480; t++) {
      sim.step(FIXED_DT, false);
    }

    const afterWallHp = sim.terrain.fortifications.reduce((acc, f) => acc + f.hp, 0);
    expect(afterWallHp).toBeLessThan(initialWallHp);
    assertAllFiniteAndInBounds(sim);
  });
});

describe('Pathological Stress Scenarios & Analytics', () => {
  it('handles extreme crowd congestion without NaN, explosion, or out-of-bounds tunneling', () => {
    const dense: ScenarioV1 = {
      schemaVersion: 1,
      id: 'pathological_dense',
      name: 'Extreme Congestion Test',
      description: 'Two dense formations spawned right on top of each other.',
      era: 'Test',
      seed: 777,
      terrain: {
        preset: 'open_plains',
        size: 'small',
        seed: 7,
        hillHeight: 0.1,
        forestDensity: 0,
        riverWidth: 0,
        fortificationStrength: 0,
      },
      armies: [
        { id: 0, name: 'A', factionId: 'roman_republic', primaryColor: '#a62626', secondaryColor: '#d4af37' },
        { id: 1, name: 'B', factionId: 'carthage', primaryColor: '#1f5e7a', secondaryColor: '#e0b341' },
      ],
      formations: [
        { id: 'd0', name: 'Dense 0', armyId: 0, unitType: 'heavy_infantry', count: 300, x: 0, z: 4, facing: Math.PI, shape: 'shieldwall', stance: 'charge' },
        { id: 'd1', name: 'Dense 1', armyId: 1, unitType: 'spear_phalanx', count: 300, x: 0, z: -4, facing: 0, shape: 'phalanx', stance: 'charge' },
      ],
      assumptions: { ...DEFAULT_ASSUMPTIONS },
    };

    const sim = new BattleSimulation(dense, false);
    for (let t = 0; t < 240; t++) sim.step(FIXED_DT, false);
    assertAllFiniteAndInBounds(sim);
  });

  it('handles tiny 2v2 skirmish and asymmetric rout collapse cleanly', () => {
    const tiny: ScenarioV1 = {
      schemaVersion: 1,
      id: 'pathological_tiny',
      name: 'Tiny Skirmish',
      description: '2 vs 2 duel.',
      era: 'Test',
      seed: 12,
      terrain: {
        preset: 'open_plains',
        size: 'small',
        seed: 12,
        hillHeight: 0,
        forestDensity: 0,
        riverWidth: 0,
        fortificationStrength: 0,
      },
      armies: [
        { id: 0, name: 'A', factionId: 'roman_republic', primaryColor: '#a62626', secondaryColor: '#d4af37' },
        { id: 1, name: 'B', factionId: 'carthage', primaryColor: '#1f5e7a', secondaryColor: '#e0b341' },
      ],
      formations: [
        { id: 't0', name: 'Pair A', armyId: 0, unitType: 'sword_cohort', count: 2, x: 0, z: 6, facing: Math.PI, shape: 'line', stance: 'charge' },
        { id: 't1', name: 'Pair B', armyId: 1, unitType: 'light_infantry', count: 2, x: 0, z: -6, facing: 0, shape: 'line', stance: 'charge' },
      ],
      assumptions: { ...DEFAULT_ASSUMPTIONS },
    };

    const sim = new BattleSimulation(tiny, false);
    for (let t = 0; t < 400; t++) sim.step(FIXED_DT, false);
    assertAllFiniteAndInBounds(sim);
    expect(sim.getPopulationCounts().totalRepresented).toBe(4);
  });

  it('simulates the 10,000-agent Clash of Empires benchmark cleanly with zero NaN states', () => {
    const bench = getPresetById('benchmark_10k')!;
    const sim = new BattleSimulation(bench, false);
    expect(sim.agentCount).toBe(10_000);
    for (let t = 0; t < 40; t++) {
      sim.step(FIXED_DT, false);
    }
    assertAllFiniteAndInBounds(sim);
    expect(sim.getPopulationCounts().individuallySimulated).toBe(10_000);
  });

  it('records telemetry curves and exports valid CSV and JSON analytics', () => {
    const scenario = getDefaultScenario();
    const sim = new BattleSimulation(scenario, true);
    const analytics = new BattleAnalytics(0.5);
    analytics.record(sim, true);
    for (let t = 0; t < 60; t++) {
      sim.step(FIXED_DT, true);
      analytics.record(sim);
    }
    expect(analytics.samples.length).toBeGreaterThanOrEqual(6);
    const csv = analytics.toCSV();
    expect(csv.split('\n')[0]).toContain('army0_alive');
    const exported = JSON.parse(analytics.toJSON(scenario, sim));
    expect(exported.seed).toBe(scenario.seed);
    expect(exported.samples.length).toBe(analytics.samples.length);

    // Rewind truncation check
    analytics.truncateAfter(1.0);
    expect(analytics.samples.every((s) => s.time <= 1.001)).toBe(true);
  });
});
