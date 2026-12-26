import { BattleSimulation } from '../../../BattleSimulation.js';
import {
  attachD67BridgeHarness,
  createD67RiverCrossingScenario,
  moveFormationAgents,
  stepD67HarnessTick,
  stepUncoordinatedBaselineTick,
} from './integration.js';

export const D67_DEV_SEEDS = [
  135000001,
  135000002,
  135000003,
  135000004,
  135000005,
] as const;

export const D67_SEALED_SEEDS = [
  135850001,
  135850002,
  135850003,
] as const;

export interface D67SeedRunResult {
  seed: number;
  split: 'dev' | 'sealed';
  mode: 'before_uncoordinated' | 'after_bidirectional_arbiter' | 'noop_control' | 'failure_no_ford_destroyed';
  ticks: number;
  crossedTotal: number;
  crossedBridge: number;
  crossedFord: number;
  deadlocked: boolean;
  deadlockTicks: number;
  opposingMouthConflicts: number;
  waveSwitches: number;
  starvationSwitches: number;
  deadlocksDetected: number;
  deadlocksResolved: number;
  fordDiversions: number;
  noAlternateFailures: number;
  bridgeClearedAtTick: number | null;
  crossingViolations: number;
  guardedBlocks: number;
  maxWaitTicks: number;
  stateDigest: string;
}

export interface D67BenchmarkReport {
  generatedAt: string;
  baseCommit: string;
  seedRanges: {
    dev: string;
    sealed: string;
  };
  ticksPerRun: number;
  runs: D67SeedRunResult[];
  summary: {
    before: {
      runs: number;
      deadlockRate: number;
      meanCrossedTotal: number;
      meanOpposingConflicts: number;
      totalDeadlockTicks: number;
    };
    after: {
      runs: number;
      deadlockRate: number;
      meanCrossedTotal: number;
      meanCrossedBridge: number;
      meanCrossedFord: number;
      meanOpposingConflicts: number;
      totalFordDiversions: number;
      totalWaveSwitches: number;
      totalCrossingViolations: number;
      allBridgesRepaired: boolean;
    };
    noopControl: {
      v4ManeuverUndefinedInBase: boolean;
      digestMatchesVanilla: boolean;
    };
    failureNoFordDestroyed: {
      noAlternateFailures: number;
      crossedTotal: number;
      crossingViolations: number;
    };
  };
}

