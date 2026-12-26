import type { CrossingPoint } from '@battlelab/terrain';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../../../types.js';
import {
  grantCrossingPermit,
  isInsideCrossingMouth,
  revokeCrossingPermit,
  setCrossingCapacity,
} from '../../s3/maneuver/crossingGuard.js';
import type { V4ManeuverState } from '../../s3/maneuver/types.js';
import {
  TRAFFIC_PRIORITY_RANK,
  type CrossingDirection,
  type D67BridgeState,
  type D67BridgeWaveState,
  type D67Event,
  type D67TrafficEntry,
  type TrafficPriorityClass,
} from './types.js';

const MAX_EVENTS = 512;

function recordEvent(state: D67BridgeState, evt: D67Event): void {
  if (!state.config.recordEvents) return;
  if (state.events.length < MAX_EVENTS) {
    state.events.push(evt);
  }
}

export function getOrCreateWave(state: D67BridgeState, crossingId: string): D67BridgeWaveState {
  let wave = state.waves[crossingId];
  if (!wave) {
    wave = {
      crossingId,
      activeDirection: null,
      waveStartedTick: 0,
      lastProgressTick: 0,
      stallTicks: 0,
      lastNorthCount: 0,
      lastSouthCount: 0,
      lastOccupiedCount: 0,
      opposingWaitTicks: 0,
      blockedForRepair: false,
      waitingNorth: [],
      waitingSouth: [],
      activeCrossingFormations: [],
    };
    state.waves[crossingId] = wave;
  }
  return wave;
}

export function setFormationTrafficPriority(
  state: D67BridgeState,
  formationIdx: number,
  priority: TrafficPriorityClass,
): void {
  state.priorityOverrides[formationIdx] = priority;
}

export function inferTrafficPriority(
  state: D67BridgeState,
  f: Group,
): TrafficPriorityClass {
  const override = state.priorityOverrides[f.index];
  if (override) return override;
  if (f.isRouting) return 'retreating_wounded';
  const idLower = f.id.toLowerCase();
  if (idLower.includes('wounded') || idLower.includes('retreat') || idLower.includes('med')) {
    return 'retreating_wounded';
  }
  if (idLower.includes('convoy') || idLower.includes('supply') || idLower.includes('wagon')) {
    return 'convoy';
  }
  if (idLower.includes('relief') || idLower.includes('reinforce') || idLower.includes('vanguard')) {
    return 'relief_column';
  }
  return 'standard';
}

export function getFormationDirection(
  state: D67BridgeState,
  f: Group,
  crossing: CrossingPoint,
): CrossingDirection | null {
  const targetZ = state.targetZ[f.index] ?? f.movement.goalZ;
  if (!Number.isFinite(targetZ)) return null;
  if (targetZ < crossing.z - 2) return 'northbound';
  if (targetZ > crossing.z + 2) return 'southbound';
  return null;
}

export function registerManagedBridge(
  state: D67BridgeState,
  crossingId: string,
  maneuver?: V4ManeuverState,
): void {
  if (!state.managedBridgeIds.includes(crossingId)) {
    state.managedBridgeIds.push(crossingId);
  }
  getOrCreateWave(state, crossingId);
  if (maneuver) {
    setCrossingCapacity(maneuver, crossingId, state.config.singleLaneCapacity);
  }
}

export function markCrossingDestroyed(state: D67BridgeState, crossingId: string): void {
  if (!state.destroyedCrossings.includes(crossingId)) {
    state.destroyedCrossings.push(crossingId);
  }
}

export function isCrossingUsable(
  sim: BattleSimulation,
  state: D67BridgeState,
  crossing: CrossingPoint,
  maneuver?: V4ManeuverState,
): boolean {
  if (state.destroyedCrossings.includes(crossing.id)) return false;
  if (maneuver && maneuver.closedCrossings.includes(crossing.id)) return false;
  if (sim.v4Movement && sim.v4Movement.damagedCrossings.includes(crossing.id)) return false;
  return true;
}

/**
 * Find the best open alternate ford (or secondary crossing) for diversion.
 * Prefers open fords nearest to the formation, falling back to any other open crossing.
 */
