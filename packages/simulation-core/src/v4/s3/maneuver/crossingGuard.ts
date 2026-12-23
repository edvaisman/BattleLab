import { SurfaceType, type BattlefieldTerrain, type CrossingPoint } from '@battlelab/terrain';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { LifecycleState } from '../../../types.js';
import type { CrossingPermit, GuardEvent, V4ManeuverState } from './types.js';

const MAX_GUARD_EVENTS = 256;

function recordGuardEvent(state: V4ManeuverState, evt: GuardEvent): void {
  if (state.guardEvents.length < MAX_GUARD_EVENTS) {
    state.guardEvents.push(evt);
  }
}

export function permitKey(crossingId: string, formationIdx: number): string {
  return `${crossingId}:${formationIdx}`;
}

export function closeCrossing(state: V4ManeuverState, crossingId: string): void {
  if (!state.closedCrossings.includes(crossingId)) {
    state.closedCrossings.push(crossingId);
  }
  // Remove any stale permits for this closed crossing.
  for (const [k, p] of Object.entries(state.permits)) {
    if (p.crossingId === crossingId) {
      delete state.permits[k];
    }
  }
}

export function openCrossing(state: V4ManeuverState, crossingId: string): void {
  state.closedCrossings = state.closedCrossings.filter((id) => id !== crossingId);
}

export function grantCrossingPermit(
  state: V4ManeuverState,
  crossingId: string,
  formationIdx: number,
  currentTick: number,
  durationTicks = 120,
): CrossingPermit | null {
  if (state.closedCrossings.includes(crossingId)) return null;
  const key = permitKey(crossingId, formationIdx);
  const permit: CrossingPermit = {
    crossingId,
    formationIdx,
    grantedTick: currentTick,
    expiresTick: currentTick + durationTicks,
  };
  state.permits[key] = permit;
  return permit;
}

export function revokeCrossingPermit(
  state: V4ManeuverState,
  crossingId: string,
  formationIdx: number,
): void {
  delete state.permits[permitKey(crossingId, formationIdx)];
}

export function hasActivePermit(
  state: V4ManeuverState,
  crossingId: string,
  formationIdx: number,
  currentTick: number,
): boolean {
  const p = state.permits[permitKey(crossingId, formationIdx)];
  return !!p && currentTick < p.expiresTick;
}

export function setCrossingCapacity(
  state: V4ManeuverState,
  crossingId: string,
  maxAgents: number,
): void {
  state.crossingCapacities[crossingId] = Math.max(0, Math.floor(maxAgents));
}

export function getCrossingCapacity(state: V4ManeuverState, crossingId: string): number {
  return state.crossingCapacities[crossingId] ?? state.config.defaultCrossingCapacity;
}

/**
 * Determine if (x, z) lies inside a crossing's mouth box (bridge/ford deck
 * plus the approach/exit mouth buffer).
 */
export function isInsideCrossingMouth(
  terrain: BattlefieldTerrain,
  c: CrossingPoint,
  x: number,
  z: number,
  mouthBuffer: number,
  mouthLateralSlack: number,
): boolean {
  const halfX = c.width * 0.5 + mouthLateralSlack;
  const halfZ = terrain.riverHalfWidth + mouthBuffer;
  return Math.abs(x - c.x) <= halfX && Math.abs(z - c.z) <= halfZ;
}

/**
 * Refresh permit expiries, sync crossing occupancy counts, and purge stale
 * queues (#161 2b defect prevention).
 */
export function refreshCrossingGuardState(sim: BattleSimulation, state: V4ManeuverState): void {
  const t = sim.terrain;
  const tick = sim.tick;

  // 1. Purge expired permits or permits belonging to dead formations or closed crossings.
  const closedSet = new Set(state.closedCrossings);
  for (const [k, p] of Object.entries(state.permits)) {
    const f = sim.formations[p.formationIdx];
    if (!f || !f.aliveCount || tick >= p.expiresTick || closedSet.has(p.crossingId)) {
      delete state.permits[k];
    }
  }

  // 2. Purge stale queues inside v4Movement (dead, distant, routing-away, or closed crossing).
  let staleThisTick = 0;
  if (sim.v4Movement) {
    const v4m = sim.v4Movement;
    const approachRadius = t.riverHalfWidth + 32;
    for (const [cId, queue] of Object.entries(v4m.queues)) {
      const crossing = t.crossings.find((c) => c.id === cId);
      const isClosed = closedSet.has(cId) || v4m.damagedCrossings.includes(cId);
      if (!crossing || isClosed) {
        staleThisTick += queue.length;
        state.metrics.staleQueuesPurged += queue.length;
        if (state.config.enforceGuard) {
          delete v4m.queues[cId];
        }
        continue;
      }
      const kept: number[] = [];
      for (const fIdx of queue) {
        const f = sim.formations[fIdx];
        const near =
          f &&
          f.aliveCount > 0 &&
          Math.abs(f.centroidX - crossing.x) <= Math.max(crossing.width * 0.95, 20) &&
          Math.abs(f.centroidZ - crossing.z) <= approachRadius;
        if (near) {
          kept.push(fIdx);
        } else {
          staleThisTick++;
          state.metrics.staleQueuesPurged++;
        }
      }
      if (state.config.enforceGuard) {
        if (kept.length) v4m.queues[cId] = kept;
        else delete v4m.queues[cId];
      }
    }
  }
  state.metrics.staleQueueEntries = staleThisTick;
  if (staleThisTick > 0) state.metrics.staleQueueTicks++;

  // 3. Recompute per-crossing alive-agent occupancy inside each mouth box.
  const occ: Record<string, number> = {};
  if (t.hasRiver && t.crossings.length) {
    for (const c of t.crossings) occ[c.id] = 0;
    const { mouthBuffer, mouthLateralSlack } = state.config;
    const kinA = sim.kinematicsA;
    const idPack = sim.identityPacked;
    for (let i = 0; i < sim.agentCount; i++) {
      const life = (idPack[i] >>> 14) & 0x3; // unpackLifecycle: bits 14..15
      if (life > LifecycleState.ROUTING) continue;
      const x = kinA[i * 4];
      const z = kinA[i * 4 + 1];
      for (const c of t.crossings) {
        if (isInsideCrossingMouth(t, c, x, z, mouthBuffer, mouthLateralSlack)) {
          occ[c.id]++;
          break;
        }
      }
    }
  }
  state.occupancy = occ;
}

