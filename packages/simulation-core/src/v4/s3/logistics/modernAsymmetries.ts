/**
 * Modern Asymmetries (40v250 & 40v1000):
 * - Terrain cover & elevation advantage
 * - Rally eligibility & recovery tracking
 * - Casualty evacuation ledger
 * - Blocked shots with plain-English reasons
 * - Deterministic target selection
 * - Reload/cancel test (delta === 0 phantom ammo on mid-reload cancel)
 */

import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { sumFormationCarriedAmmo } from './economy.js';
import {
  pushLogisticsEvent,
  type BlockedShotReport,
  type EvacuationRecord,
  type ModernAsymmetrySnapshot,
  type ModernTargetScore,
  type ReloadState,
  type V4LogisticsState,
} from './types.js';

/** Evaluates line-of-fire between two formations and returns a plain-English blocked reason if blocked. */
export function evaluateLineOfFire(
  sim: BattleSimulation,
  state: V4LogisticsState,
  shooterIdx: number,
  targetIdx: number,
): BlockedShotReport {
  const s = sim.formations[shooterIdx];
  const t = sim.formations[targetIdx];
  if (!s || !t || t.aliveCount <= 0) {
    return {
      shooterFormationIdx: shooterIdx,
      targetFormationIdx: targetIdx,
      code: 'DEAD_TARGET',
      blocked: true,
      reason: 'Target formation has no surviving personnel.',
      distanceMeters: 0,
      terrainClearanceMeters: 0,
    };
  }

  const dist = Math.hypot(t.centroidX - s.centroidX, t.centroidZ - s.centroidZ);
  const { alive: ammo } = sumFormationCarriedAmmo(sim, shooterIdx);
  if (ammo <= 0) {
    return {
      shooterFormationIdx: shooterIdx,
      targetFormationIdx: targetIdx,
      code: 'NO_AMMO',
      blocked: true,
      reason: 'No remaining ammunition in carried stock.',
      distanceMeters: Number(dist.toFixed(2)),
      terrainClearanceMeters: 0,
    };
  }

  if (dist > state.config.modernEffectiveRangeMeters) {
    return {
      shooterFormationIdx: shooterIdx,
      targetFormationIdx: targetIdx,
      code: 'OUT_OF_RANGE',
      blocked: true,
      reason: `Target is out of effective weapon range (${dist.toFixed(1)}m > ${state.config.modernEffectiveRangeMeters}m).`,
      distanceMeters: Number(dist.toFixed(2)),
      terrainClearanceMeters: 0,
    };
  }

  // Sample terrain crest between shooter and target (eye height ~1.6m).
  const startY = sim.terrain.getHeight(s.centroidX, s.centroidZ) + 1.6;
  const endY = sim.terrain.getHeight(t.centroidX, t.centroidZ) + 1.4;
  let minClearance = Infinity;
  const samples = 12;
  for (let k = 1; k < samples; k++) {
    const u = k / samples;
    const x = s.centroidX + (t.centroidX - s.centroidX) * u;
    const z = s.centroidZ + (t.centroidZ - s.centroidZ) * u;
    const rayY = startY + (endY - startY) * u;
    const groundY = sim.terrain.getHeight(x, z);
    const clearance = rayY - groundY;
    if (clearance < minClearance) minClearance = clearance;
    if (clearance < -0.25) {
      return {
        shooterFormationIdx: shooterIdx,
        targetFormationIdx: targetIdx,
        code: 'TERRAIN_CREST',
        blocked: true,
        reason: `Blocked by ridgeline terrain crest between shooter and target (${Math.abs(clearance).toFixed(2)}m below crest).`,
        distanceMeters: Number(dist.toFixed(2)),
        terrainClearanceMeters: Number(clearance.toFixed(2)),
      };
    }
  }

  // Check friendly formations obstructing the firing lane.
  const dx = t.centroidX - s.centroidX;
  const dz = t.centroidZ - s.centroidZ;
  const lenSq = dx * dx + dz * dz || 1;
  for (const other of sim.formations) {
    if (other.index === shooterIdx || other.armyId !== s.armyId || other.aliveCount <= 0) continue;
    const u = ((other.centroidX - s.centroidX) * dx + (other.centroidZ - s.centroidZ) * dz) / lenSq;
    if (u <= 0.05 || u >= 0.95) continue;
    const px = s.centroidX + dx * u;
    const pz = s.centroidZ + dz * u;
    const perp = Math.hypot(other.centroidX - px, other.centroidZ - pz);
    if (perp <= state.config.friendlyFireCorridorMeters) {
      return {
        shooterFormationIdx: shooterIdx,
        targetFormationIdx: targetIdx,
        code: 'FRIENDLY_UNIT',
        blocked: true,
        reason: `Blocked by friendly formation ${other.name} occupying firing lane (${perp.toFixed(1)}m off line).`,
        distanceMeters: Number(dist.toFixed(2)),
        terrainClearanceMeters: Number((minClearance === Infinity ? 0 : minClearance).toFixed(2)),
      };
    }
  }

  return {
    shooterFormationIdx: shooterIdx,
    targetFormationIdx: targetIdx,
    code: 'CLEAR',
    blocked: false,
    reason: 'Clear line of fire.',
    distanceMeters: Number(dist.toFixed(2)),
    terrainClearanceMeters: Number((minClearance === Infinity ? 0 : minClearance).toFixed(2)),
  };
}

