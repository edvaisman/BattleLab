/**
 * Distinct Troop Behaviors for V4 Build III Team 5:
 * (a) Foot archer requests relief BEFORE running dry.
 * (b) Mounted archer delays pursuit WITHOUT wasting its last volley.
 * (c) Spears cover relief for requesting foot archers.
 * (d) Cavalry charge checks for a clear exit before committing.
 */

import { UNIT_CATALOG } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { nearestEnemyDistance, sumFormationCarriedAmmo } from './economy.js';
import {
  pushLogisticsEvent,
  type CavalryExitCheck,
  type MountedDelayDecision,
  type ReliefRequest,
  type SpearCoverAssignment,
  type V4LogisticsState,
} from './types.js';

export function isFootArcherFormation(sim: BattleSimulation, formationIdx: number): boolean {
  const f = sim.formations[formationIdx];
  if (!f) return false;
  const def = UNIT_CATALOG[f.unitType];
  return def.role === 'ranged' && f.unitType !== 'modern_light_infantry' && f.unitType !== 'modern_heavy_infantry';
}

export function isMountedArcherFormation(sim: BattleSimulation, formationIdx: number): boolean {
  const f = sim.formations[formationIdx];
  if (!f) return false;
  const placement = sim.scenario.formations[formationIdx];
  return (
    f.unitType === 'cavalry' &&
    (placement?.rider === 'outrider' || f.name.toLowerCase().includes('outrider'))
  );
}

export function isSpearFormation(sim: BattleSimulation, formationIdx: number): boolean {
  const f = sim.formations[formationIdx];
  if (!f) return false;
  return f.unitType === 'spear_phalanx' || UNIT_CATALOG[f.unitType].role === 'polearm';
}

export function isHeavyCavalryFormation(sim: BattleSimulation, formationIdx: number): boolean {
  const f = sim.formations[formationIdx];
  if (!f) return false;
  const placement = sim.scenario.formations[formationIdx];
  return f.unitType === 'cavalry' && placement?.rider !== 'outrider' && !f.name.toLowerCase().includes('outrider');
}

/** (a) Evaluate foot archers and emit relief requests BEFORE carried ammo hits zero. */
export function evaluateFootArcherRelief(sim: BattleSimulation, state: V4LogisticsState): ReliefRequest[] {
  const created: ReliefRequest[] = [];
  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    if (f.aliveCount <= 0 || !isFootArcherFormation(sim, i)) continue;
    const initialAmmo = state.initialFormationAmmo[i] ?? 0;
    if (initialAmmo <= 0) continue;

    const { alive: aliveAmmo } = sumFormationCarriedAmmo(sim, i);
    const ratio = aliveAmmo / initialAmmo;
    const existing = state.reliefRequests.find((r) => r.formationIdx === i);

    if (aliveAmmo === 0 && existing) {
      existing.status = 'DRY';
      continue;
    }

    if (!existing && ratio <= state.config.reliefThresholdRatio) {
      const requestedBeforeDry = aliveAmmo > 0;
      const req: ReliefRequest = {
        formationIdx: i,
        formationId: f.id,
        armyId: f.armyId,
        requestedTick: sim.tick,
        initialAmmo,
        requestedAtAmmo: aliveAmmo,
        ratioAtRequest: Number(ratio.toFixed(4)),
        requestedBeforeDry,
        status: 'REQUESTED',
        coveringFormationIdx: null,
        coveringFormationId: null,
      };
      state.reliefRequests.push(req);
      created.push(req);
      if (requestedBeforeDry) state.metrics.reliefRequestsEarly++;
      else state.metrics.reliefRequestsAfterDry++;

      pushLogisticsEvent(
        state,
        sim.tick,
        'ARCHER_RELIEF_REQUESTED',
        `${f.id} requested relief at ${aliveAmmo}/${initialAmmo} rounds (${(ratio * 100).toFixed(1)}%, beforeDry=${requestedBeforeDry})`,
        f.id,
      );
    } else if (existing && existing.status === 'REQUESTED' && ratio > state.config.reliefThresholdRatio) {
      existing.status = 'RESUPPLIED';
    }
  }
  return created;
}