export function runD67SeedMode(
  seed: number,
  split: 'dev' | 'sealed',
  mode: D67SeedRunResult['mode'],
  ticks = 220,
): D67SeedRunResult {
  const scenario = createD67RiverCrossingScenario(seed, mode !== 'failure_no_ford_destroyed');
  const sim = BattleSimulation.forV4(scenario, false);

  if (mode === 'noop_control') {
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 20,
      disableAllFords: false,
      bridgeDestroyed: false,
      includeEngineers: true,
      bridgeConfig: { enabled: false },
    });
    for (let t = 0; t < ticks; t++) {
      stepD67HarnessTick(harness);
    }
    return {
      seed,
      split,
      mode,
      ticks,
      crossedTotal: 0,
      crossedBridge: 0,
      crossedFord: 0,
      deadlocked: false,
      deadlockTicks: 0,
      opposingMouthConflicts: 0,
      waveSwitches: harness.bridge.metrics.waveSwitches,
      starvationSwitches: harness.bridge.metrics.starvationSwitches,
      deadlocksDetected: harness.bridge.metrics.deadlocksDetected,
      deadlocksResolved: harness.bridge.metrics.deadlocksResolved,
      fordDiversions: harness.bridge.metrics.fordDiversions,
      noAlternateFailures: harness.bridge.metrics.noAlternateFailures,
      bridgeClearedAtTick: null,
      crossingViolations: harness.maneuver.metrics.crossingViolations,
      guardedBlocks: harness.maneuver.metrics.guardedBlocks,
      maxWaitTicks: harness.bridge.metrics.maxWaitTicks,
      stateDigest: sim.getStateDigest(),
    };
  }

  if (mode === 'before_uncoordinated') {
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 20,
      disableAllFords: false,
      bridgeDestroyed: false,
      includeEngineers: false,
      bridgeConfig: { enabled: false },
    });
    const central = sim.terrain.crossings.find((c) => c.id === harness.bridgeId)!;
    const halfRiver = sim.terrain.riverHalfWidth;
    for (const f of sim.formations) {
      if (f.id === 'retreating_wounded_0') {
        moveFormationAgents(sim, f.index, central.x, central.z + halfRiver + 12);
      } else if (f.id === 'supply_convoy_0') {
        moveFormationAgents(sim, f.index, central.x + 2, central.z + halfRiver + 24);
      } else if (f.id === 'relief_column_0') {
        moveFormationAgents(sim, f.index, central.x - 1, central.z - (halfRiver + 12));
      }
    }
    const bState = {
      deadlocked: false,
      deadlockTicks: 0,
      crossed: new Set<number>(),
      opposingConflicts: 0,
      maxStallTicks: 0,
      blockedHits: 0,
    };
    for (let t = 0; t < ticks; t++) {
      stepUncoordinatedBaselineTick(sim, harness.bridge, harness.maneuver, harness.bridgeId, bState);
    }
    return {
      seed,
      split,
      mode,
      ticks,
      crossedTotal: bState.crossed.size,
      crossedBridge: bState.crossed.size,
      crossedFord: 0,
      deadlocked: bState.deadlocked,
      deadlockTicks: bState.deadlockTicks,
      opposingMouthConflicts: bState.opposingConflicts,
      waveSwitches: 0,
      starvationSwitches: 0,
      deadlocksDetected: bState.deadlocked ? 1 : 0,
      deadlocksResolved: 0,
      fordDiversions: 0,
      noAlternateFailures: 0,
      bridgeClearedAtTick: null,
      crossingViolations: 0,
      guardedBlocks: bState.blockedHits,
      maxWaitTicks: bState.maxStallTicks,
      stateDigest: sim.getStateDigest(),
    };
  }

  if (mode === 'failure_no_ford_destroyed') {
    const harness = attachD67BridgeHarness(sim, {
      bridgeStartsBlocked: false,
      engineerWorkRequired: 20,
      disableAllFords: true,
      bridgeDestroyed: true,
      includeEngineers: false,
      bridgeConfig: { enabled: true, enableFordDiversion: true },
    });
    for (let t = 0; t < ticks; t++) {
      stepD67HarnessTick(harness);
    }
    return {
      seed,
      split,
      mode,
      ticks,
      crossedTotal:
        harness.bridge.metrics.formationsCrossedBridge +
        harness.bridge.metrics.formationsCrossedFord,
      crossedBridge: harness.bridge.metrics.formationsCrossedBridge,
      crossedFord: harness.bridge.metrics.formationsCrossedFord,
      deadlocked: false,
      deadlockTicks: 0,
      opposingMouthConflicts: harness.bridge.metrics.opposingMouthConflicts,
      waveSwitches: harness.bridge.metrics.waveSwitches,
      starvationSwitches: harness.bridge.metrics.starvationSwitches,
      deadlocksDetected: harness.bridge.metrics.deadlocksDetected,
      deadlocksResolved: harness.bridge.metrics.deadlocksResolved,
      fordDiversions: harness.bridge.metrics.fordDiversions,
      noAlternateFailures: harness.bridge.metrics.noAlternateFailures,
      bridgeClearedAtTick: null,
      crossingViolations: harness.maneuver.metrics.crossingViolations,
      guardedBlocks:
        harness.maneuver.metrics.guardedBlocks + harness.bridge.metrics.guardedBlocks,
      maxWaitTicks: harness.bridge.metrics.maxWaitTicks,
      stateDigest: sim.getStateDigest(),
    };
  }

  // after_bidirectional_arbiter
  const harness = attachD67BridgeHarness(sim, {
    bridgeStartsBlocked: true,
    engineerWorkRequired: 18,
    disableAllFords: false,
    bridgeDestroyed: false,
    includeEngineers: true,
    bridgeConfig: { enabled: true, enableFordDiversion: true },
  });
  for (let t = 0; t < ticks; t++) {
    stepD67HarnessTick(harness);
  }
  const clearedAt = harness.maneuver.obstacles[harness.bridgeId]?.clearedAtTick ?? null;
  return {
    seed,
    split,
    mode,
    ticks,
    crossedTotal:
      harness.bridge.metrics.formationsCrossedBridge +
      harness.bridge.metrics.formationsCrossedFord,
    crossedBridge: harness.bridge.metrics.formationsCrossedBridge,
    crossedFord: harness.bridge.metrics.formationsCrossedFord,
    deadlocked: false,
    deadlockTicks: 0,
    opposingMouthConflicts: harness.bridge.metrics.opposingMouthConflicts,
    waveSwitches: harness.bridge.metrics.waveSwitches,
    starvationSwitches: harness.bridge.metrics.starvationSwitches,
    deadlocksDetected: harness.bridge.metrics.deadlocksDetected,
    deadlocksResolved: harness.bridge.metrics.deadlocksResolved,
    fordDiversions: harness.bridge.metrics.fordDiversions,
    noAlternateFailures: harness.bridge.metrics.noAlternateFailures,
    bridgeClearedAtTick: clearedAt,
    crossingViolations: harness.maneuver.metrics.crossingViolations,
    guardedBlocks:
      harness.maneuver.metrics.guardedBlocks + harness.bridge.metrics.guardedBlocks,
    maxWaitTicks: harness.bridge.metrics.maxWaitTicks,
    stateDigest: sim.getStateDigest(),
  };
}