export function findAlternateFord(
  sim: BattleSimulation,
  state: D67BridgeState,
  currentCrossing: CrossingPoint,
  f: Group,
  maneuver?: V4ManeuverState,
): CrossingPoint | null {
  const candidates = sim.terrain.crossings.filter(
    (c) => c.id !== currentCrossing.id && isCrossingUsable(sim, state, c, maneuver),
  );
  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    // Prefer fords over bridges for lower-priority diversion when both are open.
    const aFord = a.isBridge ? 1 : 0;
    const bFord = b.isBridge ? 1 : 0;
    if (aFord !== bFord) return aFord - bFord;
    const da = Math.hypot(a.x - f.centroidX, a.z - f.centroidZ);
    const db = Math.hypot(b.x - f.centroidX, b.z - f.centroidZ);
    if (Math.abs(da - db) > 1e-4) return da - db;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return candidates[0];
}

function bestPriorityRank(state: D67BridgeState, formationIndices: number[]): number {
  let best = Infinity;
  for (const idx of formationIndices) {
    const entry = state.entries[idx];
    if (entry && entry.priorityRank < best) best = entry.priorityRank;
  }
  return best;
}

function earliestEnqueuedTick(state: D67BridgeState, formationIndices: number[]): number {
  let min = Infinity;
  for (const idx of formationIndices) {
    const entry = state.entries[idx];
    if (entry && entry.enqueuedTick < min) min = entry.enqueuedTick;
  }
  return min;
}

function sortQueueByPriority(state: D67BridgeState, queue: number[]): void {
  queue.sort((a, b) => {
    const ea = state.entries[a];
    const eb = state.entries[b];
    if (!ea && !eb) return a - b;
    if (!ea) return 1;
    if (!eb) return -1;
    return (
      ea.priorityRank - eb.priorityRank ||
      ea.enqueuedTick - eb.enqueuedTick ||
      (ea.formationId < eb.formationId ? -1 : ea.formationId > eb.formationId ? 1 : 0)
    );
  });
}

function hasClearedFarBank(
  sim: BattleSimulation,
  f: Group,
  crossing: CrossingPoint,
  direction: CrossingDirection,
): boolean {
  const clearance = sim.terrain.riverHalfWidth + 6;
  if (direction === 'northbound') {
    return f.centroidZ < crossing.z - clearance;
  }
  return f.centroidZ > crossing.z + clearance;
}

/**
 * Count opposing directions currently occupying a single-lane bridge mouth box.
 */
function countMouthDirections(
  sim: BattleSimulation,
  state: D67BridgeState,
  crossing: CrossingPoint,
  mouthBuffer: number,
  mouthLateralSlack: number,
): { north: number; south: number; total: number } {
  let north = 0;
  let south = 0;
  let total = 0;
  for (const f of sim.formations) {
    if (!f.aliveCount) continue;
    const entry = state.entries[f.index];
    const dir = entry?.direction ?? getFormationDirection(state, f, crossing);
    if (!dir) continue;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      const life = (sim.identityPacked[i] >>> 14) & 0x3;
      if (life > 1) continue; // not ALIVE or ROUTING
      const x = sim.kinematicsA[i * 4];
      const z = sim.kinematicsA[i * 4 + 1];
      if (isInsideCrossingMouth(sim.terrain, crossing, x, z, mouthBuffer, mouthLateralSlack)) {
        total++;
        if (dir === 'northbound') north++;
        else south++;
      }
    }
  }
  return { north, south, total };
}

/**
 * Step the bidirectional bridge alternation arbiter for one simulation tick.
 *
 * When `state.config.enabled` is false, this is a strict no-op.
 */
