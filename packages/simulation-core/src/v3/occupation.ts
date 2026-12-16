import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import type { GeneralView } from './generalView.js';
import { assign, ready } from './assignment.js';
import { note } from './fieldState.js';
import { distance2 } from './numeric.js';
import { townQuorum, wardNames, WARD_ENTRY_TICKS } from './objective.js';
import { record, type MissionState } from './state.js';

/** Public board state is the only information about the opposing side used
 * here. An assignment describes a street, not a specific opposing member. */
function send(w: BattleSimulation, s: MissionState, f: Group, post: number, reason: string, partner = -1) {
  const g = s.groups[f.index],
    zone = s.score.zones[post];
  const extra = partner >= 0;
  const z = zone.z + (extra ? (f.armyId ? -1 : 1) * zone.radius * 0.48 : 0);
  const order = {
    task: extra ? ('relieve' as const) : ('secure' as const),
    x: zone.x,
    z,
    partner,
    tick: w.tick,
    reason: reason + ' · ' + wardNames[post],
  };
  if (!assign(w, s, f, order)) return;
  const reserve = !g.released;
  g.post = post;
  g.released = true;
  if (reserve) {
    g.release = {
      tick: w.tick,
      cause: partner >= 0 ? 'relief' : 'scheduled',
      source: partner,
      observed: w.tick,
      received: w.tick,
    };
    s.activated[f.armyId]++;
    s.released[f.armyId] = f.index;
  }
  if (w.tick) {
    s.changed[f.armyId] = w.tick;
    s.command!.lastChange[f.armyId] = w.tick;
    s.command!.changes[f.armyId]++;
    record(s, w.tick, f.index, reserve ? 'reserve' : 'order', order.reason);
  }
  note(s, w.tick, f.index, w.tick ? 'revision' : 'plan', order.reason);
}

export function openTown(w: BattleSimulation, s: MissionState) {
  for (const side of [0, 1] as const) {
    const own = w.formations.filter((f) => f.armyId === side);
    const loads = s.score.zones.map(() => 0);
    const open = new Set(own.filter((f) => s.groups[f.index].released));
    for (const f of own) {
      const g = s.groups[f.index];
      if (!g.released) {
        const nearest = loads.reduce(
          (a, _, b) =>
            distance2(g.homeX - s.score.zones[a].x, g.homeZ - s.score.zones[a].z) <=
            distance2(g.homeX - s.score.zones[b].x, g.homeZ - s.score.zones[b].z)
              ? a
              : b,
          0,
        );
        g.post = nearest;
        assign(w, s, f, {
          task: 'reserve',
          x: g.homeX,
          z: g.homeZ,
          partner: -1,
          tick: 0,
          reason: 'Await a contested or unstaffed street',
        });
      }
    }
    // Allocate uncontested nearest streets first. A tie at the center of
    // town must not strand a second squad behind another on the same road.
    while (open.size) {
      let best: { f: Group; post: number; cost: number } | undefined;
      for (const f of open) {
        const g = s.groups[f.index];
        for (const [post, z] of s.score.zones.entries()) {
          const cost = loads[post] * 1000 + distance2(g.homeX - z.x, g.homeZ - z.z);
          if (!best || cost < best.cost || (cost === best.cost && f.id < best.f.id)) best = { f, post, cost };
        }
      }
      if (!best) break;
      send(
        w,
        s,
        best.f,
        best.post,
        side ? 'Defend the neighborhood' : 'Establish a presence in the neighborhood',
      );
      loads[best.post]++;
      open.delete(best.f);
    }
  }
}

