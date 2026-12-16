import type { BattleSimulation } from '../BattleSimulation.js';
import { assign, ready } from './assignment.js';
import { note } from './fieldState.js';
import { distance2 } from './numeric.js';
import { record, type MissionState } from './state.js';

/** Last side standing has no scoring location. Only a delivered observation
 * can redirect a search toward the other team. Reaching an empty destination
 * prompts a new sweep, never a permanent guard order over empty ground. */
export function reviewEncounter(w: BattleSimulation, s: MissionState) {
  const town = w.scenario.mission!.district;
  const h = s.command!;
  for (const f of w.formations) {
    const g = s.groups[f.index],
      v = g.field!,
      side = f.armyId;
    if (!ready(f, g) || v.maneuver || v.front || g.intent === 'commit' || g.intent === 'recover') continue;
    const sighting = s.reports[side];
    const reserve = !g.released;
    if (reserve && !sighting && w.tick < 400) continue;
    const age = w.tick - v.order.tick;
    if (!reserve && age < 80) continue;
    const near = distance2(g.goalX - f.centroidX, g.goalZ - f.centroidZ) < Math.max(7, f.depth * 0.6);
    let x: number, z: number, reason: string;
    if (sighting) {
      const p = sighting.front ?? sighting;
      const offset = g.lane * Math.min(20, f.width * 0.7 + 4);
      x = p.x + (town ? 0 : offset);
      z = p.z;
      if (!reserve && !g.stuck && distance2(g.goalX - x, g.goalZ - z) < 8) continue;
      reason = 'Respond to the sighting from ' + w.formations[sighting.source].name;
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
    const task = reserve ? 'secure' : v.order.task;
    const partner = w.formations[v.order.partner];
    if (
      !assign(w, s, f, {
        x,
        z,
        task,
        tick: w.tick,
        reason,
        partner: partner?.aliveCount && !partner.isRouting ? partner.index : -1,
      })
    )
      continue;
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