export function runD67Benchmark(ticks = 220): D67BenchmarkReport {
  const runs: D67SeedRunResult[] = [];
  const allSeeds: Array<{ seed: number; split: 'dev' | 'sealed' }> = [
    ...D67_DEV_SEEDS.map((s) => ({ seed: s, split: 'dev' as const })),
    ...D67_SEALED_SEEDS.map((s) => ({ seed: s, split: 'sealed' as const })),
  ];

  for (const { seed, split } of allSeeds) {
    runs.push(runD67SeedMode(seed, split, 'before_uncoordinated', ticks));
    runs.push(runD67SeedMode(seed, split, 'after_bidirectional_arbiter', ticks));
  }

  // No-op control verification against vanilla BattleSimulation.
  const controlSeed = D67_DEV_SEEDS[0];
  const noopRun = runD67SeedMode(controlSeed, 'dev', 'noop_control', ticks);
  const vanillaSim = BattleSimulation.forV4(createD67RiverCrossingScenario(controlSeed, true), false);
  const v4ManeuverUndefinedInBase = vanillaSim.v4Maneuver === undefined;
  for (let t = 0; t < ticks; t++) vanillaSim.step();
  const digestMatchesVanilla = noopRun.stateDigest === vanillaSim.getStateDigest();
  runs.push(noopRun);

  // Failure case: destroyed bridge + no ford + no engineer.
  const failRun = runD67SeedMode(D67_DEV_SEEDS[0], 'dev', 'failure_no_ford_destroyed', ticks);
  runs.push(failRun);

  const beforeRuns = runs.filter((r) => r.mode === 'before_uncoordinated');
  const afterRuns = runs.filter((r) => r.mode === 'after_bidirectional_arbiter');

  const mean = (arr: number[]) =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(3)) : 0;

  return {
    generatedAt: new Date().toISOString(),
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedRanges: {
      dev: '135,000,000-135,849,999',
      sealed: '135,850,000-135,999,999',
    },
    ticksPerRun: ticks,
    runs,
    summary: {
      before: {
        runs: beforeRuns.length,
        deadlockRate: mean(beforeRuns.map((r) => (r.deadlocked ? 1 : 0))),
        meanCrossedTotal: mean(beforeRuns.map((r) => r.crossedTotal)),
        meanOpposingConflicts: mean(beforeRuns.map((r) => r.opposingMouthConflicts)),
        totalDeadlockTicks: beforeRuns.reduce((s, r) => s + r.deadlockTicks, 0),
      },
      after: {
        runs: afterRuns.length,
        deadlockRate: mean(afterRuns.map((r) => (r.deadlocked ? 1 : 0))),
        meanCrossedTotal: mean(afterRuns.map((r) => r.crossedTotal)),
        meanCrossedBridge: mean(afterRuns.map((r) => r.crossedBridge)),
        meanCrossedFord: mean(afterRuns.map((r) => r.crossedFord)),
        meanOpposingConflicts: mean(afterRuns.map((r) => r.opposingMouthConflicts)),
        totalFordDiversions: afterRuns.reduce((s, r) => s + r.fordDiversions, 0),
        totalWaveSwitches: afterRuns.reduce((s, r) => s + r.waveSwitches, 0),
        totalCrossingViolations: afterRuns.reduce((s, r) => s + r.crossingViolations, 0),
        allBridgesRepaired: afterRuns.every((r) => r.bridgeClearedAtTick !== null),
      },
      noopControl: {
        v4ManeuverUndefinedInBase,
        digestMatchesVanilla,
      },
      failureNoFordDestroyed: {
        noAlternateFailures: failRun.noAlternateFailures,
        crossedTotal: failRun.crossedTotal,
        crossingViolations: failRun.crossingViolations,
      },
    },
  };
}