export function townMove(w: BattleSimulation, s: MissionState, side: ArmyId, view?: GeneralView) {
  const own = w.formations.filter(
    (f) => f.armyId === side && !f.isRouting && f.aliveCount >= townQuorum(f.initialCount),
  );
  const report = s.reports[side];
  const mission = w.scenario.mission!;
  const assigned = s.score.zones.map((_, post) =>
    own.filter((f) => {
      const g = s.groups[f.index];
      return (
        g.post === post &&
        g.released &&
        g.intent !== 'leave' &&
        g.intent !== 'return' &&
        (!g.lock || g.lock === 'join' || g.presence?.ward === post)
      );
    }),
  );
  let best: { f: Group; post: number; score: number; partner: number; reason: string } | undefined;
  for (const [post, zone] of s.score.zones.entries()) {
    const groups = zone.ward!.groups;
    const lead = assigned[post][0];
    const missing = !lead && !groups[side];
    const stalled = assigned[post].some((f) => s.groups[f.index].stuck);
    const contested = groups[0] > 0 && groups[1] > 0;
    const response = groups[1 - side] > 0 && !lead;
    if (!missing && !contested && !stalled && !response) continue;
    // A held neighborhood needs a keeper. An overlapping group can relieve
    // it or move to a different neighborhood, but avoid flooding one road.
    const capacity = stalled ? 3 : 2;
    if (assigned[post].length >= capacity) continue;
    if (lead && assigned[post].some((f) => w.tick - s.groups[f.index].assignedAt < 240)) continue;
    // Establish a foothold before opening another road. If no active
    // column can get in, move the reserves instead of waiting forever.
    if (
      !side &&
      missing &&
      !s.score.claims[0] &&
      assigned.some((a) => a.length) &&
      !assigned.flat().some((f) => s.groups[f.index].stuck) &&
      w.tick < Math.min(mission.sustain * 20, mission.seconds * 10)
    )
      continue;
    const approach = view?.groups.filter((item) =>
      item.relation === 'other' && !item.retreating && item.people &&
      distance2(item.x - zone.x, item.z - zone.z) <= zone.radius + 24,
    ).length ?? 0;
    const pressure = contested && report?.post === post && report.front?.engaged;
    const reason =
      side === 1 && zone.leader === 0
        ? 'Break the occupation before time runs out'
        : missing
          ? 'Move to an uncovered ward'
          : pressure
            ? 'Respond to a group under pressure'
            : contested
              ? 'Reinforce a contested ward'
              : stalled
                ? 'A group is stalled on the way'
                : 'Support an exposed ward';
    for (const f of own) {
      const g = s.groups[f.index];
      if (!ready(f, g)) continue;
      if (g.released) {
        if (g.post === post || w.tick - g.assignedAt < 360) continue;
        const from = s.score.zones[g.post].ward!;
        // A third visitor claim starts the losing clock. The last free
        // defenders may interrupt it in a neighboring ward.
        const retake =
          side === 1 &&
          s.score.claims[0] >= 3 &&
          zone.leader === 0 &&
          from.groups[side] &&
          g.presence?.ward === g.post &&
          w.tick - g.presence.since >= 360 &&
          s.score.held > 0 &&
          (!g.contact?.seen || s.score.held >= mission.sustain * 10);
        // A second established group can free one to take an uncovered
        // street. Check actual presence before leaving a contested ward.
        const spare =
          from.groups[side] >= 2 &&
          assigned[g.post].some((other) => {
            const p = s.groups[other.index].presence;
            return other !== f && p?.ward === g.post && w.tick - p.since >= WARD_ENTRY_TICKS;
          });
        const shortOfStreets =
          missing &&
          !own.some((other) => !s.groups[other.index].released && ready(other, s.groups[other.index]));
        if (!retake && (!spare || (!shortOfStreets && (from.groups[1 - side] || g.field!.order.partner < 0))))
          continue;
      }
      const value =
        Math.min(3, approach) * (side ? 24 : -20) +
        (missing ? 400 : pressure ? 300 : contested ? 240 : 160) -
        assigned[post].length * 48 +
        (side ? zone.ward!.held * 0.25 : 0) -
        distance2(f.centroidX - zone.x, f.centroidZ - zone.z) * 0.3 -
        (g.released ? 30 : 0);
      if (!best || value > best.score) best = { f, post, score: value, partner: lead?.index ?? -1, reason };
    }
  }
  return best;
}

export function reviewTown(w: BattleSimulation, s: MissionState) {
  if (w.tick % 40) return;
  for (const side of [0, 1] as const) {
    if ((w.scenario.mission?.generals?.[side] ?? 'legacy') !== 'legacy') continue;
    const best = townMove(w, s, side);
    if (best) send(w, s, best.f, best.post, best.reason, best.partner);
  }
}
