import type { BattleSimulation } from '../../../BattleSimulation.js';
import { LifecycleState, unpackArmyId, unpackLifecycle } from '../../../types.js';
import { closeCrossing, openCrossing } from './crossingGuard.js';
import type { EngineerEvent, ObstacleWorkState, V4ManeuverState } from './types.js';

const MAX_ENGINEER_EVENTS = 256;

function recordEngineerEvent(state: V4ManeuverState, evt: EngineerEvent): void {
  if (state.engineerEvents.length < MAX_ENGINEER_EVENTS) {
    state.engineerEvents.push(evt);
  }
}

/**
 * Register a blocked crossing/route that requires engineer clearance.
 * Closes the crossing immediately for the hard physical guard until cleared.
 * If the crossing was already permanently cleared in this state, it stays usable.
 */
export function registerBlockedRoute(
  state: V4ManeuverState,
  crossingId: string,
  requiredWork?: number,
  assignedFormationIdx: number | null = null,
): ObstacleWorkState {
  if (state.permanentlyClearedCrossings.includes(crossingId) && state.obstacles[crossingId]?.permanentlyUsable) {
    return state.obstacles[crossingId];
  }
  const existing = state.obstacles[crossingId];
  const req = Math.max(1, requiredWork ?? existing?.requiredWork ?? state.config.defaultEngineerWorkRequired);
  const work: ObstacleWorkState = {
    crossingId,
    status: 'blocked',
    progress: existing && existing.status !== 'cleared' ? existing.progress : 0,
    requiredWork: req,
    assignedFormationIdx: assignedFormationIdx ?? existing?.assignedFormationIdx ?? null,
    interruptCount: existing?.interruptCount ?? 0,
    threatTicks: existing?.threatTicks ?? 0,
    workTicks: existing?.workTicks ?? 0,
    clearedAtTick: null,
    permanentlyUsable: false,
    lastInterruptReason: existing?.lastInterruptReason ?? null,
  };
  state.obstacles[crossingId] = work;
  closeCrossing(state, crossingId);
  return work;
}

/**
 * Assign an engineer formation to clear a registered blocked crossing.
 */
export function assignEngineerGroup(
  state: V4ManeuverState,
  crossingId: string,
  formationIdx: number,
): boolean {
  const work = state.obstacles[crossingId];
  if (!work || work.permanentlyUsable) return false;
  work.assignedFormationIdx = formationIdx;
  return true;
}

/**
 * Advance all active engineer obstacle-clearance jobs by one simulation tick.
 *
 * Rules:
 *  - Work progresses only when the assigned engineer group has alive members
 *    within `engineerWorkRadius` of the blocked crossing center.
 *  - Distant hostile presence (`engineerInterruptRadius` < d <= `engineerThreatRadius`)
 *    slows work to `underThreatWorkMultiplier` and records `threatTicks`.
 *  - Direct enemy contact (hostile alive agent within `engineerInterruptRadius`),
 *    melee engagement (`engagedCount > 0`), or routing/retreat (`isRouting`)
 *    immediately interrupts work while preserving partial progress.
 *  - Once threat clears and engineers resume in range, progress continues from
 *    where it paused.
 *  - On completion (`progress >= requiredWork`), the route is marked
 *    `permanentlyUsable = true`, reopened in `closedCrossings` and
 *    `v4Movement.damagedCrossings`, and remains usable for subsequent missions.
 */