export function stepBidirectionalBridgeArbiter(
  sim: BattleSimulation,
  state: D67BridgeState,
  maneuver?: V4ManeuverState,
): void {
  if (!state.config.enabled) return;
  if (state.lastStepTick === sim.tick) return;
  state.lastStepTick = sim.tick;

  const t = sim.terrain;
  if (!t.hasRiver || !t.crossings.length) return;

  const mouthBuffer = maneuver?.config.mouthBuffer ?? 4;
  const mouthLateralSlack = maneuver?.config.mouthLateralSlack ?? 2.5;
  const managedSet =
    state.managedBridgeIds.length > 0
      ? state.managedBridgeIds
      : t.crossings.filter((c) => c.isBridge).map((c) => c.id);

  for (const cId of managedSet) {
    const crossing = t.crossings.find((c) => c.id === cId);
    if (!crossing) continue;
    const wave = getOrCreateWave(state, cId);

    // 1. Check mouth conflict telemetry.
    const mouth = countMouthDirections(sim, state, crossing, mouthBuffer, mouthLateralSlack);
    if (mouth.north > 0 && mouth.south > 0) {
      state.metrics.opposingMouthConflicts++;
    }

    // 2. Check if bridge is currently blocked/closed for repair or destroyed.
    const usable = isCrossingUsable(sim, state, crossing, maneuver);
    if (!usable) {
      state.metrics.blockedBridgeTicks++;
      if (!wave.blockedForRepair) {
        wave.blockedForRepair = true;
        recordEvent(state, {
          tick: sim.tick,
          crossingId: cId,
          kind: 'bridge_blocked_waiting_engineer',
          detail: state.destroyedCrossings.includes(cId) ? 'destroyed' : 'closed_for_repair',
        });
      }
      // Revoke any active permits on this blocked bridge.
      if (maneuver) {
        for (const fIdx of wave.activeCrossingFormations) {
          revokeCrossingPermit(maneuver, cId, fIdx);
        }
      }
      wave.activeCrossingFormations = [];
      wave.activeDirection = null;
    } else if (wave.blockedForRepair) {
      wave.blockedForRepair = false;
      recordEvent(state, {
        tick: sim.tick,
        crossingId: cId,
        kind: 'bridge_reopened_after_repair',
        detail: 'engineer_cleared_route',
      });
    }

    // 3. Scan formations to enqueue arrivals & detect completed crossings.
    const approachZ = t.riverHalfWidth + state.config.approachRadiusOffset;
    const approachX = Math.max(crossing.width * state.config.approachLateralFactor, 26);

    const newNorth: number[] = [];
    const newSouth: number[] = [];
    let progressThisTick = false;

    for (const f of sim.formations) {
      if (!f.aliveCount) continue;
      // Skip engineer formations assigned to clear this crossing so they don't block traffic queues.
      const obstacle = maneuver?.obstacles[cId];
      if (obstacle && obstacle.assignedFormationIdx === f.index && !obstacle.permanentlyUsable) {
        continue;
      }

      const existing = state.entries[f.index];
      if (existing?.crossed) continue;

      // Check if diverted formation crossed its alternate ford; otherwise keep goal bank-aligned.
      if (existing?.divertedToCrossingId) {
        const alt = t.crossings.find((c) => c.id === existing.divertedToCrossingId);
        if (alt) {
          if (hasClearedFarBank(sim, f, alt, existing.direction)) {
            existing.crossed = true;
            state.metrics.formationsCrossedFord++;
            progressThisTick = true;
            recordEvent(state, {
              tick: sim.tick,
              crossingId: cId,
              kind: 'formation_crossed',
              direction: existing.direction,
              formationIdx: f.index,
              targetCrossingId: alt.id,
              detail: 'crossed_diverted_ford',
            });
          } else {
            const alignedX = Math.abs(f.centroidX - alt.x) <= Math.max(alt.width * 0.4, 6);
            const originS = state.originSide[f.index] ?? (existing.direction === 'northbound' ? 1 : -1);
            f.movement.goalX = alt.x;
            f.movement.goalZ = alignedX
              ? state.targetZ[f.index]
              : alt.z + originS * (t.riverHalfWidth + mouthBuffer + 10);
            f.movement.phase = 'crossing';
          }
        }
        continue;
      }

      const dir = existing?.direction ?? getFormationDirection(state, f, crossing);
      if (!dir) continue;

      // Check if formation finished crossing the bridge.
      if (hasClearedFarBank(sim, f, crossing, dir)) {
        if (existing) {
          existing.crossed = true;
          state.metrics.formationsCrossedBridge++;
          progressThisTick = true;
          if (maneuver) revokeCrossingPermit(maneuver, cId, f.index);
          recordEvent(state, {
            tick: sim.tick,
            crossingId: cId,
            kind: 'formation_crossed',
            direction: dir,
            formationIdx: f.index,
            detail: 'crossed_bridge',
          });
        }
        continue;
      }

      const inApproach =
        Math.abs(f.centroidX - crossing.x) <= approachX &&
        Math.abs(f.centroidZ - crossing.z) <= approachZ;
      if (!inApproach && !existing) continue;

      // Record original origin side & target Z if first seen.
      if (state.originSide[f.index] === undefined) {
        state.originSide[f.index] = f.centroidZ >= crossing.z ? 1 : -1;
      }
      if (state.targetZ[f.index] === undefined) {
        state.targetZ[f.index] =
          dir === 'northbound'
            ? crossing.z - (t.riverHalfWidth + 28)
            : crossing.z + (t.riverHalfWidth + 28);
      }

      const priority = inferTrafficPriority(state, f);
      const entry: D67TrafficEntry = existing ?? {
        formationIdx: f.index,
        formationId: f.id,
        direction: dir,
        priority,
        priorityRank: TRAFFIC_PRIORITY_RANK[priority],
        enqueuedTick: sim.tick,
        crossed: false,
        divertedToCrossingId: null,
        waitTicks: 0,
      };
      entry.priority = priority;
      entry.priorityRank = TRAFFIC_PRIORITY_RANK[priority];
      state.entries[f.index] = entry;

      if (dir === 'northbound') newNorth.push(f.index);
      else newSouth.push(f.index);
    }

    sortQueueByPriority(state, newNorth);
    sortQueueByPriority(state, newSouth);

    wave.waitingNorth = newNorth;
    wave.waitingSouth = newSouth;
    const totalQueue = newNorth.length + newSouth.length;
    if (totalQueue > state.metrics.peakQueueLength) {
      state.metrics.peakQueueLength = totalQueue;
    }

    // 4. Handle blocked/destroyed bridge: divert all waiting formations to open ford, or report failure.
    if (!usable) {
      const allWaiting = [...newNorth, ...newSouth];
      const hasActiveEngineer =
        maneuver?.obstacles[cId] &&
        !maneuver.obstacles[cId].permanentlyUsable &&
        maneuver.obstacles[cId].assignedFormationIdx !== null &&
        !state.destroyedCrossings.includes(cId);

      for (const fIdx of allWaiting) {
        const f = sim.formations[fIdx];
        const entry = state.entries[fIdx];
        if (!f || !entry) continue;

        const alt = state.config.enableFordDiversion
          ? findAlternateFord(sim, state, crossing, f, maneuver)
          : null;
        if (alt && !hasActiveEngineer) {
          divertFormationToCrossing(sim, state, f, entry, crossing, alt, maneuver);
        } else if (!alt && !hasActiveEngineer) {
          // Failure case: no usable ford and no engineer repairing the destroyed bridge.
          if (entry.waitTicks === 0) {
            state.metrics.noAlternateFailures++;
            recordEvent(state, {
              tick: sim.tick,
              crossingId: cId,
              kind: 'no_alternate_failure',
              direction: entry.direction,
              formationIdx: fIdx,
              detail: 'bridge_destroyed_no_ford_available',
            });
          }
          entry.waitTicks++;
          state.metrics.totalWaitTicks++;
          if (entry.waitTicks > state.metrics.maxWaitTicks) {
            state.metrics.maxWaitTicks = entry.waitTicks;
          }
        } else {
          // Engineer is actively clearing the bridge -> queue safely at mouth buffer.
          entry.waitTicks++;
          state.metrics.totalWaitTicks++;
          if (entry.waitTicks > state.metrics.maxWaitTicks) {
            state.metrics.maxWaitTicks = entry.waitTicks;
          }
        }
      }
      continue;
    }

    // 5. Bidirectional wave selection & alternation logic (bridge is usable).
    const hasNorth = newNorth.length > 0;
    const hasSouth = newSouth.length > 0;

    if (!hasNorth && !hasSouth) {
      wave.activeDirection = null;
      wave.opposingWaitTicks = 0;
      wave.stallTicks = 0;
      wave.activeCrossingFormations = [];
      continue;
    }

    // Track progress & deadlock detection.
    const countsChanged =
      newNorth.length !== wave.lastNorthCount ||
      newSouth.length !== wave.lastSouthCount ||
      mouth.total !== wave.lastOccupiedCount;
    if (progressThisTick || countsChanged) {
      wave.lastProgressTick = sim.tick;
      wave.stallTicks = 0;
    } else if (hasNorth && hasSouth) {
      wave.stallTicks++;
    }
    wave.lastNorthCount = newNorth.length;
    wave.lastSouthCount = newSouth.length;
    wave.lastOccupiedCount = mouth.total;

    const currentDir = wave.activeDirection;
    const waveAge = sim.tick - wave.waveStartedTick;

    // Pick initial direction when idle.
    if (currentDir === null) {
      const nextDir = chooseInitialDirection(state, newNorth, newSouth);
      wave.activeDirection = nextDir;
      wave.waveStartedTick = sim.tick;
      wave.opposingWaitTicks = 0;
      state.metrics.priorityGrants++;
      recordEvent(state, {
        tick: sim.tick,
        crossingId: cId,
        kind: 'wave_granted',
        direction: nextDir,
        detail: `north=${newNorth.length},south=${newSouth.length}`,
      });
    } else {
      const activeQueue = currentDir === 'northbound' ? newNorth : newSouth;
      const opposingQueue = currentDir === 'northbound' ? newSouth : newNorth;
      const opposingDir: CrossingDirection =
        currentDir === 'northbound' ? 'southbound' : 'northbound';

      if (activeQueue.length === 0 && opposingQueue.length > 0) {
        // Active direction drained -> immediately switch.
        switchWave(state, cId, wave, opposingDir, sim.tick, 'wave_switched_priority', 'active_drained', maneuver);
      } else if (opposingQueue.length > 0) {
        wave.opposingWaitTicks++;

        // Deadlock detection & forced resolution.
        if (wave.stallTicks >= state.config.deadlockThresholdTicks) {
          state.metrics.deadlocksDetected++;
          recordEvent(state, {
            tick: sim.tick,
            crossingId: cId,
            kind: 'deadlock_detected',
            direction: currentDir,
            detail: `stalled_${wave.stallTicks}_ticks`,
          });
          switchWave(
            state,
            cId,
            wave,
            opposingDir,
            sim.tick,
            'deadlock_resolved',
            `forced_after_${wave.stallTicks}_stall_ticks`,
            maneuver,
          );
          wave.stallTicks = 0;
          state.metrics.deadlocksResolved++;
        } else if (wave.opposingWaitTicks >= state.config.maxHoldTicks) {
          // Starvation prevention: guarantee opposing direction a turn after maxHoldTicks.
          state.metrics.starvationSwitches++;
          switchWave(
            state,
            cId,
            wave,
            opposingDir,
            sim.tick,
            'wave_switched_starvation',
            `max_hold_${state.config.maxHoldTicks}_reached`,
            maneuver,
          );
        } else if (
          waveAge >= state.config.minWaveTicks &&
          bestPriorityRank(state, opposingQueue) < bestPriorityRank(state, activeQueue)
        ) {
          // Higher-priority opposing column arrived -> preempt after minWaveTicks hysteresis.
          state.metrics.priorityGrants++;
          switchWave(
            state,
            cId,
            wave,
            opposingDir,
            sim.tick,
            'wave_switched_priority',
            'higher_priority_opposing_wave',
            maneuver,
          );
        }
      } else {
        wave.opposingWaitTicks = 0;
      }
    }

    // 6. Issue permits for the active direction & consider ford diversion for waiting lower-priority direction.
    const activeDir = wave.activeDirection!;
    const activeQueue = activeDir === 'northbound' ? newNorth : newSouth;
    const waitingQueue = activeDir === 'northbound' ? newSouth : newNorth;

    const granted: number[] = [];
    for (const fIdx of activeQueue) {
      const f = sim.formations[fIdx];
      if (!f) continue;
      granted.push(fIdx);
      if (maneuver) {
        grantCrossingPermit(maneuver, cId, fIdx, sim.tick, state.config.permitDurationTicks);
      }
      // Update goal toward far side of bridge.
      f.movement.goalX = crossing.x;
      f.movement.goalZ = state.targetZ[fIdx];
      f.movement.phase = 'crossing';
    }
    wave.activeCrossingFormations = granted;

    for (const fIdx of waitingQueue) {
      const f = sim.formations[fIdx];
      const entry = state.entries[fIdx];
      if (!f || !entry) continue;

      if (maneuver) revokeCrossingPermit(maneuver, cId, fIdx);
      entry.waitTicks++;
      state.metrics.totalWaitTicks++;
      if (entry.waitTicks > state.metrics.maxWaitTicks) {
        state.metrics.maxWaitTicks = entry.waitTicks;
      }

      // Automatic ford diversion for lower-priority waiting traffic when an open ford exists.
      if (
        state.config.enableFordDiversion &&
        entry.priorityRank > bestPriorityRank(state, activeQueue) &&
        entry.waitTicks >= Math.min(8, state.config.minWaveTicks)
      ) {
        const alt = findAlternateFord(sim, state, crossing, f, maneuver);
        if (alt) {
          divertFormationToCrossing(sim, state, f, entry, crossing, alt, maneuver);
          continue;
        }
      }

      // Hold safely outside the mouth box on approach bank.
      const side = state.originSide[fIdx] ?? (f.centroidZ >= crossing.z ? 1 : -1);
      f.movement.goalX = crossing.x + (side > 0 ? 6 : -6);
      f.movement.goalZ = crossing.z + side * (t.riverHalfWidth + mouthBuffer + 10);
      f.movement.phase = 'waiting';
    }
  }
}

