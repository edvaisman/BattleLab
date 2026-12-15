import { UNIT_CATALOG, type Mission, type ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import type { Company, MissionState } from './state.js';
import { record } from './state.js';
import { note, taskNames, type Assignment, type Situation, type Task } from './fieldState.js';
import { distance2 } from './numeric.js';
import { REPORT_DELAY, report } from './knowledge.js';
import { request } from './schedule.js';

function ready(f: Group, g: Company) {
  return !!f.aliveCount && !f.isRouting && !g.lock;
}
const line = (g: Company) =>
  !g.profile.rider && !g.crews.length && (g.profile.panel || g.profile.role === 'team');

/** Commands allocate responsibility, not an individual's action. The same
 * order arbiter, legal actions and delays apply after a reassignment. */
function assign(w: BattleSimulation, s: MissionState, f: Group, order: Assignment) {
  const g = s.groups[f.index],
    field = g.field!;
  if (!ready(f, g)) return false;
  field.order = order;
  field.leg = null;
  field.staging = null;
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

/** Initial contracts use deployment, friendly profiles and static ground only.
 * Keep space reserved even for an inactive group. Its turn comes on a report. */
export function initializeCommand(w: BattleSimulation, s: MissionState, m: Mission) {
  for (const side of [0, 1] as const) {
    const own = w.formations.filter((f) => f.armyId === side);
    const load = new Map<number, number>();
    let reserves = 0,
      linked = 0;
    for (const f of own) {
      const g = s.groups[f.index],
        profile = g.profile;
      const task: Task = !g.released
        ? 'reserve'
        : profile.rider || w.deployment.formations[f.index].duty === 'wing'
          ? 'wing'
          : profile.stock && profile.role !== 'team'
            ? 'support'
            : 'secure';
      let partner = -1,
        best = Infinity;
      if (task === 'reserve') reserves++;
      if (task === 'wing' || task === 'support' || profile.role === 'team') {
        for (const p of own) {
          const q = s.groups[p.index];
          if (f === p || !line(q) || !q.released || q.post !== g.post) continue;
          const distance = distance2(g.homeX - q.homeX, g.homeZ - q.homeZ);
          const score = distance + 25 * (load.get(p.index) ?? 0);
          if (score < best) {
            partner = p.index;
            best = score;
          }
        }
        if (partner >= 0) {
          load.set(partner, (load.get(partner) ?? 0) + 1);
          linked++;
        }
      }
      const reason =
        task === 'reserve'
          ? 'Await a report or a closing objective window'
          : task === 'support'
            ? 'Sustain an active group from reachable ground'
            : task === 'wing'
              ? 'Use open ground alongside the main group'
              : m.kind === 'hold' && side === 1
                ? 'Retain control through the deadline'
                : 'Secure and keep the assigned ground';
      assign(w, s, f, { task, partner, x: g.goalX, z: g.goalZ, tick: 0, reason });
    }
    // "In reserve" limits commitment, not all movement. A distant reserve
    // would receive a valid distress call too late to do anything useful.
    // Stage several groups abreast behind their own posts. Do not cross an
    // obstructed corridor or move closer if they are already in support range.
    const held = own
      .filter((f) => !s.groups[f.index].released)
      .sort((a, b) => a.centroidX - b.centroidX || a.index - b.index);
    for (const [index, f] of held.entries()) {
      const g = s.groups[f.index],
        zone = s.score.zones[g.post];
      const home = Math.sign(g.homeZ - zone.z) || (side === 0 ? 1 : -1);
      const lane = ((index + 0.5) / held.length - 0.5) * 1.45;
      const x = zone.x + lane * zone.radius;
      const back =
        m.kind === 'hold' && side === 1 ? zone.radius * 0.63 : zone.radius + Math.max(10, 0.65 * f.depth);
      const z = zone.z + home * back;
      const margin = 0.5 * Math.max(f.depth, f.width) + 10;
      const from = distance2(g.homeX - zone.x, g.homeZ - zone.z);
      const to = distance2(x - zone.x, z - zone.z);
      if (
        from - to > Math.max(18, f.depth) &&
        Math.abs(x) < w.terrain.halfW - margin &&
        Math.abs(z) < w.terrain.halfD - margin &&
        w.terrain.barrierTime(g.homeX, g.homeZ, x, z, Math.min(4, margin)) === Infinity
      ) {
        g.field!.staging = { x, z };
      }
    }
    if (own.length)
      note(
        s,
        0,
        own[0].index,
        'plan',
        own.length + ' groups · ' + linked + ' linked · ' + reserves + ' held back',
      );
  }
}

/** Sample friendly losses, local action costs and obstruction. Delayed
 * dispatches carry copies, never live references to opposing groups. */
function send(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    v = g.field!;
  if (!g.released || g.lock || w.tick < v.nextReport || v.order.task === 'rally') return;
  const previous = v.reported;
  const link = v.order.partner;
  const detached =
    link >= 0 &&
    (!w.formations[link].aliveCount ||
      w.formations[link].isRouting ||
      s.groups[link].field!.order.task === 'rally');
  const cause =
    f.isRouting || !f.aliveCount
      ? 'withdrawal'
      : f.deaths - previous >= Math.max(1, Math.ceil(f.initialCount * 0.07))
        ? 'losses'
        : v.stress > 0.5
          ? 'pressure'
          : g.profile.stock && !g.tokens && g.stats.spent
            ? 'empty'
            : (v.order.task === 'support' || v.order.task === 'wing') && detached
              ? 'partner'
              : g.stuck && g.waits > 0 && g.intent === 'join' && !g.contact?.seen && g.preceding < 0
                ? 'blocked'
                : null;
  if (!cause) return;
  v.nextReport = cause === 'withdrawal' || cause === 'empty' ? 0x7fffffff : w.tick + 400;
  v.reported = f.deaths;
  const eventTick = cause === 'losses' ? v.lossTick : cause === 'pressure' ? v.lastImpact : w.tick;
  s.command!.dispatches.push({
    source: f.index,
    observed: w.tick,
    arrives: w.tick + REPORT_DELAY,
    x: g.goalX,
    z: g.goalZ,
    post: g.post,
    cause,
    strength: g.active,
    losses: f.deaths,
    eventTick,
  });
  note(s, w.tick, f.index, 'setback', cause + ' · ' + g.active + ' active, ' + f.deaths + ' lost');
}

function revise(w: BattleSimulation, s: MissionState, a: ArmyId, r: Situation, deadline: boolean) {
  const m = w.scenario.mission!,
    h = s.command!,
    source = w.formations[r.source],
    tired = s.groups[r.source];
  const field = tired.field!;
  if (tired.lock || (!deadline && (field.order.task === 'rally' || field.order.tick > r.observed)))
    return false;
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
      const cost = distance2(candidate.centroidX - source.centroidX, candidate.centroidZ - source.centroidZ);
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
    if (f.armyId !== a || !ready(f, g) || f.index === r.source || g.field!.order.task === 'rally') continue;
    // A reserve is preferred. A committed partner can be redirected only
    // after a fresh report and a useful separation from its own position.
    if (
      g.released &&
      (deadline ||
        !line(g) ||
        w.tick - g.field!.order.tick < 180 ||
        g.pressureUntil > w.tick ||
        g.field!.order.task === 'relieve' ||
        g.contact?.seen ||
        distance2(f.centroidX - r.x, f.centroidZ - r.z) < 8)
    )
      continue;
    const cost =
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

export function coordinate(w: BattleSimulation, s: MissionState, m: Mission) {
  report(w, s);
  if (w.tick % 20 !== 0) return;
  const h = s.command!;
  for (const f of w.formations) {
    const g = s.groups[f.index],
      v = g.field!;
    if (
      !g.lock &&
      v.order.task === 'rally' &&
      v.handedOver &&
      w.tick - v.reliefArrived > 180 &&
      v.stress < 0.16 &&
      g.pressureUntil < w.tick &&
      !f.isRouting &&
      f.aliveCount >= f.initialCount * 0.45 &&
      f.cohesion > 0.64 &&
      distance2(f.centroidX - v.order.x, f.centroidZ - v.order.z) < 12
    ) {
      assign(w, s, f, {
        ...v.order,
        task: 'reserve',
        partner: -1,
        tick: w.tick,
        reason: 'Reformed and available for a new assignment',
      });
      g.released = false;
      note(s, w.tick, f.index, 'revision', 'Reformed and back in reserve');
    }
    send(w, s, f);
  }
  const waiting: Situation[] = [];
  for (const r of h.dispatches) {
    const side = w.formations[r.source].armyId;
    if (w.tick < r.arrives) {
      waiting.push(r);
      continue;
    }
    if (w.tick - r.observed > 180) continue;
    if (w.tick < h.lastChange[side] + 100) {
      waiting.push(r);
      continue;
    }
    revise(w, s, side, r, false);
  }
  h.dispatches = waiting;
  // The public clock and own arrivals are known. Do not query hidden
  // opponents or the spectator's counts to decide urgency.
  for (const a of [0, 1] as const) {
    if (m.kind === 'withdraw') continue;
    const own = w.formations.filter((f) => f.armyId === a && f.aliveCount && !f.isRouting);
    const first = own.find((f) => s.groups[f.index].released && !s.groups[f.index].lock);
    if (!first) continue;
    const reserve = own.find((f) => !s.groups[f.index].released && !s.groups[f.index].lock);
    if (!reserve || w.tick < h.lastChange[a] + 60) continue;
    const g = s.groups[reserve.index];
    const walk =
      distance2(reserve.centroidX - g.goalX, reserve.centroidZ - g.goalZ) /
      Math.max(0.5, UNIT_CATALOG[reserve.unitType].speed * 0.76);
    if (m.seconds - w.tick / 20 > m.sustain + walk + 10) continue;
    revise(
      w,
      s,
      a,
      {
        source: first.index,
        observed: w.tick,
        arrives: w.tick,
        x: g.goalX,
        z: g.goalZ,
        post: g.post,
        cause: 'deadline',
        strength: first.aliveCount,
        losses: first.deaths,
        eventTick: w.tick,
      },
      true,
    );
  }
}
