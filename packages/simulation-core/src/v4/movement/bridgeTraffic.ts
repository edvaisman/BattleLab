import type { CrossingPoint } from '@battlelab/terrain';
import type { BattleSimulation } from '../../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../../types.js';
import type { BridgeYieldLease, V4MovementState } from './types.js';

import { distance2 } from '../../v3/numeric.js';

const dist = (ax: number, az: number, bx: number, bz: number) => distance2(bx - ax, bz - az);

/**
 * Deterministic priority key for bridge transit ordering.
 * Strictly total order -> prevents mutual yield / locked-partner deadlocks!
 * Lower tuple wins priority:
 *   1. Routing/exiting formations clear the choke first.
 *   2. Earlier queue arrival / closer distance to crossing center.
 *   3. Smaller formation id (deterministic tie-break).
 */
function crossingPriority(f: Group, crossing: CrossingPoint): [number, number, string] {
  const exitFirst = f.isRouting ? 0 : 1;
  const d = Math.round(dist(f.centroidX, f.centroidZ, crossing.x, crossing.z) * 100);
  return [exitFirst, d, f.id];
}

function comparePriority(a: [number, number, string], b: [number, number, string]): number {
  return a[0] - b[0] || a[1] - b[1] || (a[2] === b[2] ? 0 : a[2] < b[2] ? -1 : 1);
}

/**
 * Update the deterministic bridge queue and opposing-traffic yield state.
 * Prevents:
 *  - choke gridlock on narrow crossings
 *  - mutual yielding (locked partners) via strict total ordering
 *  - recovery loops (pinning phase after repeated oscillations)
 */
export function stepBridgeTraffic(w: BattleSimulation, state: V4MovementState): void {
  if (!state.config.bridgeTrafficEnabled || !w.terrain.hasRiver || !w.terrain.crossings.length) return;
  if (state.lastTrafficTick === w.tick) return;
  state.lastTrafficTick = w.tick;

  const t = w.terrain;
  const halfRiver = t.riverHalfWidth;
  const maxYield = state.config.maxYieldTicks;

  // 1. Clean expired/invalid yield leases.
  for (const [k, lease] of Object.entries(state.yields)) {
    const f = w.formations[lease.formationIdx];
    const other = w.formations[lease.yieldToIdx];
    if (
      !f ||
      !f.aliveCount ||
      !other ||
      !other.aliveCount ||
      other.armyId !== f.armyId ||
      !!w.mission?.current.groups[f.index].lock ||
      !!w.mission?.current.groups[other.index].lock ||
      w.tick >= lease.expiresTick ||
      dist(f.centroidX, f.centroidZ, other.centroidX, other.centroidZ) > 65
    ) {
      delete state.yields[k];
      state.metrics.queueReleases++;
    }
  }

  // 2. Track recovery-loop oscillations per formation around crossings.
  for (const f of w.formations) {
    if (!f.aliveCount) continue;
    const key = String(f.index);
    const cs = state.crossings[key];
    if (!cs) continue;
    const phase = f.movement.phase;
    if (phase !== cs.lastPhase) {
      const recent = w.tick - cs.lastTransitionTick < 240;
      const isOscillation =
        recent &&
        ((cs.lastPhase === 'waiting' && (phase === 'advance' || phase === 'crossing')) ||
          (cs.lastPhase === 'crossing' && phase === 'waiting') ||
          (cs.lastPhase === 'regroup' && phase === 'crossing'));
      if (isOscillation) {
        cs.oscillations++;
        if (cs.oscillations >= 3) {
          // Pin crossing commitment to stop oscillation loop.
          cs.committedUntil = Math.max(cs.committedUntil, w.tick + state.config.crossingCommitTicks);
          cs.oscillations = 0;
          state.metrics.recoveryLoopsBroken++;
        }
      } else if (!recent) {
        cs.oscillations = 0;
      }
      cs.lastPhase = phase;
      cs.lastTransitionTick = w.tick;
    }
  }

  // 3. Build active crossing occupancy lists.
  const newQueues: Record<string, number[]> = {};
  for (const c of t.crossings) {
    const approachRadius = halfRiver + 28;
    const near: Group[] = [];
    for (const f of w.formations) {
      if (!f.aliveCount) continue;
      const inX = Math.abs(f.centroidX - c.x) <= Math.max(c.width * 0.85, 16);
      const inZ = Math.abs(f.centroidZ - c.z) <= approachRadius;
      if (inX && inZ) {
        near.push(f);
        if (Math.abs(f.centroidZ - c.z) <= halfRiver + 3) {
          state.metrics.chokeEntries++;
        }
      }
    }
    if (!near.length) continue;

    // Sort strictly by deterministic priority tuple.
    near.sort((a, b) => comparePriority(crossingPriority(a, c), crossingPriority(b, c)));
    newQueues[c.id] = near.map((f) => f.index);

    if (near.length > 1) {
      state.metrics.congestionTicks++;
    }

    // 4. Detect opposing traffic on narrow crossings and assign deterministic yields.
    const isNarrow = c.width < 34;
    if (isNarrow && near.length >= 2) {
      // The opposing army fights through the choke. Its private movement
      // orders never allocate a right of way or a queue position to allies.
      for (const side of [0, 1]) {
        const column = near.filter(
          (f) =>
            f.armyId === side &&
            !w.mission?.current.groups[f.index].lock &&
            !!w.mission?.current.groups[f.index].released &&
            f.movement.phase !== 'hold' &&
            f.movement.goalZ !== c.z,
        );
        const northBound = column.filter((f) => f.movement.goalZ < c.z);
        const southBound = column.filter((f) => f.movement.goalZ > c.z);
        if (northBound.length && southBound.length) {
          const leader = column[0];
          const leaderDir = Math.sign(leader.movement.goalZ - c.z);
          for (const f of column) {
            if (
              f === leader ||
              f.isRouting ||
              f.engagedCount ||
              Math.abs(f.centroidZ - c.z) <= halfRiver + 3 ||
              (f.centroidZ - c.z) * (f.movement.goalZ - c.z) >= 0
            )
              continue;
            const dir = Math.sign(f.movement.goalZ - c.z);
            if (dir !== 0 && dir !== leaderDir) {
              const key = String(f.index);
              const existing = state.yields[key];
              if (!existing || existing.crossingId !== c.id || existing.yieldToIdx !== leader.index) {
                const lease: BridgeYieldLease = {
                  formationIdx: f.index,
                  yieldToIdx: leader.index,
                  crossingId: c.id,
                  sinceTick: w.tick,
                  expiresTick: w.tick + maxYield,
                };
                state.yields[key] = lease;
                state.metrics.deadlocksPrevented++;
              } else {
                state.metrics.yieldTicks++;
              }
            }
          }
        }
      }
    }
  }
  state.queues = newQueues;

  // A previous leader may rejoin behind a different column while its
  // lease is live. Release the first (stable formation order) member
  // of each cycle, even if it has more than two members.
  for (const key of Object.keys(state.yields)) {
    const path = new Set<string>();
    for (let i = key; state.yields[i]; i = String(state.yields[i].yieldToIdx)) {
      if (path.has(i)) {
        delete state.yields[i];
        state.metrics.lockedPartnersBroken++;
        break;
      }
      path.add(i);
    }
  }
}

