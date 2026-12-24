import { createMission, type ScenarioV1 } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import {
  enableV4Maneuver,
  registerBlockedRoute,
  assignEngineerGroup,
  stepEngineers,
  applyPermanentClearedRoutes,
  closeCrossing,
  refreshCrossingGuardState,
  type V4ManeuverState,
} from '../../s3/maneuver/index.js';
import {
  markCrossingDestroyed,
  registerManagedBridge,
  setFormationTrafficPriority,
  stepBidirectionalBridgeArbiter,
} from './arbiter.js';
import {
  createD67BridgeState,
  type D67BridgeConfig,
  type D67BridgeState,
} from './types.js';

export interface D67IntegrationOptions {
  /** Whether the central bridge starts blocked and requires engineer clearance. */
  bridgeStartsBlocked: boolean;
  /** Work ticks required for engineers to clear the central bridge. */
  engineerWorkRequired: number;
  /** Whether to close all fords (used for the failure-case probe). */
  disableAllFords: boolean;
  /** Whether the central bridge is destroyed beyond engineer repair (failure-case probe). */
  bridgeDestroyed: boolean;
  /** Include an engineer formation. */
  includeEngineers: boolean;
  /** Arbiter config overrides. */
  bridgeConfig?: Partial<D67BridgeConfig>;
}

/**
 * Create a live `river_crossing` BattleSimulation scenario with opposing-direction
 * columns meeting at a single-lane central bridge:
 *  - Northbound retreating wounded column (south bank -> north bank, priority 0)
 *  - Northbound supply convoy (south bank -> north bank, priority 1)
 *  - Southbound relief column (north bank -> south bank, priority 2)
 *  - Optional engineer formation stationed at the central bridge approach
 */
export function createD67RiverCrossingScenario(
  seed: number,
  includeEngineers = true,
): ScenarioV1 {
  const s = createMission('gate', { bridge: true });
  s.seed = seed;
  s.terrain.preset = 'river_crossing';
  s.formations = [
    {
      id: 'retreating_wounded_0',
      name: 'Retreating Wounded',
      armyId: 0,
      unitType: 'light_infantry',
      count: 20,
      x: 0,
      z: 24,
      facing: Math.PI,
      stance: 'hold',
      shape: 'column',
      duty: 'reserve',
    },
    {
      id: 'supply_convoy_0',
      name: 'Supply Convoy',
      armyId: 0,
      unitType: 'sword_cohort',
      count: 24,
      x: 2,
      z: 36,
      facing: Math.PI,
      stance: 'hold',
      shape: 'column',
      duty: 'reserve',
    },
    {
      id: 'relief_column_0',
      name: 'Relief Column',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 24,
      x: -1,
      z: -24,
      facing: 0,
      stance: 'hold',
      shape: 'column',
      duty: 'line',
    },
  ];
  if (includeEngineers) {
    s.formations.push({
      id: 'eng_bridge_0',
      name: 'Bridge Engineers',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 16,
      x: 10,
      z: 22,
      facing: Math.PI,
      stance: 'hold',
      shape: 'line',
      duty: 'reserve',
    });
  }
  // Keep a distant enemy observation force so the scenario remains valid without melee wiping the test.
  s.formations.push({
    id: 'enemy_scout_0',
    name: 'Distant Scouts',
    armyId: 1,
    unitType: 'light_infantry',
    count: 12,
    x: 80,
    z: -95,
    facing: 0,
    stance: 'hold',
    shape: 'line',
    duty: 'reserve',
  });
  Object.assign(s.mission!, {
    x: 0,
    z: -62,
    radius: 50,
    sustain: 240,
    seconds: 300,
    orders: [],
  });
  return s;
}

export interface D67LiveHarness {
  sim: BattleSimulation;
  bridge: D67BridgeState;
  maneuver: V4ManeuverState;
  bridgeId: string;
  engineerFormationIdx: number | null;
}

/**
 * Attach D67 bidirectional bridge alternation + V4 S3 maneuver/engineer control
 * to a live BattleSimulation instance.
 */
