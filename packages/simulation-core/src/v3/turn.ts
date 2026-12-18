import type { Mission } from '@battlelab/scenario-schema';
import { movementArea } from './assignment.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { note, type Maneuver } from './fieldState.js';
import { record, type MissionState } from './state.js';
import { distance2, heading, cosine, sine } from './numeric.js';
import { request } from './schedule.js';
import { legal, type Observation, type Intent } from './policy.js';
import { flankApproachRadius, flankTurnExpiry, isFlankTurnEnabled } from './flankTurn.js';

type Point = { x: number; z: number };

/** One companion can take a free edge of a reported engagement. The
 * report is a value copied before the communication delay. A report does
 * not grant the companion sight or permit an attack. No opposing group
 * or full-information spatial query enters this selection. */
export function organizeTurn(w: BattleSimulation, s: MissionState, m: Mission) {
  if (m.kind !== 'hold' && m.kind !== 'control' && m.kind !== 'deathmatch') return;
  const t = w.terrain;
  for (const a of [0, 1] as const) {
    const r = s.reports[a];
    if (!r?.front?.engaged || r.received !== w.tick) continue;
    const source = w.formations[r.source],
      g = s.groups[r.source],
      zone = movementArea(w, s, r.post);
    if (
      !source.aliveCount ||
      source.isRouting ||
      g.lock ||
      g.profile.rider ||
      g.profile.stock ||
      !g.released ||
      g.field!.maneuver ||
      g.field!.order.task === 'rally' ||
      g.preceding >= 0 ||
      source.movement.gateSide
    )
      continue;
    const own = w.formations.filter((f) => f.armyId === a && f.aliveCount && !f.isRouting);
    if (own.some((f) => s.groups[f.index].field!.maneuver)) continue;
    const edge = r.front;
    if (distance2(edge.x - zone.x, edge.z - zone.z) > zone.radius + 8) continue;
    const nx = sine(edge.facing),
      nz = cosine(edge.facing);
    let best = Infinity,
      pick: { group: Group; move: Maneuver } | undefined;
    for (const f of own) {
      const c = s.groups[f.index],
        v = c.field!,
        p = v.passage;
      if (
        f === source ||
        c.lock ||
        !c.released ||
        c.post !== r.post ||
        c.profile.stock ||
        c.profile.rider ||
        f.movement.gateSide ||
        f.movement.trace.length ||
        c.preceding >= 0 ||
        c.pressureUntil > w.tick ||
        f.cohesion < 0.48 ||
        f.avgStamina < 0.28 ||
        v.nextManeuver > w.tick ||
        v.urgent ||
        (v.order.task !== 'secure' && v.order.task !== 'wing') ||
        (v.front && v.front.distance < 0.55 * f.depth + 4)
      )
        continue;
      if (
        p &&
        p.job !== 'shoulder' &&
        (p.job !== 'open' || (p.phase !== 'stand' && p.phase !== 'advance') || p.through < 0.6 * c.active)
      )
        continue;
      const stride = Math.min(
        zone.radius * 0.8,
        Math.max(edge.span, source.width) * 0.5 + f.width * 0.48 + 3,
      );
      const margin = Math.max(5, Math.min(22, f.width * 0.45));
      const home = { x: f.centroidX, z: f.centroidZ };
      for (const wing of [-1, 1]) {
        const sx = wing * nz,
          sz = -wing * nx;
        const point = (d: number) => ({ x: edge.x + sx * stride + nx * d, z: edge.z + sz * stride + nz * d });
        const approach = point(-Math.min(18, 0.52 * f.depth + 4));
        const end = point(Math.min(12, 0.42 * f.depth + 3));
        // A companion on the opposite side would cross the occupied line.
        if ((home.x - edge.x) * sx + (home.z - edge.z) * sz < -2) continue;
        const length = distance2(approach.x - home.x, approach.z - home.z);
        if (length > Math.max(48, zone.radius) || length < 3) continue;
        const travel = (from: Point, to: Point) => {
          if (t.hasRiver) {
            const side = Math.sign(from.z - t.getRiverCenterZ(from.x));
            for (let step = 0; step <= 6; step++) {
              const k = step / 6,
                x = from.x + (to.x - from.x) * k,
                z = from.z + (to.z - from.z) * k;
              if ((z - t.getRiverCenterZ(x)) * side < t.riverHalfWidth + margin) return false;
            }
          }
          return (
            Math.abs(to.x) < t.halfW - margin - 8 &&
            Math.abs(to.z) < t.halfD - margin - 8 &&
            distance2(to.x - zone.x, to.z - zone.z) <
              zone.radius * (m.kind === 'hold' && a === 1 ? 0.91 : 1.12) &&
            t.barrierTime(from.x, from.z, to.x, to.z, margin) === Infinity
          );
        };
        if (!travel(home, approach) || !travel(approach, end)) continue;
        let cost = length + (v.order.task === 'wing' ? 0 : 6);
        for (const ally of own) {
          if (ally === f || ally === source) continue;
          const room = distance2(ally.centroidX - end.x, ally.centroidZ - end.z);
          cost += Math.max(0, 0.4 * (ally.width + f.width) - room) * 2;
        }
        if (cost >= best || cost > zone.radius + 8) continue;
        best = cost;
        pick = {
          group: f,
          move: {
            partner: source.index,
            observed: r.tick,
            expires: w.tick + Math.round(20 * (14 + 0.8 * length)),
            stage: 'outside',
            approach,
            edge: end,
            contact: { x: edge.x, z: edge.z },
            facing: edge.facing,
          },
        };
      }
    }
    if (pick) {
      const id = pick.group.index,
        v = s.groups[id].field!;
      v.maneuver = pick.move;
      v.stats.maneuvers++;
      v.leg = null;
      request(s.queue, id, w.tick);
      const reason = 'Move around the reported front beside ' + source.name;
      record(s, w.tick, id, 'order', reason);
      note(s, w.tick, id, 'revision', reason, undefined, r.source);
    }
  }
}