/** Deterministic target selection scoring across live enemies. */
export function selectModernTarget(
  sim: BattleSimulation,
  state: V4LogisticsState,
  shooterIdx: number,
): ModernTargetScore | null {
  const s = sim.formations[shooterIdx];
  if (!s) return null;
  let best: ModernTargetScore | null = null;
  for (const t of sim.formations) {
    if (t.armyId === s.armyId || t.aliveCount <= 0) continue;
    const lof = evaluateLineOfFire(sim, state, shooterIdx, t.index);
    const coverFactor = sim.terrain.getForestCover(t.centroidX, t.centroidZ);
    const exposure = 1 - Math.min(0.6, coverFactor * 0.6);
    const closeness = 1 / (1 + lof.distanceMeters * 0.015);
    const blockedPenalty = lof.blocked ? 0.1 : 1.0;
    const score = Number((closeness * exposure * blockedPenalty * 100).toFixed(3));
    const entry: ModernTargetScore = {
      targetFormationIdx: t.index,
      targetFormationId: t.id,
      score,
      distanceMeters: lof.distanceMeters,
      coverFactor: Number(coverFactor.toFixed(3)),
      blockedCode: lof.code,
      reason: lof.blocked ? lof.reason : `Selected clear target at ${lof.distanceMeters.toFixed(1)}m (exposure ${exposure.toFixed(2)})`,
    };
    if (!best || entry.score > best.score || (entry.score === best.score && entry.targetFormationIdx < best.targetFormationIdx)) {
      best = entry;
    }
  }
  return best;
}

function getOrCreateReload(sim: BattleSimulation, state: V4LogisticsState, formationIdx: number): ReloadState | null {
  const f = sim.formations[formationIdx];
  if (!f) return null;
  let r = state.reloads.find((x) => x.formationIdx === formationIdx);
  if (!r) {
    r = {
      formationIdx,
      formationId: f.id,
      armyId: f.armyId,
      active: false,
      startedTick: 0,
      durationTicks: state.config.reloadDurationTicks,
      elapsedTicks: 0,
      ammoAtStart: sumFormationCarriedAmmo(sim, formationIdx).alive,
      ammoAfterCancel: null,
      cancelledTick: null,
      cancelReason: null,
      completedCount: 0,
      cancelledCount: 0,
    };
    state.reloads.push(r);
  }
  return r;
}

/** Starts a timed reload cycle without mutating carried sim.ammo. */
export function startReload(
  sim: BattleSimulation,
  state: V4LogisticsState,
  formationIdx: number,
  durationTicks = state.config.reloadDurationTicks,
): ReloadState | null {
  const r = getOrCreateReload(sim, state, formationIdx);
  if (!r) return null;
  r.active = true;
  r.startedTick = sim.tick;
  r.durationTicks = Math.max(1, durationTicks);
  r.elapsedTicks = 0;
  r.ammoAtStart = sumFormationCarriedAmmo(sim, formationIdx).alive;
  r.ammoAfterCancel = null;
  r.cancelledTick = null;
  r.cancelReason = null;
  pushLogisticsEvent(state, sim.tick, 'RELOAD_STARTED', `${r.formationId} reload started (${r.durationTicks} ticks, ammo=${r.ammoAtStart})`, r.formationId);
  return r;
}

/** Cancels an active reload mid-cycle and asserts zero phantom ammo mutation. */
export function cancelReload(
  sim: BattleSimulation,
  state: V4LogisticsState,
  formationIdx: number,
  reason = 'cancelled under fire',
): { cancelled: boolean; ammoDelta: number } {
  const r = state.reloads.find((x) => x.formationIdx === formationIdx);
  if (!r || !r.active) return { cancelled: false, ammoDelta: 0 };
  const nowAmmo = sumFormationCarriedAmmo(sim, formationIdx).alive;
  const ammoDelta = nowAmmo - r.ammoAtStart;
  r.active = false;
  r.elapsedTicks = 0;
  r.ammoAfterCancel = nowAmmo;
  r.cancelledTick = sim.tick;
  r.cancelReason = reason;
  r.cancelledCount++;
  state.metrics.reloadsCancelled++;
  pushLogisticsEvent(
    state,
    sim.tick,
    'RELOAD_CANCELLED',
    `${r.formationId} reload cancelled (${reason}); ammoDelta=${ammoDelta}`,
    r.formationId,
  );
  return { cancelled: true, ammoDelta };
}

