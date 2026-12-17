import { reviewEncounter } from './encounter.js';
import { controlWindow } from './objective.js';
import { openTown, reviewTown } from './occupation.js';
import { organizeTurn } from './turn.js';
import { UNIT_CATALOG, type Mission } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import type { MissionState } from './state.js';
import { record } from './state.js';
import { revise } from './response.js';
import { MAX_DISPATCH_AGE, note, type Situation, type Task } from './fieldState.js';
import { distance2 } from './numeric.js';
import { REPORT_DELAY, report } from './knowledge.js';
import { planPassages, reviewPassages } from './passage.js';
import { ready, line, assign } from './assignment.js';
import { isArmyGeneralActive, stepArmyGenerals } from './armyGeneral.js';

/** Initial contracts use deployment, friendly profiles and static ground only.
 * Keep space reserved even for an inactive group. Its turn comes on a report. */
export function initializeCommand(w: BattleSimulation, s: MissionState, m: Mission) {
  if (m.kind === 'occupation') return openTown(w, s);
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
          ? m.kind === 'deathmatch'
            ? 'Wait for a sighting before joining the search'
            : 'Await a report or a closing objective window'
          : task === 'support'
            ? 'Sustain an active group from reachable ground'
            : task === 'wing'
              ? 'Use open ground alongside the main group'
              : m.kind === 'hold' && side === 1
                ? 'Retain control through the deadline'
                : m.kind === 'deathmatch'
                  ? 'Search along the deployment lane'
                  : 'Secure and keep the assigned ground';
      assign(w, s, f, { task, partner, x: g.goalX, z: g.goalZ, tick: 0, reason });
    }
    // "In reserve" limits commitment, not all movement. A distant reserve
    // would receive a valid distress call too late to do anything useful.
    // Stage several groups abreast behind their own posts. Do not cross an
    // obstructed corridor or move closer if they are already in support range.
    const held =
      m.kind === 'deathmatch'
        ? []
        : own
            .filter((f) => !s.groups[f.index].released)
            .sort((a, b) => a.centroidX - b.centroidX || a.index - b.index);
    for (const [index, f] of held.entries()) {
      const g = s.groups[f.index],
        zone = s.score.zones[g.post];
      const home = Math.sign(g.homeZ - zone.z) || (side === 0 ? 1 : -1);
      const lane = ((index + 0.5) / held.length - 0.5) * 1.45;
      let x = zone.x + lane * zone.radius;
      const back =
        m.kind === 'hold' && side === 1 ? zone.radius * 0.63 : zone.radius + Math.max(10, 0.65 * f.depth);
      let z = zone.z + home * back;
      if (
        m.kind === 'hold' &&
        w.terrain.enclosure &&
        w.terrain.insideFort(m.x, m.z) &&
        g.homeZ > w.terrain.fortLineZ
      ) {
        const gate = w.terrain.fortifications.find((b) => b.isGate);
        if (gate) {
          // A reserve must not occupy the route while waiting to be sent.
          z = Math.max(z, w.terrain.fortLineZ + f.depth + 17);
          const wing = Math.sign(g.homeX - gate.centerX) || 1;
          x =
            gate.centerX +
            wing * Math.max(Math.abs(x - gate.centerX), gate.length * 0.5 + f.width * 0.55 + 7);
        }
      }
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
  planPassages(w, s, m);
}

/** Sample friendly losses, local action costs and obstruction. Delayed
 * dispatches carry copies, never live references to opposing groups. */