export function attachD67BridgeHarness(
  sim: BattleSimulation,
  opts: D67IntegrationOptions,
): D67LiveHarness {
  const bridge = createD67BridgeState({
    enabled: opts.bridgeConfig?.enabled ?? true,
    maxHoldTicks: 40,
    minWaveTicks: 12,
    deadlockThresholdTicks: 20,
    permitDurationTicks: 30,
    enableFordDiversion: true,
    singleLaneCapacity: 48,
    ...opts.bridgeConfig,
  });

  const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge') ??
    sim.terrain.crossings.find((c) => c.isBridge) ??
    sim.terrain.crossings[0];
  const bridgeId = central.id;

  // Strict no-op control: do NOT touch sim.v4Maneuver or any formation state when disabled.
  if (!bridge.config.enabled) {
    const dummyManeuver = createD67BridgeDummyManeuver(opts.engineerWorkRequired);
    for (const f of sim.formations) {
      if (f.id === 'retreating_wounded_0' || f.id === 'supply_convoy_0') {
        bridge.originSide[f.index] = 1;
        bridge.targetZ[f.index] = central.z - (sim.terrain.riverHalfWidth + 28);
      } else if (f.id === 'relief_column_0') {
        bridge.originSide[f.index] = -1;
        bridge.targetZ[f.index] = central.z + (sim.terrain.riverHalfWidth + 28);
      }
    }
    return { sim, bridge, maneuver: dummyManeuver, bridgeId, engineerFormationIdx: null };
  }

  const maneuver = enableV4Maneuver(sim, {
    enabled: true,
    enforceGuard: true,
    defaultCrossingCapacity: bridge.config.singleLaneCapacity,
    defaultEngineerWorkRequired: opts.engineerWorkRequired,
    engineerWorkRadius: 42,
    engineerThreatRadius: 72,
    engineerInterruptRadius: 20,
    underThreatWorkMultiplier: 0.5,
  });

  registerManagedBridge(bridge, bridgeId, maneuver);

  const halfRiver = sim.terrain.riverHalfWidth;
  // Set explicit traffic priorities, opposing initial goals & bank-relative positions.
  for (const f of sim.formations) {
    if (f.id === 'retreating_wounded_0') {
      setFormationTrafficPriority(bridge, f.index, 'retreating_wounded');
      bridge.originSide[f.index] = 1;
      bridge.targetZ[f.index] = central.z - (halfRiver + 28);
      moveFormationAgents(sim, f.index, central.x, central.z + halfRiver + 12);
      f.movement.goalX = central.x;
      f.movement.goalZ = bridge.targetZ[f.index];
    } else if (f.id === 'supply_convoy_0') {
      setFormationTrafficPriority(bridge, f.index, 'convoy');
      bridge.originSide[f.index] = 1;
      bridge.targetZ[f.index] = central.z - (halfRiver + 28);
      moveFormationAgents(sim, f.index, central.x + 2, central.z + halfRiver + 24);
      f.movement.goalX = central.x;
      f.movement.goalZ = bridge.targetZ[f.index];
    } else if (f.id === 'relief_column_0') {
      setFormationTrafficPriority(bridge, f.index, 'relief_column');
      bridge.originSide[f.index] = -1;
      bridge.targetZ[f.index] = central.z + (halfRiver + 28);
      moveFormationAgents(sim, f.index, central.x - 1, central.z - (halfRiver + 12));
      f.movement.goalX = central.x;
      f.movement.goalZ = bridge.targetZ[f.index];
    } else if (f.id === 'eng_bridge_0' && opts.includeEngineers) {
      moveFormationAgents(sim, f.index, central.x + 9, central.z + halfRiver + 9);
    }
  }

  const engIdx = sim.formations.findIndex((f) => f.id === 'eng_bridge_0');
  const engineerFormationIdx = engIdx >= 0 && opts.includeEngineers ? engIdx : null;

  if (opts.disableAllFords) {
    for (const c of sim.terrain.crossings) {
      if (c.id !== bridgeId) {
        closeCrossing(maneuver, c.id);
        markCrossingDestroyed(bridge, c.id);
      }
    }
  }

  if (opts.bridgeDestroyed) {
    closeCrossing(maneuver, bridgeId);
    markCrossingDestroyed(bridge, bridgeId);
  } else if (opts.bridgeStartsBlocked) {
    registerBlockedRoute(maneuver, bridgeId, opts.engineerWorkRequired, engineerFormationIdx);
    if (engineerFormationIdx !== null) {
      assignEngineerGroup(maneuver, bridgeId, engineerFormationIdx);
    }
  }

  return { sim, bridge, maneuver, bridgeId, engineerFormationIdx };
}

