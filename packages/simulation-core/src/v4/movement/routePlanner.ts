import { SurfaceType, type BattlefieldTerrain, type CrossingPoint } from '@battlelab/terrain';
import type { BattleSimulation } from '../../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../../types.js';
import type { CrossingChoice, CrossingDecision, V4MovementConfig, V4MovementState } from './types.js';

import { distance2 } from '../../v3/numeric.js';

const dist = (ax: number, az: number, bx: number, bz: number) => distance2(bx - ax, bz - az);

/**
 * Sample mean terrain slope, forest cover, and shallow-water exposure along a
 * line segment using only public terrain data.
 */
function sampleSegment(
  terrain: BattlefieldTerrain,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  samples = 5,
): { avgSlope: number; avgCover: number; shallowFraction: number; blocked: boolean } {
  let slopeSum = 0;
  let coverSum = 0;
  let shallowCount = 0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = x0 + (x1 - x0) * t;
    const z = z0 + (z1 - z0) * t;
    slopeSum += terrain.getSlopeMagnitude(x, z);
    coverSum += terrain.getForestCover(x, z);
    const s = terrain.getSurfaceAt(x, z);
    if (s === SurfaceType.SHALLOW_WATER) shallowCount++;
  }
  const denom = samples + 1;
  const blocked = terrain.barrierTime(x0, z0, x1, z1, 1.0) !== Infinity;
  return {
    avgSlope: slopeSum / denom,
    avgCover: coverSum / denom,
    shallowFraction: shallowCount / denom,
    blocked,
  };
}

/**
 * Evaluate all river crossings using ONLY:
 *  - public terrain (slope, forest cover, surface water, crossing width)
 *  - own formation footprint (width, depth, position, goal)
 *  - friendly footprints / active queues (no hidden enemy positions)
 *  - explicitly observed threat contact on this formation's own mission record
 */