/** First reach the side with the body's center, then turn in. A nearby
 * sighting on this side can replace the dated point. Stop if the partner
 * has withdrawn, the clock is closing, or the leg has expired. */
export function turnLeg<T>(
  w: BattleSimulation,
  s: MissionState,
  f: Group,
  o: Observation,
  choose: (intent: Intent, reason: string, x: number, z: number, facing: number, duration?: number) => T,
) {
  const g = s.groups[f.index],
    v = g.field!,
    plan = v.maneuver;
  if (!plan) return;
  const partner = w.formations[plan.partner];
  const gap = (p: Point) => distance2(f.centroidX - p.x, f.centroidZ - p.z);
  const stop = () => {
    v.maneuver = null;
    v.nextManeuver = w.tick + 360;
    v.leg = null;
  };
  if (
    g.lock ||
    !partner.aliveCount ||
    partner.isRouting ||
    s.groups[plan.partner].lock ||
    w.tick >= plan.expires ||
    v.urgent ||
    o.energy < 0.19 ||
    v.stress > 0.62 ||
    g.preceding >= 0 ||
    f.movement.gateSide
  ) {
    stop();
    return;
  }
  const front = v.front;
  const nearApproach = gap(plan.approach) < flankApproachRadius(w, f);
  const earlyFlankContact =
    isFlankTurnEnabled(w) &&
    !!front &&
    front.distance < f.depth * 0.45 + 3 &&
    gap(plan.approach) < Math.max(12, f.width * 0.5);
  if (plan.stage === 'outside' && (nearApproach || earlyFlankContact)) {
    plan.stage = 'turn';
    plan.expires = flankTurnExpiry(w, plan.expires);
    v.stats.reachedSide++;
    note(
      s,
      w.tick,
      f.index,
      'tactic',
      'Reached the side · turn toward occupied ground',
      undefined,
      plan.partner,
    );
  }
  if (plan.stage === 'outside') {
    if (front && front.distance < f.depth * 0.45 + 3) {
      stop();
      return;
    }
    return choose('join', 'Move beside ' + partner.name, plan.approach.x, plan.approach.z, plan.facing);
  }
  const near = front && gap(front) < Math.max(8, f.depth * 0.7 + 3);
  if (near || gap(plan.edge) < 4) {
    stop();
    return;
  }
  const target = front ?? plan.contact;
  const turn = heading(target.x - f.centroidX, target.z - f.centroidZ);
  return choose(
    front && legal(o, 'contest') ? 'contest' : 'join',
    'Turn in beside ' + partner.name,
    plan.edge.x,
    plan.edge.z,
    turn,
  );
}