function createD67BridgeDummyManeuver(engineerWorkRequired: number): V4ManeuverState {
  return {
    config: {
      enabled: false,
      enforceGuard: false,
      mouthBuffer: 4,
      mouthLateralSlack: 2.5,
      defaultCrossingCapacity: 48,
      defaultEngineerWorkRequired: engineerWorkRequired,
      engineerWorkRadius: 42,
      engineerThreatRadius: 72,
      engineerInterruptRadius: 20,
      underThreatWorkMultiplier: 0.5,
      stragglerDistance: 14,
      crushDistanceThreshold: 0.52,
      abandonmentDistance: 24,
      mountedTurnRadius: 8,
      mountedRearClearance: 10,
    },
    closedCrossings: [],
    permanentlyClearedCrossings: [],
    crossingCapacities: {},
    permits: {},
    occupancy: {},
    obstacles: {},
    guardEvents: [],
    engineerEvents: [],
    metrics: {
      stragglers: 0,
      peakStragglers: 0,
      crushOverlaps: 0,
      peakCrushOverlaps: 0,
      abandonments: 0,
      peakAbandonments: 0,
      accidentalCrossings: 0,
      crossingViolations: 0,
      guardedBlocks: 0,
      safeMouthReleases: 0,
      staleQueueEntries: 0,
      staleQueuesPurged: 0,
      staleQueueTicks: 0,
      cohesionMeanSlotErr: 0,
      mountedClearanceViolations: 0,
      peakMountedClearanceViolations: 0,
    },
    lastStepTick: -1,
  };
}

/**
 * Deterministic helper to reposition a formation and all its alive agents.
 */
export function moveFormationAgents(
  sim: BattleSimulation,
  formationIdx: number,
  targetX: number,
  targetZ: number,
  vx = 0,
  vz = 0,
): void {
  const f = sim.formations[formationIdx];
  if (!f || !f.aliveCount) return;
  const cols = Math.max(1, Math.min(6, Math.ceil(Math.sqrt(f.initialCount))));
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    const local = i - f.startAgentIdx;
    const col = local % cols;
    const row = Math.floor(local / cols);
    sim.kinematicsA[i * 4] = targetX + (col - (cols - 1) * 0.5) * 1.1;
    sim.kinematicsA[i * 4 + 1] = targetZ + (row - 1.5) * 1.0;
    sim.kinematicsA[i * 4 + 2] = vx;
    sim.kinematicsA[i * 4 + 3] = vz;
  }
  f.centroidX = targetX;
  f.centroidZ = targetZ;
  f.anchorX = targetX;
  f.anchorZ = targetZ;
}

/**
 * Step a live D67 harness for one tick:
 *  - Advances engineers (`v4/s3/maneuver/engineers.ts`)
 *  - Runs the bidirectional bridge alternation arbiter
 *  - Drives each traffic formation smoothly toward its arbiter-assigned goal
 *    (crossing active bridge, holding outside mouth, or traversing diverted ford)
 *  - Steps the underlying BattleSimulation
 */
export function stepD67HarnessTick(harness: D67LiveHarness, maxStepSpeed = 1.15): void {
  const { sim, bridge, maneuver, bridgeId } = harness;

  if (!bridge.config.enabled) {
    // No-op control: only run base BattleSimulation step.
    sim.step();
    return;
  }

  const prevClearedCount = maneuver.engineerEvents.length;
  applyPermanentClearedRoutes(sim, maneuver);
  stepEngineers(sim, maneuver);
  if (maneuver.engineerEvents.length > prevClearedCount) {
    bridge.metrics.engineerClearanceEvents += maneuver.engineerEvents.length - prevClearedCount;
  }

  stepBidirectionalBridgeArbiter(sim, bridge, maneuver);
  refreshCrossingGuardState(sim, maneuver);

  // Move traffic formations toward their arbiter-assigned goal (without forcing into closed crossings).
  const closedSet = new Set(maneuver.closedCrossings);
  const central = sim.terrain.crossings.find((c) => c.id === bridgeId);
  for (const [idxStr, entry] of Object.entries(bridge.entries)) {
    const fIdx = Number(idxStr);
    const f = sim.formations[fIdx];
    if (!f || !f.aliveCount || entry.crossed) continue;
    if (fIdx === harness.engineerFormationIdx) continue;

    const gx = f.movement.goalX;
    const gz = f.movement.goalZ;
    const dx = gx - f.centroidX;
    const dz = gz - f.centroidZ;
    const d = Math.hypot(dx, dz);
    if (d < 0.25) continue;

    const step = Math.min(maxStepSpeed, d);
    let nx = f.centroidX + (dx / d) * step;
    let nz = f.centroidZ + (dz / d) * step;

    // Hard boundary check: if crossing is closed and we aren't diverted, clamp outside mouth.
    if (central && !entry.divertedToCrossingId && closedSet.has(bridgeId)) {
      const mouthHalfZ = sim.terrain.riverHalfWidth + maneuver.config.mouthBuffer + 0.5;
      if (Math.abs(nz - central.z) < mouthHalfZ && Math.abs(nx - central.x) < central.width * 0.5 + 3) {
        const side = Math.sign(f.centroidZ - central.z) || 1;
        nz = central.z + side * (mouthHalfZ + 0.25);
        bridge.metrics.guardedBlocks++;
      }
    }

    moveFormationAgents(sim, fIdx, nx, nz, (dx / d) * 1.2, (dz / d) * 1.2);
  }

  sim.step();
}