export function evaluateCrossingOptions(
  terrain: BattlefieldTerrain,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  formation: Group,
  allies: readonly Group[],
  state: V4MovementState,
  observedThreat?: { x: number; z: number } | null,
): CrossingDecision | null {
  if (!terrain.hasRiver || !terrain.crossings.length) return null;

  const cfg: V4MovementConfig = state.config;
  const damagedSet = new Set(state.damagedCrossings);
  const options: CrossingChoice[] = [];

  const ownRadius = Math.max(4, formation.width * 0.5);
  const halfRiver = terrain.riverHalfWidth + 6;
  const ownSide = Math.sign(fromZ - terrain.getRiverCenterZ(fromX)) || 1;

  for (const c of terrain.crossings) {
    const entryZ = c.z + ownSide * halfRiver;
    const exitZ = c.z - ownSide * halfRiver;

    const approachDist = dist(fromX, fromZ, c.x, entryZ);
    const crossDist = dist(c.x, entryZ, c.x, exitZ);
    const exitDist = dist(c.x, exitZ, toX, toZ);
    const rawDistance = approachDist + crossDist + exitDist;

    const segApproach = sampleSegment(terrain, fromX, fromZ, c.x, entryZ, 4);
    const segExit = sampleSegment(terrain, c.x, exitZ, toX, toZ, 4);
    const damaged = damagedSet.has(c.id) || (segApproach.blocked && segExit.blocked);

    // Footprint compression penalty when crossing is narrower than formation.
    const widthRatio = ownRadius / Math.max(2, c.width * 0.5);
    const footprintPenalty = widthRatio > 1 ? (widthRatio - 1) * 32 * cfg.congestionWeight : 0;

    // Slope penalty along approach and exit.
    const slopePenalty = (segApproach.avgSlope + segExit.avgSlope) * 0.5 * 55 * cfg.slopeWeight;

    // Water penalty: shallow fords slow columns relative to dry bridges.
    const waterPenalty =
      (c.isBridge ? 0 : 18 * cfg.shallowWaterWeight) +
      (segApproach.shallowFraction + segExit.shallowFraction) * 0.5 * 20 * cfg.shallowWaterWeight;

    // Cover bonus: prefer approaches/exits offering forest concealment.
    const coverBonus = (segApproach.avgCover + segExit.avgCover) * 0.5 * 36 * cfg.coverWeight;

    // Occupied-lane penalty: count friendly formations near/on/queued for this crossing.
    let friendlyNear = 0;
    let opposingStream = 0;
    // Physical queue telemetry includes both armies. A planner may count
    // only its own column. Hostile pressure comes from observedThreat.
    const qLen = (state.queues[c.id] ?? []).filter(
      (idx) =>
        idx !== formation.index &&
        allies.some((a) => a.index === idx && a.armyId === formation.armyId && a.aliveCount > 0),
    ).length;
    for (const ally of allies) {
      if (ally === formation || !ally.aliveCount) continue;
      if (ally.armyId !== formation.armyId) continue;
      const dCross = dist(ally.centroidX, ally.centroidZ, c.x, c.z);
      if (dCross < c.width + 28) {
        friendlyNear += ally.isRouting ? 1.5 : 1.0;
        const allySide = Math.sign(ally.centroidZ - c.z);
        if (allySide !== 0 && allySide !== ownSide && Math.abs(ally.centroidZ - c.z) < halfRiver + 18) {
          opposingStream += 1;
        }
      } else if (Math.abs(ally.movement.gateX - c.x) <= c.width * 0.65 && ally.movement.gateSide !== 0) {
        friendlyNear += 0.75;
      }
    }
    const occupiedLanePenalty = (friendlyNear * 22 + qLen * 18) * cfg.occupiedLaneWeight;

    // Bottleneck penalty: narrow crossings amplify queue and opposing-stream delays.
    const narrowFactor = Math.max(1, 24 / Math.max(4, c.width));
    const bottleneckPenalty = (qLen * 16 + opposingStream * 30) * narrowFactor * cfg.congestionWeight;

    // Observed threat penalty (ONLY uses already-observed contact, zero extra vision).
    let contestedPenalty = 0;
    if (observedThreat) {
      const threatDist = dist(observedThreat.x, observedThreat.z, c.x, c.z);
      if (threatDist < c.width + 55) {
        const proximity = Math.max(0, 1 - threatDist / (c.width + 55));
        contestedPenalty = proximity * 65 * cfg.contestedThreatWeight;
      }
    }

    const effectiveCost = damaged
      ? 1e6 + rawDistance
      : Math.max(
          1,
          rawDistance +
            footprintPenalty +
            slopePenalty +
            waterPenalty +
            occupiedLanePenalty +
            bottleneckPenalty +
            contestedPenalty -
            coverBonus,
        );

    options.push({
      crossingId: c.id,
      x: c.x,
      z: c.z,
      width: c.width,
      isBridge: c.isBridge,
      rawDistance,
      footprintPenalty,
      slopePenalty,
      waterPenalty,
      coverBonus,
      occupiedLanePenalty,
      bottleneckPenalty,
      contestedPenalty,
      damaged,
      effectiveCost,
    });
  }

  // Deterministic tie-break: effectiveCost, then rawDistance, then crossingId.
  const sorted = options
    .slice()
    .sort(
      (a, b) =>
        a.effectiveCost - b.effectiveCost ||
        a.rawDistance - b.rawDistance ||
        (a.crossingId === b.crossingId ? 0 : a.crossingId < b.crossingId ? -1 : 1),
    );
  const shortest = options.reduce((best, cur) =>
    cur.rawDistance < best.rawDistance ||
    (cur.rawDistance === best.rawDistance && cur.crossingId < best.crossingId)
      ? cur
      : best,
  );
  const chosen = sorted[0];
  if (chosen.damaged) return null;
  const switchedFromShortest = chosen.crossingId !== shortest.crossingId;

  let reason = 'shortest-clear';
  if (switchedFromShortest) {
    if (shortest.damaged) reason = `shortest-damaged:${shortest.crossingId}->${chosen.crossingId}`;
    else if (shortest.contestedPenalty > 20)
      reason = `shortest-contested:${shortest.crossingId}->${chosen.crossingId}`;
    else if (shortest.occupiedLanePenalty + shortest.bottleneckPenalty > 30)
      reason = `shortest-congested:${shortest.crossingId}->${chosen.crossingId}`;
    else if (shortest.footprintPenalty > 15)
      reason = `shortest-narrow:${shortest.crossingId}->${chosen.crossingId}`;
    else reason = `lower-effective-cost:${shortest.crossingId}->${chosen.crossingId}`;
  }

  return { chosen, shortest, switchedFromShortest, reason, options: sorted };
}