/**
 * #161 2b Hard Physical Boundary Guard.
 *
 * Called per individual alive agent after terrain.resolveObstacles() inside
 * BattleSimulation.updateAgents() ONLY when v4Maneuver.config.enabled is true.
 *
 * Prevents:
 *  - stepping onto a DEEP_WATER tile (accidental river drift)
 *  - drifting into a closed/damaged crossing mouth without authorization
 *  - drifting into a crossing mouth without a valid permit when permits are active
 *  - overflowing a crossing mouth beyond its hard capacity limit
 *
 * Safely allows agents ALREADY inside a closing crossing mouth to exit toward
 * their nearest bank without trapping them.
 */
export function guardAgentCrossingStep(
  sim: BattleSimulation,
  state: V4ManeuverState,
  agentIdx: number,
  formationIdx: number,
  prevX: number,
  prevZ: number,
  nextX: number,
  nextZ: number,
  vx: number,
  vz: number,
): { x: number; z: number; vx: number; vz: number; blocked: boolean } {
  const t = sim.terrain;
  if (!t.hasRiver || !t.crossings.length) {
    return { x: nextX, z: nextZ, vx, vz, blocked: false };
  }

  const { mouthBuffer, mouthLateralSlack, enforceGuard } = state.config;
  const closedSet = new Set(state.closedCrossings);
  const anyPermitsActive = Object.keys(state.permits).length > 0;

  // 1. Check accidental deep-water entry.
  const nextSurface = t.getSurfaceAt(nextX, nextZ);
  const prevSurface = t.getSurfaceAt(prevX, prevZ);
  if (nextSurface === SurfaceType.DEEP_WATER && prevSurface !== SurfaceType.DEEP_WATER) {
    state.metrics.accidentalCrossings++;
    recordGuardEvent(state, {
      tick: sim.tick,
      agentIdx,
      formationIdx,
      crossingId: 'deep_water',
      reason: 'deep_water',
      enforced: enforceGuard,
    });
    if (enforceGuard) {
      state.metrics.guardedBlocks++;
      return { x: prevX, z: prevZ, vx: vx * 0.15, vz: -vz * 0.1, blocked: true };
    }
    state.metrics.crossingViolations++;
    return { x: nextX, z: nextZ, vx, vz, blocked: false };
  }

  // 2. Check crossing mouth entry boundaries.
  for (const c of t.crossings) {
    const wasIn = isInsideCrossingMouth(t, c, prevX, prevZ, mouthBuffer, mouthLateralSlack);
    const nowIn = isInsideCrossingMouth(t, c, nextX, nextZ, mouthBuffer, mouthLateralSlack);

    // Safe exit release: if agent was already inside a closing crossing mouth
    // and is moving away from centerline, let it exit cleanly.
    if (wasIn && !nowIn) {
      if (closedSet.has(c.id)) {
        state.metrics.safeMouthReleases++;
      }
      continue;
    }

    // Only guard NEW entries into a crossing mouth box.
    if (wasIn || !nowIn) continue;

    let reason: GuardEvent['reason'] | null = null;
    if (closedSet.has(c.id)) {
      reason = 'closed';
    } else if (anyPermitsActive && !hasActivePermit(state, c.id, formationIdx, sim.tick)) {
      reason = 'unauthorized';
    } else if ((state.occupancy[c.id] ?? 0) >= getCrossingCapacity(state, c.id)) {
      reason = 'over_capacity';
    }

    if (reason) {
      state.metrics.accidentalCrossings++;
      recordGuardEvent(state, {
        tick: sim.tick,
        agentIdx,
        formationIdx,
        crossingId: c.id,
        reason,
        enforced: enforceGuard,
      });
      if (enforceGuard) {
        state.metrics.guardedBlocks++;
        // Clamp physically back to the approach bank outside the mouth box.
        const side = Math.sign(prevZ - c.z) || 1;
        const safeZ = c.z + side * (t.riverHalfWidth + mouthBuffer + 0.35);
        const clampedZ = Math.abs(prevZ - c.z) > t.riverHalfWidth + mouthBuffer ? prevZ : safeZ;
        return { x: prevX, z: clampedZ, vx: vx * 0.25, vz: 0, blocked: true };
      }
      state.metrics.crossingViolations++;
      return { x: nextX, z: nextZ, vx, vz, blocked: false };
    }

    // Permitted entry: increment live occupancy immediately to enforce hard capacity within the same tick.
    state.occupancy[c.id] = (state.occupancy[c.id] ?? 0) + 1;
    break;
  }

  return { x: nextX, z: nextZ, vx, vz, blocked: false };
}