/**
 * Uncoordinated "before" baseline step for benchmarking:
 * Opposing columns drive straight head-on at the central bridge with NO wave arbiter,
 * NO ford diversion, and NO engineer repair coordination. When both opposing columns
 * enter the single-lane bridge mouth simultaneously, they jam into a head-on deadlock.
 */
export function stepUncoordinatedBaselineTick(
  sim: BattleSimulation,
  bridge: D67BridgeState,
  maneuver: V4ManeuverState,
  bridgeId: string,
  state: {
    deadlocked: boolean;
    deadlockTicks: number;
    crossed: Set<number>;
    opposingConflicts: number;
    maxStallTicks: number;
    blockedHits: number;
  },
): void {
  const central = sim.terrain.crossings.find((c) => c.id === bridgeId);
  if (!central) {
    sim.step();
    return;
  }

  const closedSet = new Set(maneuver.closedCrossings);
  const mouthHalfZ = sim.terrain.riverHalfWidth + 4;
  let northInMouth = 0;
  let southInMouth = 0;

  for (const f of sim.formations) {
    if (f.id === 'eng_bridge_0' || f.id === 'enemy_scout_0' || !f.aliveCount) continue;
    if (state.crossed.has(f.index)) continue;

    const dir = bridge.targetZ[f.index] < central.z ? 'northbound' : 'southbound';
    const inMouth =
      Math.abs(f.centroidZ - central.z) <= mouthHalfZ &&
      Math.abs(f.centroidX - central.x) <= central.width * 0.5 + 3;
    if (inMouth) {
      if (dir === 'northbound') northInMouth++;
      else southInMouth++;
    }
  }

  if (northInMouth > 0 && southInMouth > 0) {
    state.opposingConflicts++;
    state.deadlocked = true;
    state.deadlockTicks++;
    if (state.deadlockTicks > state.maxStallTicks) {
      state.maxStallTicks = state.deadlockTicks;
    }
  }

  for (const f of sim.formations) {
    if (f.id === 'eng_bridge_0' || f.id === 'enemy_scout_0' || !f.aliveCount) continue;
    if (state.crossed.has(f.index)) continue;
    if (state.deadlocked) continue; // Jammed head-on on single-lane deck.

    const targetZ = bridge.targetZ[f.index];
    const dir = targetZ < central.z ? 'northbound' : 'southbound';
    const dz = targetZ - f.centroidZ;
    const dx = central.x - f.centroidX;
    const d = Math.hypot(dx, dz);
    if (d < 1.0 || (dir === 'northbound' && f.centroidZ < central.z - sim.terrain.riverHalfWidth - 6) || (dir === 'southbound' && f.centroidZ > central.z + sim.terrain.riverHalfWidth + 6)) {
      state.crossed.add(f.index);
      continue;
    }
    const step = Math.min(1.05, d);
    const nx = f.centroidX + (dx / d) * step;
    const nz = f.centroidZ + (dz / d) * step;
    if (closedSet.has(bridgeId) && Math.abs(nz - central.z) < mouthHalfZ) {
      state.blockedHits++;
      continue;
    }
    moveFormationAgents(sim, f.index, nx, nz, (dx / d) * 1.1, (dz / d) * 1.1);
  }

  sim.step();
}