/** (c) Assign nearest available friendly spear formation to cover each requesting foot archer. */
export function assignSpearCoverForRelief(
  sim: BattleSimulation,
  state: V4LogisticsState,
): SpearCoverAssignment[] {
  const assigned: SpearCoverAssignment[] = [];
  for (const req of state.reliefRequests) {
    if (req.status !== 'REQUESTED') continue;
    const archer = sim.formations[req.formationIdx];
    if (!archer || archer.aliveCount <= 0) continue;

    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < sim.formations.length; i++) {
      const cand = sim.formations[i];
      if (cand.armyId !== req.armyId || cand.aliveCount <= 0 || cand.isRouting) continue;
      if (!isSpearFormation(sim, i)) continue;
      const alreadyCovering = state.spearCovers.some((c) => c.active && c.spearFormationIdx === i);
      if (alreadyCovering) continue;
      const d = Math.hypot(cand.centroidX - archer.centroidX, cand.centroidZ - archer.centroidZ);
      if (d < bestDist && d <= state.config.spearCoverRange) {
        bestDist = d;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      const spear = sim.formations[bestIdx];
      // Screen position sits 14m in front of the archer centroid facing the enemy side.
      const dirZ = req.armyId === 0 ? -1 : 1;
      const cover: SpearCoverAssignment = {
        spearFormationIdx: bestIdx,
        spearFormationId: spear.id,
        archerFormationIdx: req.formationIdx,
        archerFormationId: req.formationId,
        armyId: req.armyId,
        assignedTick: sim.tick,
        distanceToArcher: Number(bestDist.toFixed(2)),
        screenX: archer.centroidX,
        screenZ: archer.centroidZ + dirZ * 14,
        active: true,
      };
      req.coveringFormationIdx = bestIdx;
      req.coveringFormationId = spear.id;
      req.status = 'COVERED';
      state.spearCovers.push(cover);
      assigned.push(cover);
      state.metrics.spearCoversAssigned++;
      pushLogisticsEvent(
        state,
        sim.tick,
        'SPEAR_COVER_ASSIGNED',
        `${spear.id} covering ${archer.id} relief (${bestDist.toFixed(1)}m away)`,
        spear.id,
      );
    }
  }
  return assigned;
}

/** (b) Mounted archer delays pursuit without wasting its last volley. */
export function evaluateMountedArcherDelay(
  sim: BattleSimulation,
  state: V4LogisticsState,
): MountedDelayDecision[] {
  const decisions: MountedDelayDecision[] = [];
  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    if (f.aliveCount <= 0 || !isMountedArcherFormation(sim, i)) continue;
    const { alive: ammoRemaining } = sumFormationCarriedAmmo(sim, i);
    const avgVolleysLeft = f.aliveCount > 0 ? ammoRemaining / f.aliveCount : 0;
    const nearestThreat = nearestEnemyDistance(sim, i);

    let mode: MountedDelayDecision['mode'] = 'ENGAGE_SKIRMISH';
    let lastVolleyPreserved = false;
    let reason = 'Sufficient carried ammo for skirmish';

    if (ammoRemaining === 0) {
      mode = 'WITHDRAW_DRY';
      reason = 'Quivers empty; disengage to resupply';
    } else if (avgVolleysLeft <= state.config.minReserveVolleys) {
      mode = 'DELAY_HOLD_LAST_VOLLEY';
      lastVolleyPreserved = true;
      reason = `Holding pursuit (${avgVolleysLeft.toFixed(2)} volleys/rider <= reserve ${state.config.minReserveVolleys}); preserving last volley`;
      state.metrics.mountedDelaysTriggered++;
      state.metrics.mountedLastVolleysSaved++;
      pushLogisticsEvent(state, sim.tick, 'MOUNTED_DELAY_HOLD', `${f.id}: ${reason}`, f.id);
    }

    const decision: MountedDelayDecision = {
      formationIdx: i,
      formationId: f.id,
      armyId: f.armyId,
      tick: sim.tick,
      aliveCount: f.aliveCount,
      ammoRemaining,
      avgVolleysLeft: Number(avgVolleysLeft.toFixed(3)),
      nearestThreatDist: Number.isFinite(nearestThreat) ? Number(nearestThreat.toFixed(2)) : -1,
      mode,
      lastVolleyPreserved,
      reason,
    };
    const prevIdx = state.mountedDecisions.findIndex((d) => d.formationIdx === i);
    if (prevIdx >= 0) state.mountedDecisions[prevIdx] = decision;
    else state.mountedDecisions.push(decision);
    decisions.push(decision);
  }
  return decisions;
}