function chooseInitialDirection(
  state: D67BridgeState,
  north: number[],
  south: number[],
): CrossingDirection {
  if (!north.length) return 'southbound';
  if (!south.length) return 'northbound';
  const nRank = bestPriorityRank(state, north);
  const sRank = bestPriorityRank(state, south);
  if (nRank !== sRank) return nRank < sRank ? 'northbound' : 'southbound';
  const nTick = earliestEnqueuedTick(state, north);
  const sTick = earliestEnqueuedTick(state, south);
  if (nTick !== sTick) return nTick < sTick ? 'northbound' : 'southbound';
  return north.length >= south.length ? 'northbound' : 'southbound';
}

function switchWave(
  state: D67BridgeState,
  crossingId: string,
  wave: D67BridgeWaveState,
  newDir: CrossingDirection,
  tick: number,
  kind: 'wave_switched_priority' | 'wave_switched_starvation' | 'deadlock_resolved',
  detail: string,
  maneuver?: V4ManeuverState,
): void {
  if (maneuver) {
    for (const fIdx of wave.activeCrossingFormations) {
      revokeCrossingPermit(maneuver, crossingId, fIdx);
    }
  }
  wave.activeCrossingFormations = [];
  wave.activeDirection = newDir;
  wave.waveStartedTick = tick;
  wave.opposingWaitTicks = 0;
  state.metrics.waveSwitches++;
  recordEvent(state, {
    tick,
    crossingId,
    kind,
    direction: newDir,
    detail,
  });
}

