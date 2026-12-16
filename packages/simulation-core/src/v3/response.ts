import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { record, type MissionState } from './state.js';
import { note, taskNames, type Situation, type Task } from './fieldState.js';
import { distance2 } from './numeric.js';
import { ready, line, assign } from './assignment.js';

/** Both the local commander and the army general issue changes through this
 * resolver. Passage slots, locked groups, and relief handoffs have one owner. */
export function revise(w: BattleSimulation, s: MissionState, a: ArmyId, r: Situation, deadline: boolean) {
  const m = w.scenario.mission!,
    h = s.command!,
    source = w.formations[r.source],
    tired = s.groups[r.source];
  const field = tired.field!;
  if (tired.lock || (!deadline && (field.order.task === 'rally' || field.order.tick > r.observed)))
    return false;
  // Passage duties survive ordinary pressure reports. A lost partner or
  // thinning watch still needs a response through the same delayed queue.
  if (field.passage && !deadline) {
    const p = field.passage;
    if (p.job === 'cover' && r.cause !== 'partner' && r.cause !== 'empty') return false;
    if (p.job === 'open' || p.job === 'follow') {
      if (field.stats.redirected || (r.cause !== 'withdrawal' && r.strength > source.initialCount * 0.8))
        return false;
    } else if (p.job !== 'cover') {
      if (p.job !== 'seal' || (r.cause !== 'withdrawal' && r.strength > source.initialCount * 0.55))
        return false;
      const neighbor = w.formations.find((f) => {
        if (f.armyId !== a || f.index === r.source) return false;
        const c = s.groups[f.index],
          q = c.field!.passage;
        return q?.job === 'shoulder' && q.wing === p.wing && c.released && ready(f, c);
      });
      if (!neighbor) return false;
      const relief = s.groups[neighbor.index].field!;
      const fallback = relief.order;
      const reason = 'Replace the thinning line at ' + source.name + ' after ' + r.cause;
      if (
        !assign(w, s, neighbor, {
          task: 'relieve',
          x: r.x,
          z: r.z - Math.max(3, (neighbor.depth - source.depth) * 0.5),
          partner: r.source,
          tick: w.tick,
          reason,
        })
      )
        return false;
      relief.passage = { ...relief.passage!, job: 'seal', since: w.tick };
      if (ready(source, tired)) p.relief = { group: neighbor.index, x: fallback.x, z: fallback.z };
      h.latest[a] = r;
      h.lastChange[a] = w.tick;
      h.changes[a]++;
      note(s, w.tick, neighbor.index, 'revision', reason, undefined, r.source);
      record(s, w.tick, neighbor.index, 'order', reason);
      return true;
    }
  }
  const defending = m.kind === 'hold' && a === 1;
  if (
    !deadline &&
    (r.cause === 'partner' || r.cause === 'empty') &&
    ready(source, tired) &&
    (field.order.task === 'support' || field.order.task === 'wing')
  ) {
    // Losing a supporting link does not entitle the group to a new supply.
    // Hand the assignment to a capable nearby partner or return to a post.
    let pick = -1,
      best = Infinity;
    for (const candidate of w.formations) {
      const other = s.groups[candidate.index];
      if (
        candidate === source ||
        candidate.armyId !== a ||
        !ready(candidate, other) ||
        !line(other) ||
        other.post !== r.post ||
        !other.released ||
        other.field!.order.task === 'rally'
      )
        continue;
      const q = other.field!.passage;
      const near = field.passage ? (field.front ?? field.passage) : null;
      const cost =
        distance2(
          candidate.centroidX - (near?.x ?? source.centroidX),
          candidate.centroidZ - (near?.z ?? source.centroidZ),
        ) +
        (field.passage && q?.wing !== field.passage.wing ? 45 : 0) +
        (field.passage && q && q.job === 'shoulder' ? 28 : 0);
      if (cost < best) {
        best = cost;
        pick = candidate.index;
      }
    }
    const reason =
      r.cause === 'empty'
        ? 'Supplies exhausted · relinquish the support position'
        : pick < 0
          ? 'Linked group unavailable · return to post'
          : 'New partner after loss of support · ' + w.formations[pick].name;
    if (
      !assign(w, s, source, {
        ...field.order,
        task: r.cause === 'empty' ? 'secure' : field.order.task,
        tick: w.tick,
        reason,
        partner: r.cause === 'empty' ? -1 : pick,
      })
    )
      return false;
    h.latest[a] = r;
    h.lastChange[a] = w.tick;
    h.changes[a]++;
    note(s, w.tick, source.index, 'revision', reason, undefined, pick);
    record(s, w.tick, source.index, 'order', reason);
    return true;
  }
  let receiver: Group | undefined,
    value = Infinity;
  for (const f of w.formations) {
    const g = s.groups[f.index];
    if (
      g.field!.passage ||
      f.armyId !== a ||
      !ready(f, g) ||
      f.index === r.source ||
      g.field!.order.task === 'rally'
    )
      continue;
    // A reserve is preferred. A committed partner can be redirected only
    // after a fresh report and a useful separation from its own position.
    if (
      g.released &&
      (deadline ||
        !!field.passage ||
        !line(g) ||
        w.tick - g.field!.order.tick < 180 ||
        g.pressureUntil > w.tick ||
        g.field!.order.task === 'relieve' ||
        g.contact?.seen ||
        distance2(f.centroidX - r.x, f.centroidZ - r.z) < 8)
    )
      continue;
    const cost =
      (field.passage && Math.sign(g.homeX - field.passage.x) !== field.passage.wing ? 90 : 0) +
      (g.released ? 800 : 0) +
      distance2(f.centroidX - r.x, f.centroidZ - r.z) +
      (line(g) ? 0 : 35) +
      (g.post === r.post ? 0 : 30) +
      g.field!.stress * 15;
    if (cost < value) {
      receiver = f;
      value = cost;
    }
  }
  const zone = s.score.zones[r.post];
  if (!receiver) {
    // With no relief available, a stalled group or one taking losses can
    // change its assignment within the same zone. No omniscient pursuit.
    if (
      deadline ||
      !!field.passage ||
      !ready(source, tired) ||
      !line(tired) ||
      field.order.task === 'relieve' ||
      field.stats.redirected >= 2 ||
      (r.cause !== 'blocked' && r.cause !== 'losses' && r.cause !== 'pressure')
    )
      return false;
    const offset = Math.min(zone.radius * 0.48, Math.max(6, source.width * 0.45));
    const sign = Math.sign(field.order.x - zone.x) || Math.sign(tired.lane) || 1;
    const x = zone.x + sign * (field.stats.redirected ? 0.22 : 1) * offset,
      z = zone.z + (defending ? -1 : 1) * zone.radius * 0.12;
    if (
      distance2(x - r.x, z - r.z) < 3 ||
      !assign(w, s, source, {
        task: 'secure',
        partner: field.order.partner,
        x,
        z,
        tick: w.tick,
        reason: 'Reassign accessible ground after ' + r.cause,
      })
    )
      return false;
    field.stats.redirected++;
    note(s, w.tick, r.source, 'revision', 'No free relief · change of post after ' + r.cause);
    record(s, w.tick, r.source, 'order', field.order.reason);
  } else {
    const g = s.groups[receiver.index],
      reserve = !g.released;
    const replacement = line(g) && !deadline && !tired.courtyard && line(tired) && r.cause !== 'blocked';
    const task: Task = g.profile.rider ? 'wing' : !line(g) ? 'support' : deadline ? 'secure' : 'relieve';
    const reason = deadline
      ? 'Time needed to reach and hold the objective'
      : r.cause + ' reported by ' + source.name + ' · ' + ((w.tick - r.observed) / 20).toFixed(1) + ' s old';
    const spread = Math.min(0.56 * zone.radius, Math.max(6, (receiver.width + source.width) * 0.45));
    const side = Math.sign(g.homeX - r.x) || Math.sign(g.lane) || 1;
    const x = deadline
      ? g.goalX
      : replacement
        ? r.x
        : zone.x + Math.max(-0.71 * zone.radius, Math.min(0.71 * zone.radius, r.x + side * spread - zone.x));
    const z = deadline ? g.goalZ : replacement ? r.z : zone.z + (defending ? -1 : 1) * zone.radius * 0.18;
    const fallback = { x: g.goalX, z: g.goalZ };
    if (!assign(w, s, receiver, { task, partner: r.source, x, z, tick: w.tick, reason })) return false;
    g.post = r.post;
    g.released = true;
    if (reserve) {
      if (routeReserve(w, s, receiver, z) && field.passage && !deadline) field.stats.redirected++;
      g.release = {
        tick: w.tick,
        cause: deadline ? 'scheduled' : 'relief',
        source: r.source,
        observed: r.observed,
        received: r.arrives,
      };
      s.activated[a]++;
      s.released[a] = receiver.index;
    }
    // Relief is a two-party handoff. The previous group screens its own
    // replacement until arrival, then recovers behind it.
    if (replacement && ready(source, tired) && !g.courtyard) {
      assign(w, s, source, {
        task: 'rally',
        partner: receiver.index,
        x: fallback.x,
        z: fallback.z,
        tick: w.tick,
        reason: 'Handover to ' + receiver.name,
      });
    }
    s.changed[a] = w.tick;
    w.orders[a].push({ tick: w.tick, formationIndex: receiver.index, stance: 'advance', reason });
    if (w.orders[a].length > 3) w.orders[a].shift();
    record(s, w.tick, receiver.index, reserve ? 'reserve' : 'order', taskNames[task] + ' · ' + reason);
    note(s, w.tick, receiver.index, 'revision', taskNames[task] + ' · ' + reason, undefined, r.source);
  }
  h.latest[a] = r;
  h.lastChange[a] = w.tick;
  h.changes[a]++;
  return true;
}

/** Newly released groups must use the same finite passage as the opening
 * allocation. A second command path must not bypass the queue. */
export function routeReserve(w: BattleSimulation, s: MissionState, receiver: Group, z: number) {
  const g = s.groups[receiver.index];
  const m = w.scenario.mission!;
  if (
    m.kind === 'hold' &&
    w.terrain.enclosure &&
    w.terrain.insideFort(m.x, m.z) &&
    receiver.armyId === 0 &&
    line(g) &&
    g.homeZ > w.terrain.fortLineZ &&
    z < w.terrain.fortLineZ
  ) {
    const gate = w.terrain.fortifications.find((b) => b.isGate);
    if (gate) {
      const wing = Math.sign(g.homeX - gate.centerX) || 1;
      const rank = s.groups.filter(
        (c) => c.field?.passage?.wing === wing && c.homeZ > w.terrain.fortLineZ && line(c),
      ).length;
      g.field!.passage = {
        job: 'follow',
        wing,
        rank,
        x: gate.centerX,
        z: w.terrain.fortLineZ,
        width: gate.length,
        phase: 'approach',
        through: 0,
        holding: 0,
        since: w.tick,
      };
      return true;
    }
  }
  return false;
}