/**
 * Mark or unmark a crossing as damaged/blocked (e.g., blown bridge or collapsed span).
 */
export function setCrossingDamaged(state: V4MovementState, crossingId: string, damaged: boolean): void {
  const idx = state.damagedCrossings.indexOf(crossingId);
  if (damaged && idx < 0) state.damagedCrossings.push(crossingId);
  else if (!damaged && idx >= 0) state.damagedCrossings.splice(idx, 1);
}

/**
 * Choose the best crossing for a formation under V4 route planning,
 * honoring crossing commitment windows to prevent oscillation.
 */
export function selectV4Crossing(
  w: BattleSimulation,
  f: Group,
  goalX: number,
  goalZ: number,
  state: V4MovementState,
  observedThreat?: { x: number; z: number } | null,
): CrossingPoint | undefined {
  const t = w.terrain;
  if (!t.hasRiver || t.enclosure || t.hasFortifications || !t.crossings.length) return undefined;

  const key = String(f.index);
  const prev = state.crossings[key];
  const damagedSet = new Set(state.damagedCrossings);
  // Once a formation is on the deck, let the rear files clear behind the
  // guide. Never turn it broadside in midstream due to a queue update.
  if (f.movement.gateSide) {
    const crossing = t.crossings.find((c) => c.x === f.movement.gateX);
    if (
      crossing &&
      Math.min(Math.abs(f.anchorZ - crossing.z), Math.abs(f.centroidZ - crossing.z)) <=
        t.riverHalfWidth + 6 + f.depth / 2
    )
      return crossing;
    if (!crossing || damagedSet.has(crossing.id)) f.movement.gateSide = 0;
  }

  // If already committed to a non-damaged crossing, stay committed unless expired.
  if (prev && w.tick < prev.committedUntil && !damagedSet.has(prev.crossingId)) {
    const existing = t.crossings.find((c) => c.id === prev.crossingId);
    if (existing) return existing;
  }

  const decision = evaluateCrossingOptions(
    t,
    f.centroidX,
    f.centroidZ,
    goalX,
    goalZ,
    f,
    w.formations,
    state,
    observedThreat,
  );
  if (!decision) {
    delete state.crossings[key];
    return undefined;
  }
  const prior = prev && decision.options.find((c) => c.crossingId === prev.crossingId);
  state.metrics.routesPlanned++;
  // An expiring reservation isn't itself a reason to turn a column around.
  // Require a material (18%) saving while still on the approach.
  if (
    prior &&
    !prior.damaged &&
    prior.crossingId !== decision.chosen.crossingId &&
    decision.chosen.effectiveCost >= prior.effectiveCost * 0.82
  ) {
    prev.committedUntil = w.tick + state.config.crossingCommitTicks;
    return t.crossings.find((c) => c.id === prior.crossingId);
  }
  if (f.movement.gateSide && f.movement.gateX !== decision.chosen.x) f.movement.gateSide = 0;
  if (decision.switchedFromShortest) {
    state.metrics.alternateCrossingsChosen++;
    state.metrics.shortestAvoidedCount++;
    if (decision.shortest.damaged) state.metrics.damagedReroutes++;
  }

  state.crossings[key] = {
    crossingId: decision.chosen.crossingId,
    committedUntil: w.tick + state.config.crossingCommitTicks,
    lastPhase: prev?.lastPhase ?? f.movement.phase,
    oscillations: prev?.oscillations ?? 0,
    lastTransitionTick: prev?.lastTransitionTick ?? w.tick,
  };

  return t.crossings.find((c) => c.id === decision.chosen.crossingId);
}
