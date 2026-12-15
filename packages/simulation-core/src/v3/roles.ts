import type { Mission, Profile } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import { record, type Company, type MissionState } from './state.js';
import { request } from './schedule.js';
import { distance2 } from './numeric.js';

// Sort by the distance along the approach. Reversing two wide groups'
// depth order makes each one try to walk through the other's final post.
export function arrivalCost(g: Company, m: Mission, line: number, posts: boolean) {
  if (posts && g.homeZ < line) return (0.6 * (g.homeX - m.x)) ** 2 + (g.homeZ - line) ** 2;
  return (g.homeX - m.x) ** 2 + (g.homeZ - m.z) ** 2;
}

/** Marker-only roles do not switch to an ordinary close action on a failed
 * play. Pairs, mounted roles and passengers have separate controllers. */
export function specialist(p: Pick<Profile, 'role'>) {
  return p.role === 'support' || p.role === 'relay';
}

/** Reserve the middle of a busy courtyard for groups crossing from home.
 * The defenders keep declared in-circle holds. Give relays an early choice
 * of a reachable post, then distribute other arrivals in order of travel.
 * Only friendly deployment and public geometry enter this calculation. */
export function courtyardPosts(
  w: BattleSimulation,
  m: Mission,
  own: BattleSimulation['formations'],
  groups: Company[],
) {
  const t = w.terrain;
  if (
    m.kind !== 'hold' ||
    !t.enclosure ||
    !t.insideFort(m.x, m.z) ||
    !own.some((f) => !specialist(groups[f.index].profile))
  )
    return false;
  const gate = t.fortifications.find((b) => b.isGate);
  if (!gate) return false;
  const wing = new Map<number, number>();
  for (const f of own.slice().sort((a, b) => {
    const p = groups[a.index],
      q = groups[b.index];
    return arrivalCost(p, m, t.fortLineZ, true) - arrivalCost(q, m, t.fortLineZ, true) || a.index - b.index;
  })) {
    const g = groups[f.index],
      outside = g.homeZ > t.fortLineZ;
    g.courtyard = true;
    const sign = Math.sign(g.homeX - m.x);
    if (f.stance === 'hold' && !outside && distance2(g.homeX - m.x, g.homeZ - m.z) <= m.radius) continue;
    if (specialist(g.profile)) {
      // Large independent pieces have no business occupying the throat.
      // Use the home apron while the other groups are crossing.
      if (outside && g.profile.role === 'support' && !g.crews.length) {
        g.goalX = gate.centerX + (sign || 1) * gate.length * 0.4;
        g.goalZ = t.fortLineZ + Math.max(13, f.depth * 0.5 + 5);
        continue;
      }
      g.goalX = m.x + sign * Math.min(m.radius * (outside ? 0.56 : 0.43), f.width * 0.5 + 1);
      g.goalZ = m.z + Math.min(m.radius * (outside ? 0.69 : 0.02), t.fortLineZ - m.z - f.depth * 0.5 - 4);
      continue;
    }
    const index = wing.get(sign) ?? 0;
    wing.set(sign, index + 1);
    // Inner assignments go to earlier arrivals. Later rows receive their
    // own space nearer home instead of pulling through the first arrival.
    g.goalX = m.x + sign * Math.min(m.radius * 0.58, f.width * 0.5 + 1);
    const step = Math.min(f.depth + 2, m.radius * 0.42);
    g.goalZ =
      m.z +
      Math.max(
        -m.radius * 0.65,
        Math.min(m.radius * 0.57, outside ? -m.radius * 0.5 + index * step : m.radius * 0.29 - index * step),
      );
  }
  return true;
}

/** A post outlives its first occupant. Check friendly withdrawals at the
 * same cadence as reserve releases. Only groups on the same assignment
 * and side of the courtyard can take over, once per review and per side.
 * The usual selector still owns the action, delay and recovery rules. */