/** (d) Cavalry charge clear-exit check across candidate exit arcs beyond target. */
export function evaluateCavalryExitCheck(
  sim: BattleSimulation,
  state: V4LogisticsState,
  cavalryIdx: number,
  targetX: number,
  targetZ: number,
): CavalryExitCheck | null {
  const f = sim.formations[cavalryIdx];
  if (!f || f.aliveCount <= 0) return null;

  const arcs = Math.max(4, state.config.cavalryExitArcs);
  const clearance = state.config.cavalryExitClearanceMeters;
  const blockedReasons: string[] = [];
  let clearRayCount = 0;
  let selectedExitAngleRad: number | null = null;

  // Center exit cone away from incoming charge vector.
  const baseAngle = Math.atan2(targetZ - f.centroidZ, targetX - f.centroidX);
  const halfBoundX = sim.terrain.width * 0.48;
  const halfBoundZ = sim.terrain.depth * 0.48;

  for (let k = 0; k < arcs; k++) {
    const offset = ((k / arcs) - 0.5) * Math.PI * 1.1;
    const angle = baseAngle + offset;
    const endX = targetX + Math.cos(angle) * clearance;
    const endZ = targetZ + Math.sin(angle) * clearance;
    let rayBlocked: string | null = null;

    if (Math.abs(endX) > halfBoundX || Math.abs(endZ) > halfBoundZ) {
      rayBlocked = 'map boundary blocks exit';
    } else if (sim.terrain.hasRiver) {
      const riverZ = sim.terrain.getRiverCenterZ(endX);
      if (Math.abs(endZ - riverZ) <= sim.terrain.riverHalfWidth + 2) {
        const onBridge = sim.terrain.crossings.some(
          (c) => c.isBridge && Math.abs(endX - c.x) <= c.width * 0.5,
        );
        if (!onBridge) rayBlocked = 'unbridged river blocks exit';
      }
    }
    if (!rayBlocked) {
      for (const other of sim.formations) {
        if (other.index === cavalryIdx || other.aliveCount <= 0) continue;
        const d = Math.hypot(other.centroidX - endX, other.centroidZ - endZ);
        if (d < Math.max(12, other.width * 0.5)) {
          rayBlocked = `${other.armyId === f.armyId ? 'friendly' : 'enemy'} formation ${other.id} blocks exit`;
          break;
        }
      }
    }

    if (rayBlocked) {
      if (!blockedReasons.includes(rayBlocked)) blockedReasons.push(rayBlocked);
    } else {
      clearRayCount++;
      if (selectedExitAngleRad === null) selectedExitAngleRad = Number(angle.toFixed(4));
    }
  }

  const clearExitFound = clearRayCount > 0;
  const check: CavalryExitCheck = {
    formationIdx: cavalryIdx,
    formationId: f.id,
    armyId: f.armyId,
    tick: sim.tick,
    targetX,
    targetZ,
    clearExitFound,
    selectedExitAngleRad,
    clearRayCount,
    totalRayCount: arcs,
    decision: clearExitFound ? 'COMMIT' : 'ABORT_NO_EXIT',
    blockedReasons,
  };
  const prevIdx = state.cavalryExitChecks.findIndex((c) => c.formationIdx === cavalryIdx);
  if (prevIdx >= 0) state.cavalryExitChecks[prevIdx] = check;
  else state.cavalryExitChecks.push(check);

  if (clearExitFound) {
    state.metrics.cavalryExitCommits++;
    pushLogisticsEvent(
      state,
      sim.tick,
      'CAVALRY_EXIT_COMMIT',
      `${f.id} charge exit clear (${clearRayCount}/${arcs} rays)`,
      f.id,
    );
  } else {
    state.metrics.cavalryExitAborts++;
    pushLogisticsEvent(
      state,
      sim.tick,
      'CAVALRY_EXIT_ABORT',
      `${f.id} charge aborted: no clear exit (${blockedReasons.join('; ')})`,
      f.id,
    );
  }
  return check;
}
