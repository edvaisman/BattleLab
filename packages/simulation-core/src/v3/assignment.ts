import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import type { Company, MissionState } from './state.js';
import type { Assignment } from './fieldState.js';
import { request } from './schedule.js';

/** A direction of travel still needs map bounds when there is no scoring
 * area. This envelope never enters the score, observer data or renderer. */
export function movementArea(w: BattleSimulation, s: MissionState, post: number) {
  return s.score.zones[post] ?? { x: 0, z: 0, radius: w.terrain.halfW + w.terrain.halfD };
}

export function ready(f: Group, g: Company) {
  const p = g.rally?.phase;
  if (p === 'retreating' || p === 'recovering' || p === 'reforming' || p === 'withdrawn') return false;
  return !!f.aliveCount && !f.isRouting && !g.lock;
}
export const line = (g: Company) =>
  !g.profile.rider && !g.crews.length && (g.profile.panel || g.profile.role === 'team');

/** Commands allocate responsibility, not an individual's action. The same
 * order arbiter, legal actions and delays apply after a reassignment. */
export function assign(w: BattleSimulation, s: MissionState, f: Group, order: Assignment) {
  const g = s.groups[f.index],
    field = g.field!;
  if (!ready(f, g)) return false;
  field.order = order;
  field.maneuver = null;
  field.leg = null;
  field.staging = null;
  field.station = null;
  field.clearLeg = null;
  field.handedOver = false;
  g.goalX = order.x;
  g.goalZ = order.z;
  g.assignedAt = w.tick;
  if (w.tick > 0) {
    g.reassignments++;
    field.stats.changes++;
    f.movement.traceTick = -1;
    f.movement.trace = [];
    request(s.queue, f.index, w.tick);
  }
  return true;
}