function divertFormationToCrossing(
  sim: BattleSimulation,
  state: D67BridgeState,
  f: Group,
  entry: D67TrafficEntry,
  fromCrossing: CrossingPoint,
  altCrossing: CrossingPoint,
  maneuver?: V4ManeuverState,
): void {
  entry.divertedToCrossingId = altCrossing.id;
  state.metrics.fordDiversions++;
  if (maneuver) {
    revokeCrossingPermit(maneuver, fromCrossing.id, f.index);
    grantCrossingPermit(maneuver, altCrossing.id, f.index, sim.tick, state.config.permitDurationTicks * 3);
  }
  const farZ =
    entry.direction === 'northbound'
      ? altCrossing.z - (sim.terrain.riverHalfWidth + 28)
      : altCrossing.z + (sim.terrain.riverHalfWidth + 28);
  state.targetZ[f.index] = farZ;
  f.movement.goalX = altCrossing.x;
  f.movement.goalZ = farZ;
  f.movement.phase = 'crossing';
  recordEvent(state, {
    tick: sim.tick,
    crossingId: fromCrossing.id,
    kind: 'ford_diverted',
    direction: entry.direction,
    formationIdx: f.index,
    targetCrossingId: altCrossing.id,
    detail: `diverted_${entry.priority}_to_${altCrossing.id}`,
  });
}