export function coverVacancy(w: BattleSimulation, s: MissionState, army: 0 | 1) {
  const t = w.terrain,
    m = w.scenario.mission!;
  if (!t.enclosure || m.kind !== 'hold' || !t.insideFort(m.x, m.z)) return;
  const side = army === 0 ? 1 : -1;
  for (const gone of w.formations) {
    if (gone.armyId !== army || (!gone.isRouting && gone.aliveCount)) continue;
    const post = s.groups[gone.index];
    if (
      !post.courtyard ||
      specialist(post.profile) ||
      post.lock ||
      !post.released ||
      s.groups.some((g) => g.covering === gone.index)
    )
      continue;
    // Keep a replacement inside the circle rather than copying an exposed
    // edge assignment. Use public board coordinates and our own posts.
    const x = m.x + Math.max(-m.radius * 0.43, Math.min(m.radius * 0.43, post.goalX - m.x));
    const z = m.z + Math.max(-m.radius * 0.56, Math.min(m.radius * 0.63, post.goalZ - m.z));
    // Never assign a second owner to a post already covered by another
    // living group. Its public assignment counts even while it is moving.
    if (
      w.formations.some((f) => {
        if (f.armyId !== army || !f.aliveCount || f.isRouting) return false;
        const g = s.groups[f.index];
        return (
          g.released &&
          g.lock !== 'return' &&
          Math.abs(g.goalX - x) < Math.max(5, f.width * 0.42) &&
          Math.abs(g.goalZ - z) < Math.max(5, f.depth * 0.42)
        );
      })
    )
      continue;
    let best = Infinity,
      owner = -1;
    for (const f of w.formations) {
      if (f.armyId !== army || f.isRouting || f.aliveCount < f.initialCount * 0.28 || f.stance === 'hold')
        continue;
      const g = s.groups[f.index];
      if (
        !g.courtyard ||
        g.lock ||
        !g.released ||
        g.post !== post.post ||
        g.covering !== -1 ||
        f.index === s.stripGroup ||
        specialist(g.profile) ||
        g.profile.rider ||
        g.crews.length ||
        (g.homeX - m.x) * (post.homeX - m.x) < 0 ||
        side * (g.goalZ - z) < Math.max(5, f.depth * 0.35)
      )
        continue;
      const d = distance2(f.centroidX - x, f.centroidZ - z) + distance2(g.goalX - x, g.goalZ - z) * 0.35;
      if (d < best) {
        best = d;
        owner = f.index;
      }
    }
    if (owner < 0) continue;
    const g = s.groups[owner];
    g.covering = gone.index;
    g.retry = null;
    g.assignedAt = w.tick;
    g.goalX = x;
    g.goalZ = z;
    g.reassignments++;
    record(s, w.tick, owner, 'order', 'Take over the courtyard post vacated by ' + gone.name);
    request(s.queue, owner, w.tick);
    return;
  }
}

/** At a failed assembly, look for space in our assigned part of the public
 * circle. No rival locations or hidden occupancy queries. Score a fixed
 * set of alternatives against friendly groups and existing diversions.
 * Apart from this temporary waypoint the original post remains in force. */
export function seekSpace(w: BattleSimulation, s: MissionState, f: BattleSimulation['formations'][number]) {
  const g = s.groups[f.index],
    zone = s.score.zones[g.post],
    t = w.terrain;
  if (
    !g.courtyard ||
    g.lock ||
    specialist(g.profile) ||
    g.crews.length ||
    g.profile.rider ||
    f.centroidZ >= t.fortLineZ - 8 ||
    f.movement.trace.length
  )
    return null;
  const x = f.centroidX,
    z = f.centroidZ;
  const stride = Math.min(20, Math.max(9, zone.radius * 0.24));
  const distance = distance2(g.goalX - x, g.goalZ - z);
  const side = Math.sign(g.homeX - zone.x);
  let best = Infinity,
    next: { x: number; z: number } | null = null;
  for (let row = -1; row <= 1; row++)
    for (let col = -1; col <= 1; col++) {
      if (!col && !row) continue;
      const step = col && row ? stride * Math.SQRT1_2 : stride;
      const u = x + col * step,
        v = z + row * step;
      const remaining = distance2(u - g.goalX, v - g.goalZ);
      if (
        (u - zone.x) * side < 0 ||
        v > t.fortLineZ - 10 ||
        distance2(u - zone.x, v - zone.z) > zone.radius * 0.91 ||
        remaining > distance + stride * 0.55 ||
        t.barrierTime(x, z, u, v) < Infinity
      )
        continue;
      let cost = remaining * 0.75 + distance2(u - zone.x, v - zone.z) * 0.4;
      for (const other of w.formations) {
        if (other === f || other.armyId !== f.armyId || !other.aliveCount || other.isRouting) continue;
        const pending = s.groups[other.index].retry?.via;
        const clearance = Math.min(stride * 1.5, (f.width + other.width) * 0.35);
        cost += Math.max(0, clearance - distance2(u - other.centroidX, v - other.centroidZ)) * 2;
        if (pending) cost += Math.max(0, clearance - distance2(u - pending.x, v - pending.z)) * 2;
      }
      if (cost < best) {
        best = cost;
        next = { x: u, z: v };
      }
    }
  return { x, z, n: f.aliveCount, via: next, until: w.tick + 240 };
}

export function reviewSpace(w: BattleSimulation, f: BattleSimulation['formations'][number], g: Company) {
  const r = g.retry;
  if (!r) return;
  if (r.via && (w.tick >= r.until || distance2(r.via.x - f.centroidX, r.via.z - f.centroidZ) < 3))
    r.via = null;
  // A clock alone cannot make the same blocked arrangement feasible.
  if (
    !r.via &&
    (distance2(r.x - f.centroidX, r.z - f.centroidZ) >= 7 ||
      f.aliveCount < r.n * 0.75 ||
      f.movement.mismatch < 3)
  )
    g.retry = null;
}
