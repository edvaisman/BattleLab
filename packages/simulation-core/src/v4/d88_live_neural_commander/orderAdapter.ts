import type { ArmyId, TacticalStance } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { classifySector, type D88SideFrame } from './liveObserver.js';
import type { D84CommanderDecision } from './types.js';

export interface D88OrderAdapterResult {
  ordersIssued: number;
  formationsUpdated: number;
}

function clampCoord(v: number, limit: number): number {
  if (v < -limit) return -limit;
  if (v > limit) return limit;
  return v;
}

function localToWorld(
  frame: D88SideFrame,
  forwardMeters: number,
  rightMeters: number,
  bound: number,
): { x: number; z: number } {
  const x = frame.objX + frame.fwdX * forwardMeters + frame.rightX * rightMeters;
  const z = frame.objZ + frame.fwdZ * forwardMeters + frame.rightZ * rightMeters;
  return { x: clampCoord(x, bound), z: clampCoord(z, bound) };
}

/**
 * Translates a D84CommanderDecision into concrete live BattleSimulation
 * platoon orders strictly on `side`'s own formations. Never reads or modifies
 * any enemy formation or mission group.
 */
export function applyDecisionToLiveSim(
  sim: BattleSimulation,
  side: ArmyId,
  decision: D84CommanderDecision,
  frame: D88SideFrame,
): D88OrderAdapterResult {
  const missionState = sim.mission?.current;
  if (!missionState) {
    return { ordersIssued: 0, formationsUpdated: 0 };
  }

  const bound = Math.min(sim.terrain.width, sim.terrain.depth) * 0.45;
  const commit = decision.commitment;
  let ordersIssued = 0;
  let formationsUpdated = 0;

  for (const f of sim.formations) {
    if (f.armyId !== side) continue;
    if (f.aliveCount <= 0 || f.isRouting || f.isShattered) continue;

    const g = missionState.groups[f.index];
    if (!g) continue;

    const sector = classifySector(f.centroidX, f.centroidZ, frame);
    const isMobile =
      g.profile.role === 'warden' ||
      g.profile.role === 'outrider' ||
      f.unitType === 'cavalry';
    const isRanged = f.unitType === 'archers';
    const isReserve = sim.scenario.formations[f.index]?.duty === 'reserve';

    let forwardTarget = 0;
    let rightTarget = sector === 'left' ? -58 : sector === 'right' ? 58 : 0;
    let stance: TacticalStance = 'advance';
    let releaseReserve = false;

    switch (decision.action) {
      case 'hold_center':
        forwardTarget = isRanged ? -48 : isReserve ? -85 : -12;
        rightTarget = sector === 'left' ? -52 : sector === 'right' ? 52 : 0;
        stance = isRanged ? 'skirmish' : 'hold';
        break;

      case 'push_center':
        forwardTarget = isRanged ? -30 : Math.round(14 + 28 * commit);
        rightTarget = sector === 'center' ? 0 : sector === 'left' ? -38 : 38;
        stance = isRanged ? 'skirmish' : commit > 0.72 ? 'charge' : 'advance';
        releaseReserve = commit > 0.78 && isReserve;
        break;

      case 'flank_left':
        if (sector === 'left' || (isMobile && !isReserve)) {
          forwardTarget = Math.round(28 + 38 * commit);
          rightTarget = -112;
          stance = isMobile ? 'flank_left' : 'advance';
        } else if (sector === 'center') {
          forwardTarget = 4;
          rightTarget = -10;
          stance = isRanged ? 'skirmish' : 'hold';
        } else {
          forwardTarget = -16;
          rightTarget = 52;
          stance = 'hold';
        }
        releaseReserve = isMobile && isReserve && commit > 0.7;
        break;

      case 'flank_right':
        if (sector === 'right' || (isMobile && !isReserve)) {
          forwardTarget = Math.round(28 + 38 * commit);
          rightTarget = 112;
          stance = isMobile ? 'flank_right' : 'advance';
        } else if (sector === 'center') {
          forwardTarget = 4;
          rightTarget = 10;
          stance = isRanged ? 'skirmish' : 'hold';
        } else {
          forwardTarget = -16;
          rightTarget = -52;
          stance = 'hold';
        }
        releaseReserve = isMobile && isReserve && commit > 0.7;
        break;

      case 'feint_and_probe': {
        const flankSign = decision.targetSector === 'left' ? -1 : 1;
        if (isMobile || isRanged) {
          forwardTarget = 22;
          rightTarget = flankSign * 96;
          stance = 'skirmish';
        } else {
          forwardTarget = -24;
          rightTarget = sector === 'left' ? -48 : sector === 'right' ? 48 : 0;
          stance = 'hold';
        }
        break;
      }

      case 'screen_and_reserve':
        if (isRanged || f.avgStamina < 0.45 || f.morale < 0.52) {
          forwardTarget = -72;
          stance = 'skirmish';
        } else {
          forwardTarget = -28;
          stance = 'hold';
        }
        rightTarget = sector === 'left' ? -56 : sector === 'right' ? 56 : 0;
        break;

      case 'interdict_supply': {
        const flankSign = decision.targetSector === 'left' ? -1 : 1;
        if (isMobile) {
          forwardTarget = Math.round(78 + 44 * commit);
          rightTarget = flankSign * 124;
          stance = flankSign < 0 ? 'flank_left' : 'flank_right';
          releaseReserve = isReserve;
        } else if (isRanged) {
          forwardTarget = -24;
          rightTarget = flankSign * 38;
          stance = 'skirmish';
        } else {
          forwardTarget = 8;
          rightTarget = sector === 'center' ? 0 : sector === 'left' ? -52 : 52;
          stance = 'hold';
        }
        break;
      }

      case 'coordinated_push':
        forwardTarget = isRanged ? -18 : Math.round(24 + 34 * commit);
        rightTarget = sector === 'left' ? -52 : sector === 'right' ? 52 : 0;
        stance = isRanged ? 'skirmish' : isMobile ? 'charge' : 'advance';
        releaseReserve = isReserve;
        break;
    }

    const pt = localToWorld(frame, forwardTarget, rightTarget, bound);
    f.stance = stance;
    f.flankPhase = 0;
    g.goalX = pt.x;
    g.goalZ = pt.z;
    g.assignedAt = sim.tick;
    if (releaseReserve && !g.released) {
      g.released = true;
    }

    const facing = Math.atan2(pt.x - f.centroidX, pt.z - f.centroidZ);
    if (Number.isFinite(facing)) {
      f.targetFacing = facing;
    }

    formationsUpdated += 1;
    if (decision.action !== (g.intent as string)) {
      ordersIssued += 1;
    }
  }

  return { ordersIssued, formationsUpdated };
}