export function stepEngineers(sim: BattleSimulation, state: V4ManeuverState): void {
  const t = sim.terrain;
  const {
    engineerWorkRadius,
    engineerThreatRadius,
    engineerInterruptRadius,
    underThreatWorkMultiplier,
  } = state.config;
  const workR2 = engineerWorkRadius * engineerWorkRadius;
  const threatR2 = engineerThreatRadius * engineerThreatRadius;
  const interruptR2 = engineerInterruptRadius * engineerInterruptRadius;

  for (const work of Object.values(state.obstacles)) {
    if (work.permanentlyUsable || work.status === 'cleared') continue;
    if (work.assignedFormationIdx === null) continue;

    const eng = sim.formations[work.assignedFormationIdx];
    const crossing = t.crossings.find((c) => c.id === work.crossingId);
    if (!eng || !eng.aliveCount || !crossing) {
      if (work.status === 'clearing') {
        work.status = 'interrupted';
        work.interruptCount++;
        work.lastInterruptReason = !eng || !eng.aliveCount ? 'engineers_destroyed' : 'crossing_missing';
        recordEngineerEvent(state, {
          tick: sim.tick,
          crossingId: work.crossingId,
          formationIdx: work.assignedFormationIdx,
          event: 'interrupted',
          progress: work.progress,
          requiredWork: work.requiredWork,
          detail: work.lastInterruptReason,
        });
      }
      continue;
    }

    // Check if engineer group is retreating/routing or directly engaged.
    if (eng.isRouting) {
      if (work.status !== 'interrupted') {
        work.status = 'interrupted';
        work.interruptCount++;
        work.lastInterruptReason = 'engineer_routing';
        recordEngineerEvent(state, {
          tick: sim.tick,
          crossingId: work.crossingId,
          formationIdx: eng.index,
          event: 'interrupted',
          progress: work.progress,
          requiredWork: work.requiredWork,
          detail: 'engineer_routing',
        });
      }
      continue;
    }

    const dx = eng.centroidX - crossing.x;
    const dz = eng.centroidZ - crossing.z;
    if (dx * dx + dz * dz > workR2) {
      if (work.status === 'clearing') {
        work.status = 'interrupted';
        work.interruptCount++;
        work.lastInterruptReason = 'out_of_work_radius';
        recordEngineerEvent(state, {
          tick: sim.tick,
          crossingId: work.crossingId,
          formationIdx: eng.index,
          event: 'interrupted',
          progress: work.progress,
          requiredWork: work.requiredWork,
          detail: 'out_of_work_radius',
        });
      }
      continue;
    }

    // Measure closest hostile alive agent to the work site / engineer group.
    const enemyArmy = eng.armyId ^ 1;
    let nearestEnemyD2 = Infinity;
    const kinA = sim.kinematicsA;
    const idPack = sim.identityPacked;
    for (let i = 0; i < sim.agentCount; i++) {
      const packed = idPack[i];
      if (unpackLifecycle(packed) !== LifecycleState.ALIVE) continue;
      if (unpackArmyId(packed) !== enemyArmy) continue;
      const ex = kinA[i * 4];
      const ez = kinA[i * 4 + 1];
      const dCross2 = (ex - crossing.x) ** 2 + (ez - crossing.z) ** 2;
      const dEng2 = (ex - eng.centroidX) ** 2 + (ez - eng.centroidZ) ** 2;
      const d2 = dCross2 < dEng2 ? dCross2 : dEng2;
      if (d2 < nearestEnemyD2) nearestEnemyD2 = d2;
    }

    // Enemy contact interruption check.
    if (eng.engagedCount > 0 || nearestEnemyD2 <= interruptR2) {
      const reason = eng.engagedCount > 0 ? 'enemy_melee_contact' : 'enemy_within_interrupt_radius';
      if (work.status !== 'interrupted') {
        work.status = 'interrupted';
        work.interruptCount++;
        work.lastInterruptReason = reason;
        recordEngineerEvent(state, {
          tick: sim.tick,
          crossingId: work.crossingId,
          formationIdx: eng.index,
          event: 'interrupted',
          progress: work.progress,
          requiredWork: work.requiredWork,
          detail: reason,
        });
      }
      continue;
    }

    // Transition from blocked/interrupted -> clearing.
    const prevStatus = work.status;
    work.status = 'clearing';
    if (prevStatus === 'blocked') {
      recordEngineerEvent(state, {
        tick: sim.tick,
        crossingId: work.crossingId,
        formationIdx: eng.index,
        event: 'started',
        progress: work.progress,
        requiredWork: work.requiredWork,
        detail: 'clearance_started',
      });
    } else if (prevStatus === 'interrupted') {
      recordEngineerEvent(state, {
        tick: sim.tick,
        crossingId: work.crossingId,
        formationIdx: eng.index,
        event: 'resumed',
        progress: work.progress,
        requiredWork: work.requiredWork,
        detail: 'resumed_from_partial_progress',
      });
    }

    const underThreat = nearestEnemyD2 <= threatR2;
    const rate = underThreat ? underThreatWorkMultiplier : 1.0;
    if (underThreat) {
      work.threatTicks++;
      if (work.threatTicks === 1) {
        recordEngineerEvent(state, {
          tick: sim.tick,
          crossingId: work.crossingId,
          formationIdx: eng.index,
          event: 'working_under_threat',
          progress: work.progress,
          requiredWork: work.requiredWork,
          detail: `reduced_rate_${underThreatWorkMultiplier}`,
        });
      }
    }

    work.workTicks++;
    work.progress = Math.min(work.requiredWork, work.progress + rate);

    if (work.progress >= work.requiredWork) {
      work.status = 'cleared';
      work.permanentlyUsable = true;
      work.clearedAtTick = sim.tick;
      if (!state.permanentlyClearedCrossings.includes(work.crossingId)) {
        state.permanentlyClearedCrossings.push(work.crossingId);
      }
      openCrossing(state, work.crossingId);
      if (sim.v4Movement) {
        sim.v4Movement.damagedCrossings = sim.v4Movement.damagedCrossings.filter(
          (id) => id !== work.crossingId,
        );
      }
      recordEngineerEvent(state, {
        tick: sim.tick,
        crossingId: work.crossingId,
        formationIdx: eng.index,
        event: 'cleared',
        progress: work.progress,
        requiredWork: work.requiredWork,
        detail: 'route_permanently_usable',
      });
    }
  }
}

/**
 * Re-apply permanently cleared crossings on a fresh mission state sharing the
 * same maneuver snapshot so cleared routes stay usable for the next mission.
 */
export function applyPermanentClearedRoutes(sim: BattleSimulation, state: V4ManeuverState): void {
  for (const cId of state.permanentlyClearedCrossings) {
    openCrossing(state, cId);
    if (sim.v4Movement) {
      sim.v4Movement.damagedCrossings = sim.v4Movement.damagedCrossings.filter((id) => id !== cId);
    }
  }
}
