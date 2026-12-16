import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { PlannedAssignment } from './armyGeneral.js';
import { assign, ready } from './assignment.js';
import { note } from './fieldState.js';
import type { GeneralView } from './generalView.js';
import { distance2 } from './numeric.js';
import { record, type MissionState } from './state.js';

/** Build the next search orders without mutating the other side's view.
 * Local command and the reports-only general share the same dated signal.
 * Full-board mode can distribute groups between several known positions. */
export function encounterOrders(w: BattleSimulation, s: MissionState, side: ArmyId, view?: GeneralView) {
  const town = w.scenario.mission!.district;
  const report = s.reports[side];
  const full = view?.vision === 'full-board';
  const contacts = view
    ? view.groups.filter((g) => g.relation === 'other' && g.people && !g.retreating)
    : report
      ? [report.front ?? report]
      : [];
  const jobs: PlannedAssignment[] = [];
  const loads = contacts.map(() => 0);
  for (const f of w.formations) {
    if (f.armyId !== side) continue;
    const g = s.groups[f.index],
      v = g.field!;
    if (!ready(f, g) || v.maneuver || v.front || g.intent === 'commit' || g.intent === 'recover') continue;
    const reserve = !g.released;
    if (reserve && !contacts.length && w.tick < 400) continue;
    const age = w.tick - v.order.tick;
    if (!reserve && age < 80 && (!full || v.order.tick > 0)) continue;
    const near = distance2(g.goalX - f.centroidX, g.goalZ - f.centroidZ) < Math.max(7, f.depth * 0.6);
    let x: number, z: number, reason: string;
    if (contacts.length) {
      let cost = Infinity,
        chosen = 0;
      for (let i = 0; i < contacts.length; i++) {
        const p = contacts[i];
        // Prefer nearby observations, but let a neighbour cover a busy lane.
        const distance = distance2(p.x - f.centroidX, p.z - f.centroidZ);
        const rank = distance + loads[i] * Math.max(12, f.width * 0.55);
        if (rank < cost) {
          cost = rank;
          chosen = i;
        }
      }
      loads[chosen]++;
      const p = contacts[chosen];
      const offset = g.lane * Math.min(20, f.width * 0.7 + 4);
      x = p.x + (town ? 0 : offset);
      z = p.z;
      if (!reserve && !g.stuck && distance2(g.goalX - x, g.goalZ - z) < 8) continue;
      reason = full
        ? 'Cover an open approach to a known group'
        : 'Respond to the sighting from ' + w.formations[report!.source].name;
    } else {
      if (!reserve && !near && !g.stuck && age < 1200) continue;
      const phase = g.reassignments % 4;
      const sign = (g.lane < 0 ? -1 : 1) * (phase < 2 ? 1 : -1);
      const origin = Math.sign(g.homeZ) || (side === 0 ? 1 : -1);
      const across = Math.min(60, w.terrain.halfW * 0.48);
      x = sign * (town ? 60 : across * (0.3 + 0.7 * Math.abs(g.lane)));
      z = phase % 2 ? 0 : (phase ? origin : -origin) * (town ? 60 : Math.min(60, w.terrain.halfD * 0.4));
      reason = reserve ? 'Join the search' : 'No sighting here · check the next lane';
    }
    const partner = w.formations[v.order.partner];
    jobs.push({
      groupIndex: f.index,
      groupId: f.id,
      post: g.post,
      releaseReserve: reserve,
      x,
      z,
      reason,
      task: reserve ? 'secure' : v.order.task,
      partner: partner?.aliveCount && !partner.isRouting ? partner.index : -1,
    });
  }
  return jobs;
}

/** The legacy coordinator has the same search logic and original 1s cadence.
 * A whole-side plan owns its assignments until the next review. */
export function reviewEncounter(w: BattleSimulation, s: MissionState) {
  const h = s.command!;
  for (const side of [0, 1] as const) {
    if ((w.scenario.mission?.generals?.[side] ?? 'legacy') !== 'legacy') continue;
    const sighting = s.reports[side];
    for (const job of encounterOrders(w, s, side)) {
      const f = w.formations[job.groupIndex],
        g = s.groups[f.index];
      const { x, z, task, reason, partner, releaseReserve: reserve } = job;
      if (!assign(w, s, f, { x, z, task, tick: w.tick, reason, partner })) continue;
      if (reserve) {
        g.released = true;
        g.release = {
          tick: w.tick,
          cause: sighting ? 'report' : 'scheduled',
          source: sighting?.source ?? -1,
          observed: sighting?.tick ?? -1,
          received: sighting?.received ?? -1,
        };
      }
      h.changes[side]++;
      h.lastChange[side] = w.tick;
      note(s, w.tick, f.index, 'revision', reason, undefined, sighting?.source);
      if (sighting || reserve) record(s, w.tick, f.index, 'order', reason);
    }
  }
}