function send(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    v = g.field!;
  if (!g.released || g.lock || v.order.task === 'rally') return;
  const previous = v.reported;
  const link = v.order.partner;
  const detached =
    link >= 0 &&
    (!w.formations[link].aliveCount ||
      w.formations[link].isRouting ||
      s.groups[link].field!.order.task === 'rally');
  const missing = detached && v.order.task === 'support' && g.tokens > 0;
  if (w.tick < v.nextReport && (v.nextReport === 0x7fffffff || (!f.isRouting && f.aliveCount && !missing)))
    return;
  const cause =
    f.isRouting || !f.aliveCount
      ? 'withdrawal'
      : missing
        ? 'partner'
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
  if (cause === 'partner' && s.command!.dispatches.some((d) => d.source === f.index && d.cause === cause))
    return;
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

// The map publishes route changes. Redirect a nearby free line without
// disturbing groups already moving through a selected entrance.
function updateEntrances(w: BattleSimulation, s: MissionState, m: Mission) {
  const h = s.command!,
    t = w.terrain;
  if (h.mappedVersion === s.routeVersion) return;
  h.mappedVersion = s.routeVersion;
  if (m.kind !== 'hold' || !t.enclosure || t.hasRiver || t.blocks.length || !t.insideFort(m.x, m.z)) return;
  const openings = t.fortifications.filter((b) => b.face === 'front' && b.breached);
  for (const door of openings) {
    if (door.isGate) continue;
    const candidates = w.formations.filter((f) => {
      if (f.armyId !== 1) return false;
      const g = s.groups[f.index],
        v = g.field!;
      if (
        !ready(f, g) ||
        !g.released ||
        !line(g) ||
        g.profile.stock ||
        g.pressureUntil > w.tick ||
        v.order.task === 'rally' ||
        v.order.task === 'relieve'
      )
        return false;
      if (v.passage?.job === 'seal' && openings.some((b) => b.centerX === v.passage!.x)) return false;
      return t.insideFort(g.homeX, g.homeZ);
    });
    const dist = (f: Group) => distance2(f.centroidX - door.centerX, f.centroidZ - t.fortLineZ);
    const next = candidates.sort((a, b) => dist(a) - dist(b) || a.index - b.index)[0];
    if (!next) continue;
    const dx = door.centerX - m.x,
      dz = t.fortLineZ - 5 - 0.5 * next.depth - m.z;
    const scale = Math.min(1, (m.radius + 4) / Math.max(1, distance2(dx, dz)));
    const x = m.x + dx * scale,
      z = m.z + dz * scale;
    const reason = 'Cover the changed entrance from the objective side';
    if (!assign(w, s, next, { task: 'secure', partner: -1, tick: w.tick, x, z, reason })) continue;
    const v = s.groups[next.index].field!;
    v.passage = {
      job: 'seal',
      x: door.centerX,
      z: t.fortLineZ,
      wing: Math.sign(x - door.centerX) || 1,
      width: door.length,
      rank: 0,
      through: 0,
      holding: 0,
      since: w.tick,
      phase: 'stand',
    };
    note(s, w.tick, next.index, 'revision', reason);
    record(s, w.tick, next.index, 'gate', reason);
  }
}

export function coordinate(w: BattleSimulation, s: MissionState, m: Mission) {
  report(w, s);
  if (w.tick % 20 !== 0) return;
  stepArmyGenerals(w, s, m);
  if (m.kind === 'occupation') return reviewTown(w, s);
  if (m.kind === 'deathmatch') {
    organizeTurn(w, s, m);
    return reviewEncounter(w, s);
  }
  const h = s.command!;
  updateEntrances(w, s, m);
  reviewPassages(w, s);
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
      // The old commander's relief order has ended. The army owns this
      // reserve until a commander receives it again.
      const reserve = { ...v.order };
      delete reserve.issuer;
      delete reserve.method;
      assign(w, s, f, {
        ...reserve,
        task: 'reserve',
        partner: -1,
        tick: w.tick,
        reason: 'Reformed and available for a new assignment',
      });
      g.released = false;
      note(s, w.tick, f.index, 'revision', 'Reformed and back in reserve');
    }
    // A broad group can touch its partner while still outside the
    // assigned sector. Wait for actual occupants in the designated half.
    const pending = v.passage?.relief;
    if (pending && ready(f, g)) {
      const incoming = w.formations[pending.group],
        q = s.groups[pending.group];
      if (!ready(incoming, q) || q.field!.passage?.job !== 'seal') {
        delete v.passage!.relief;
      } else if (q.field!.passage.holding >= Math.max(1, Math.ceil(q.active * 0.12))) {
        const reason = 'Replacement on the ground · hand over to ' + incoming.name;
        if (
          assign(w, s, f, {
            task: 'rally',
            x: pending.x,
            z: pending.z,
            partner: incoming.index,
            tick: w.tick,
            reason,
          })
        ) {
          v.passage = null;
          v.handedOver = true;
          v.reliefArrived = w.tick;
          record(s, w.tick, f.index, 'order', reason);
          note(s, w.tick, f.index, 'revision', reason, undefined, incoming.index);
        }
      }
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
    if (w.tick - r.observed > MAX_DISPATCH_AGE) continue;
    // Reports for a scoring objective may arrive between five-second army
    // reviews. Keep them until considered, resolved or expired.
    if (isArmyGeneralActive(m, side)) {
      if (s.score.zones.length === 1 || s.score.controlTicks) {
        const used = h.latest[side];
        if (used?.source !== r.source || used.observed !== r.observed) waiting.push(r);
      }
      continue;
    }
    if (w.tick < h.lastChange[side] + 100) {
      waiting.push(r);
      continue;
    }
    revise(w, s, side, r, false);
  }
  h.dispatches = waiting;
  organizeTurn(w, s, m);
  // The public clock and own arrivals are known. Do not query hidden
  // opponents or the spectator's counts to decide urgency.
  for (const a of [0, 1] as const) {
    if (m.kind === 'withdraw' || isArmyGeneralActive(m, a)) continue;
    const own = w.formations.filter((f) => f.armyId === a && f.aliveCount && !f.isRouting);
    const first = own.find((f) => s.groups[f.index].released && !s.groups[f.index].lock);
    if (!first) continue;
    const reserve = own.find((f) => !s.groups[f.index].released && !s.groups[f.index].lock);
    if (!reserve || w.tick < h.lastChange[a] + 60) continue;
    const g = s.groups[reserve.index];
    const walk =
      distance2(reserve.centroidX - g.goalX, reserve.centroidZ - g.goalZ) /
      Math.max(0.5, UNIT_CATALOG[reserve.unitType].speed * 0.76);
    if (s.score.controlTicks
      ? controlWindow(s.score, m, a, w.tick) > (walk + 10) * 20
      : m.seconds - w.tick / 20 > m.sustain + walk + 10) continue;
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