/**
 * Check if a formation currently holds an active yield lease behind another formation.
 */
export function getActiveYield(
  w: BattleSimulation,
  f: Group,
  state: V4MovementState,
): { leader: Group; crossing: CrossingPoint; holdX: number; holdZ: number } | null {
  const lease = state.yields[String(f.index)];
  if (!lease || w.tick >= lease.expiresTick) return null;
  const leader = w.formations[lease.yieldToIdx];
  const crossing = w.terrain.crossings.find((c) => c.id === lease.crossingId);
  if (
    !leader ||
    !leader.aliveCount ||
    leader.armyId !== f.armyId ||
    !crossing ||
    w.mission?.current.groups[f.index].lock ||
    f.engagedCount ||
    f.isRouting ||
    Math.abs(f.centroidZ - crossing.z) <= w.terrain.riverHalfWidth + 3
  )
    return null;

  const side = Math.sign(f.centroidZ - crossing.z) || 1;
  const bankOffset = w.terrain.riverHalfWidth + Math.max(12, f.depth * 0.55 + 6);
  // Step laterally clear of the centerline so opposing traffic can exit cleanly.
  const lateralShift =
    (f.centroidX >= crossing.x ? 1 : -1) * Math.max(crossing.width * 0.55, f.width * 0.45 + 3);
  return {
    leader,
    crossing,
    holdX: Math.max(-w.terrain.halfW + 12, Math.min(w.terrain.halfW - 12, crossing.x + lateralShift)),
    holdZ: Math.max(-w.terrain.halfD + 12, Math.min(w.terrain.halfD - 12, crossing.z + side * bankOffset)),
  };
}
