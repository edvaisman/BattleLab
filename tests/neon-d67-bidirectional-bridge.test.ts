import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  D67_DEV_SEEDS,
  D67_SEALED_SEEDS,
  attachD67BridgeHarness,
  createD67BridgeState,
  createD67RiverCrossingScenario,
  moveFormationAgents,
  runD67Benchmark,
  setFormationTrafficPriority,
  stepBidirectionalBridgeArbiter,
  stepD67HarnessTick,
} from '../packages/simulation-core/src/v4/ch5/d67_bidirectional_bridge/index.js';

describe('Neon Delivery 67 — Bidirectional Bridge Alternation & Live Engineer Integration', () => {
  it('stays strictly no-op when disabled and matches vanilla BattleSimulation digest', () => {
    const seed = D67_DEV_SEEDS[0];
    const vanilla = new BattleSimulation(createD67RiverCrossingScenario(seed, true), false);
    const controlled = new BattleSimulation(createD67RiverCrossingScenario(seed, true), false);
    const harness = attachD67BridgeHarness(controlled, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 18,
      disableAllFords: false,
      bridgeDestroyed: false,
      includeEngineers: true,
      bridgeConfig: { enabled: false },
    });

    expect(vanilla.v4Maneuver).toBeUndefined();
    for (let t = 0; t < 40; t++) {
      vanilla.step();
      stepD67HarnessTick(harness);
    }

    expect(controlled.getStateDigest()).toBe(vanilla.getStateDigest());
    expect(harness.bridge.metrics.waveSwitches).toBe(0);
    expect(harness.bridge.metrics.fordDiversions).toBe(0);
  });

  it('grants priority wave to retreating wounded over advancing relief column', () => {
    const seed = D67_DEV_SEEDS[1];
    const sim = new BattleSimulation(createD67RiverCrossingScenario(seed, false), false);
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 18,
      disableAllFords: true, // Isolate bridge priority wave behavior
      bridgeDestroyed: false,
      includeEngineers: false,
      bridgeConfig: { enabled: true, enableFordDiversion: false },
    });

    stepBidirectionalBridgeArbiter(sim, harness.bridge, harness.maneuver);
    const wave = harness.bridge.waves[harness.bridgeId];
    expect(wave).toBeDefined();
    expect(wave.activeDirection).toBe('northbound');
    expect(harness.bridge.metrics.priorityGrants).toBeGreaterThanOrEqual(1);
    expect(harness.bridge.metrics.opposingMouthConflicts).toBe(0);
  });

  it('prevents starvation via maxHoldTicks when opposing column keeps waiting', () => {
    const seed = D67_DEV_SEEDS[2];
    const sim = new BattleSimulation(createD67RiverCrossingScenario(seed, false), false);
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 18,
      disableAllFords: true,
      bridgeDestroyed: false,
      includeEngineers: false,
      bridgeConfig: {
        enabled: true,
        maxHoldTicks: 10,
        minWaveTicks: 4,
        deadlockThresholdTicks: 99,
        enableFordDiversion: false,
      },
    });

    const central = sim.terrain.crossings.find((c) => c.id === harness.bridgeId)!;
    // Keep both columns stationary inside approach zone to simulate continuous opposing demand.
    for (let t = 0; t < 18; t++) {
      sim.tick = t;
      moveFormationAgents(sim, 0, central.x, central.z + 22);
      moveFormationAgents(sim, 1, central.x + 2, central.z + 32);
      moveFormationAgents(sim, 2, central.x - 1, central.z - 22);
      stepBidirectionalBridgeArbiter(sim, harness.bridge, harness.maneuver);
    }

    expect(harness.bridge.metrics.starvationSwitches).toBeGreaterThanOrEqual(1);
    expect(harness.bridge.metrics.waveSwitches).toBeGreaterThanOrEqual(1);
  });

  it('detects and resolves head-on deadlocks deterministically', () => {
    const seed = D67_DEV_SEEDS[3];
    const sim = new BattleSimulation(createD67RiverCrossingScenario(seed, false), false);
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 18,
      disableAllFords: true,
      bridgeDestroyed: false,
      includeEngineers: false,
      bridgeConfig: {
        enabled: true,
        maxHoldTicks: 100,
        minWaveTicks: 4,
        deadlockThresholdTicks: 8,
        enableFordDiversion: false,
      },
    });

    const central = sim.terrain.crossings.find((c) => c.id === harness.bridgeId)!;
    for (let t = 0; t < 16; t++) {
      sim.tick = t;
      moveFormationAgents(sim, 0, central.x, central.z + 22);
      moveFormationAgents(sim, 1, central.x + 2, central.z + 32);
      moveFormationAgents(sim, 2, central.x - 1, central.z - 22);
      stepBidirectionalBridgeArbiter(sim, harness.bridge, harness.maneuver);
    }

    expect(harness.bridge.metrics.deadlocksDetected).toBeGreaterThanOrEqual(1);
    expect(harness.bridge.metrics.deadlocksResolved).toBe(harness.bridge.metrics.deadlocksDetected);
  });

  it('automatically diverts lower-priority traffic to open ford when bridge is contested', () => {
    const seed = D67_DEV_SEEDS[4];
    const sim = new BattleSimulation(createD67RiverCrossingScenario(seed, false), false);
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 18,
      disableAllFords: false,
      bridgeDestroyed: false,
      includeEngineers: false,
      bridgeConfig: { enabled: true, enableFordDiversion: true, minWaveTicks: 10 },
    });

    // Ensure relief column is lower priority than northbound wounded.
    setFormationTrafficPriority(harness.bridge, 2, 'relief_column');
    for (let t = 0; t < 40; t++) {
      stepD67HarnessTick(harness);
    }

    expect(harness.bridge.metrics.fordDiversions).toBeGreaterThanOrEqual(1);
    const reliefEntry = harness.bridge.entries[2];
    expect(reliefEntry.divertedToCrossingId).not.toBeNull();
    expect(reliefEntry.divertedToCrossingId).not.toBe(harness.bridgeId);
  });

  it('integrates live BattleSimulation river_crossing with v4/s3/maneuver/engineers.ts', () => {
    const seed = D67_SEALED_SEEDS[0];
    const sim = new BattleSimulation(createD67RiverCrossingScenario(seed, true), false);
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: true,
      engineerWorkRequired: 18,
      disableAllFords: false,
      bridgeDestroyed: false,
      includeEngineers: true,
      bridgeConfig: { enabled: true, enableFordDiversion: true },
    });

    expect(harness.maneuver.closedCrossings).toContain(harness.bridgeId);
    for (let t = 0; t < 260; t++) {
      stepD67HarnessTick(harness);
    }

    const obstacle = harness.maneuver.obstacles[harness.bridgeId];
    expect(obstacle.status).toBe('cleared');
    expect(obstacle.permanentlyUsable).toBe(true);
    expect(obstacle.clearedAtTick).not.toBeNull();
    expect(harness.maneuver.permanentlyClearedCrossings).toContain(harness.bridgeId);
    expect(harness.maneuver.closedCrossings).not.toContain(harness.bridgeId);
    expect(harness.maneuver.metrics.crossingViolations).toBe(0);
    expect(
      harness.bridge.metrics.formationsCrossedBridge + harness.bridge.metrics.formationsCrossedFord,
    ).toBe(3);
  });

  it('handles failure case cleanly (destroyed bridge + no ford + no engineer)', () => {
    const seed = D67_SEALED_SEEDS[1];
    const sim = new BattleSimulation(createD67RiverCrossingScenario(seed, false), false);
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 18,
      disableAllFords: true,
      bridgeDestroyed: true,
      includeEngineers: false,
      bridgeConfig: { enabled: true, enableFordDiversion: true },
    });

    for (let t = 0; t < 80; t++) {
      stepD67HarnessTick(harness);
    }

    expect(harness.bridge.metrics.noAlternateFailures).toBe(3);
    expect(
      harness.bridge.metrics.formationsCrossedBridge + harness.bridge.metrics.formationsCrossedFord,
    ).toBe(0);
    expect(harness.maneuver.metrics.crossingViolations).toBe(0);
    expect(harness.bridge.metrics.guardedBlocks).toBeGreaterThan(0);
  });

  it('benchmarks before vs after across 5 dev + 3 sealed 135M seeds reproducibly', () => {
    const report = runD67Benchmark(200);
    expect(report.summary.before.runs).toBe(8);
    expect(report.summary.after.runs).toBe(8);
    expect(report.summary.before.deadlockRate).toBe(1);
    expect(report.summary.after.deadlockRate).toBe(0);
    expect(report.summary.after.meanCrossedTotal).toBeGreaterThan(
      report.summary.before.meanCrossedTotal,
    );
    expect(report.summary.after.totalCrossingViolations).toBe(0);
    expect(report.summary.after.allBridgesRepaired).toBe(true);
    expect(report.summary.noopControl.v4ManeuverUndefinedInBase).toBe(true);
    expect(report.summary.noopControl.digestMatchesVanilla).toBe(true);
    expect(report.summary.failureNoFordDestroyed.noAlternateFailures).toBeGreaterThanOrEqual(1);
    expect(report.summary.failureNoFordDestroyed.crossingViolations).toBe(0);

    // Confirm seeds are strictly inside 135M ranges.
    for (const s of D67_DEV_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(135_000_000);
      expect(s).toBeLessThanOrEqual(135_849_999);
    }
    for (const s of D67_SEALED_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(135_850_000);
      expect(s).toBeLessThanOrEqual(135_999_999);
    }

    // Confirm state helper sanity.
    const empty = createD67BridgeState();
    expect(empty.config.enabled).toBe(false);
  }, 60000);
});