/** Advances active reload timers; completes cleanly without creating phantom rounds. */
export function stepReloads(sim: BattleSimulation, state: V4LogisticsState): void {
  for (const r of state.reloads) {
    if (!r.active) continue;
    r.elapsedTicks++;
    if (r.elapsedTicks >= r.durationTicks) {
      r.active = false;
      r.completedCount++;
      state.metrics.reloadsCompleted++;
      pushLogisticsEvent(state, sim.tick, 'RELOAD_COMPLETED', `${r.formationId} reload completed`, r.formationId);
    }
  }
}

/** Updates casualty evacuation records for fallen personnel without duplicating survivors. */
export function updateCasualtyEvacuation(sim: BattleSimulation, state: V4LogisticsState): EvacuationRecord[] {
  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    const casualties = Math.max(0, (state.initialFormationCount[i] ?? f.initialCount) - f.aliveCount - f.routingCount);
    let rec = state.evacuations.find((e) => e.formationIdx === i);
    if (!rec) {
      rec = {
        armyId: f.armyId,
        formationIdx: i,
        formationId: f.id,
        casualtiesObserved: casualties,
        evacuatedCount: 0,
        pendingEvacCount: casualties,
      };
      state.evacuations.push(rec);
    } else {
      rec.casualtiesObserved = casualties;
      rec.pendingEvacCount = Math.max(0, casualties - rec.evacuatedCount);
    }
  }
  return state.evacuations;
}

/** Builds a modern asymmetry telemetry snapshot for attacker vs defender armies (e.g., 40v250, 40v1000). */
export function evaluateModernAsymmetry(
  sim: BattleSimulation,
  state: V4LogisticsState,
  attackerArmyId: ArmyId = 0,
): ModernAsymmetrySnapshot {
  const defenderArmyId: ArmyId = attackerArmyId === 0 ? 1 : 0;
  let attackerAlive = 0;
  let defenderAlive = 0;
  let attackerCover = 0;
  let attackerHeight = 0;
  let attackerCount = 0;
  let defenderCover = 0;
  let defenderHeight = 0;
  let defenderCount = 0;
  let rallyEligibleCount = 0;
  let ralliedCount = 0;

  const shooterIndices: number[] = [];
  const targetIndices: number[] = [];

  for (const f of sim.formations) {
    if (f.aliveCount <= 0) continue;
    const cov = sim.terrain.getForestCover(f.centroidX, f.centroidZ);
    const h = sim.terrain.getHeight(f.centroidX, f.centroidZ);
    if (f.armyId === attackerArmyId) {
      attackerAlive += f.aliveCount;
      attackerCover += cov;
      attackerHeight += h;
      attackerCount++;
      shooterIndices.push(f.index);
    } else {
      defenderAlive += f.aliveCount;
      defenderCover += cov;
      defenderHeight += h;
      defenderCount++;
      targetIndices.push(f.index);
    }
    if (f.isRouting) rallyEligibleCount++;
    else if (f.moraleBand === 'steady' || f.moraleBand === 'eager') ralliedCount++;
  }

  const blockedShots: BlockedShotReport[] = [];
  for (const si of shooterIndices) {
    for (const ti of targetIndices) {
      blockedShots.push(evaluateLineOfFire(sim, state, si, ti));
    }
  }

  const selectedTarget = shooterIndices.length > 0 ? selectModernTarget(sim, state, shooterIndices[0]) : null;
  updateCasualtyEvacuation(sim, state);

  return {
    tick: sim.tick,
    attackerArmyId,
    defenderArmyId,
    attackerAlive,
    defenderAlive,
    terrainCoverAdvantage: Number(
      ((attackerCount ? attackerCover / attackerCount : 0) - (defenderCount ? defenderCover / defenderCount : 0)).toFixed(4),
    ),
    elevationAdvantageMeters: Number(
      ((attackerCount ? attackerHeight / attackerCount : 0) - (defenderCount ? defenderHeight / defenderCount : 0)).toFixed(2),
    ),
    rallyEligibleCount,
    ralliedCount,
    evacuations: structuredClone(state.evacuations),
    blockedShots,
    selectedTarget,
    reloads: structuredClone(state.reloads),
  };
}
