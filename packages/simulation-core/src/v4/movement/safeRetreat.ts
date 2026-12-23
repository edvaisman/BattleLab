import { SurfaceType } from '@battlelab/terrain';
import type { BattleSimulation } from '../../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../../types.js';
import { cosine, distance2, sine } from '../../v3/numeric.js';
import type { V4MovementConfig, V4MovementState } from './types.js';

export interface SafeRetreatPick {
  x: number;
  z: number;
  angleOffset: number;
  covered: boolean;
  score: number;
  arcIndex: number;
  validArcs: number;
}

export interface SilentStallResult {
  stalled: boolean;
  stallTicks: number;
  consecutiveStalls: number;
  recommendedAction: 'none' | 'replan-alternate' | 'side-step-arc' | 'yield-release';
}

/**
 * Verified 18-arc cover & friendly-deconfliction retreat target selector.
 *
 * Uses ONLY:
 *  - own geometry & centroid
 *  - public terrain (barriers, water, slope, forest cover, bounds)
 *  - friendly footprints (no hidden enemy info)
 *
 * Holds causeway/bridge in place when standing on a river crossing so units
 * never scatter into deep water.
 */
export function evaluate18ArcRetreat(
  w: BattleSimulation,
  f: Group,
  normal: number,
  config: V4MovementConfig,
  state?: V4MovementState,
): SafeRetreatPick | null {
  const x = f.centroidX;
  const z = f.centroidZ;
  const t = w.terrain;

  if (t.hasRiver) {
    const hereSurface = t.getSurfaceAt(x, z);
    if (
      hereSurface === SurfaceType.BRIDGE ||
      hereSurface === SurfaceType.SHALLOW_WATER ||
      hereSurface === SurfaceType.DEEP_WATER
    ) {
      return null;
    }
  }

  const arcCount = Math.max(5, Math.min(36, Math.round(config.retreatArcs || 18)));
  // Retreat base heading is directly away from the observed contact normal.
  const baseAngle = normal + Math.PI;
  const step = Math.max(8, Math.min(15, f.depth * 0.95));
  const margin = Math.max(12, Math.min(28, f.width * 0.56));
  const clearRadius = Math.min(3, Math.max(1.2, f.width * 0.12));
  const hereCover = t.getForestCover(x, z);

  // Fan 18 deterministic arcs from -135 deg to +135 deg around base retreat heading.
  const maxSpread = (3 * Math.PI) / 4; // 135 degrees
  let best: SafeRetreatPick | null = null;
  let validArcs = 0;

  for (let i = 0; i < arcCount; i++) {
    const frac = arcCount === 1 ? 0 : (i / (arcCount - 1)) * 2 - 1;
    const angleOffset = frac * maxSpread;
    const heading = baseAngle + angleOffset;
    const cx = x + sine(heading) * step;
    const cz = z + cosine(heading) * step;

    // 1. World bounds check (prevents off-map / plaza edge clamping bugs).
    if (Math.abs(cx) > t.halfW - margin || Math.abs(cz) > t.halfD - margin) continue;

    // 2. Solid barrier clearance check.
    if (t.barrierTime(x, z, cx, cz, clearRadius) !== Infinity) continue;

    // 3. Water safety check.
    const targetSurface = t.getSurfaceAt(cx, cz);
    if (targetSurface === SurfaceType.DEEP_WATER) continue;
    const shallowPenalty = targetSurface === SurfaceType.SHALLOW_WATER ? 4.5 : 0;

    // 4. Friendly crowding / deconfliction penalty.
    let crowd = 0;
    for (const ally of w.formations) {
      if (ally.armyId !== f.armyId || ally === f || !ally.aliveCount) continue;
      const room = distance2(cx - ally.centroidX, cz - ally.centroidZ);
      const need = Math.max(5.5, (ally.width + f.width) * 0.4);
      if (room < need) {
        crowd += (1 - room / need) * 7.5;
      }
    }

    // 5. Public terrain cover bonus & slope penalty.
    const cover = t.getForestCover(cx, cz);
    const slope = t.getSlopeMagnitude(cx, cz);
    const coverBonus = cover * 12;
    const slopePenalty = slope * 2.5;

    // 6. Alignment bonus (prefers backing directly away from threat normal).
    const alignPenalty = Math.abs(angleOffset) * 1.15;

    const score = coverBonus - crowd - slopePenalty - shallowPenalty - alignPenalty;
    const covered = cover > hereCover + 0.05 || cover >= 0.25;
    validArcs++;

    if (!best || score > best.score) {
      best = { x: cx, z: cz, angleOffset, covered, score, arcIndex: i, validArcs };
    }
  }

  if (best) {
    best.validArcs = validArcs;
    if (state) {
      state.metrics.retreatsEvaluated++;
      if (best.covered) state.metrics.retreatsCovered++;
    }
  } else if (state) {
    state.metrics.retreatsEvaluated++;
  }

  return best;
}

/**
 * Silent-stall detector: catches formations whose centroid has made < 1.5m
 * progress over `config.silentStallTicks` while intending to move, even when
 * the legacy movement review has not raised `g.stuck`.
 */
export function detectSilentStall(
  w: BattleSimulation,
  f: Group,
  state: V4MovementState,
  intendingToMove: boolean,
): SilentStallResult {
  const key = String(f.index);
  let rec = state.stalls[key];
  if (!rec) {
    rec = {
      lastCheckX: f.centroidX,
      lastCheckZ: f.centroidZ,
      lastProgressTick: w.tick,
      consecutiveStalls: 0,
      totalSilentStalls: 0,
    };
    state.stalls[key] = rec;
    return { stalled: false, stallTicks: 0, consecutiveStalls: 0, recommendedAction: 'none' };
  }

  if (!intendingToMove || !f.aliveCount) {
    rec.lastCheckX = f.centroidX;
    rec.lastCheckZ = f.centroidZ;
    rec.lastProgressTick = w.tick;
    if (rec.consecutiveStalls > 0) {
      rec.consecutiveStalls = 0;
      state.metrics.stallRecoveries++;
    }
    return { stalled: false, stallTicks: 0, consecutiveStalls: 0, recommendedAction: 'none' };
  }

  const moved = distance2(f.centroidX - rec.lastCheckX, f.centroidZ - rec.lastCheckZ);
  if (moved >= 1.5) {
    rec.lastCheckX = f.centroidX;
    rec.lastCheckZ = f.centroidZ;
    rec.lastProgressTick = w.tick;
    if (rec.consecutiveStalls > 0) {
      rec.consecutiveStalls = 0;
      state.metrics.stallRecoveries++;
    }
    return { stalled: false, stallTicks: 0, consecutiveStalls: 0, recommendedAction: 'none' };
  }

  const stallTicks = w.tick - rec.lastProgressTick;
  if (stallTicks < state.config.silentStallTicks) {
    return {
      stalled: false,
      stallTicks,
      consecutiveStalls: rec.consecutiveStalls,
      recommendedAction: 'none',
    };
  }

  // Trigger silent-stall detection and reset window.
  rec.consecutiveStalls++;
  rec.totalSilentStalls++;
  rec.lastProgressTick = w.tick;
  state.metrics.silentStallsDetected++;

  let recommendedAction: SilentStallResult['recommendedAction'] = 'side-step-arc';
  if (state.yields[key]) recommendedAction = 'yield-release';
  else if (w.terrain.hasRiver && rec.consecutiveStalls >= 2) recommendedAction = 'replan-alternate';

  return {
    stalled: true,
    stallTicks,
    consecutiveStalls: rec.consecutiveStalls,
    recommendedAction,
  };
}
