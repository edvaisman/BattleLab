import { movementArea } from './assignment.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { LifecycleState, unpackLifecycle } from '../types.js';
import type { MissionState } from './state.js';
import { distance2 } from './numeric.js';
import { record } from './state.js';
import { assign } from './assignment.js';
import { note } from './fieldState.js';

/** Estimate usable places for the people who still have stock. A proposal
 * is cheap and sparse, and never authorizes an action. The actual resolver
 * tests each participant again from its own position. */
export function supportStation(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    v = g.field!,
    a = v.order,
    p = v.passage!;
  const line = a.partner >= 0 ? w.formations[a.partner] : null;
  const dir = f.armyId ? -1 : 1;
  if (p.phase === 'moving') return a;
  if (!g.tokens) return { x: a.x + p.wing * 6, z: a.z + dir * Math.min(f.depth * 0.52, 12) };
  const engaged = line && line.aliveCount && !line.isRouting && !s.groups[line.index].lock;
  // Wait behind a delayed friendly front. Never walk back out to a
  // retreating or detached group.
  if (engaged && !f.armyId && line.centroidZ > p.z + 5) {
    const z = Math.min(g.homeZ, Math.max(a.z, line.centroidZ + (line.depth + f.depth) * 0.45 + 3));
    return { x: a.x, z };
  }
  return usefulGround(w, s, f, a, dir, p.wing);
}

/** The same station search also works beside a moving partner on
 * unobstructed ground. The depth band is measured from the friendly line
 * so sight of a distant group cannot pull a specialist out in front. */
export function screen(w: BattleSimulation, s: MissionState, f: Group, line: Group, dir: number) {
  const g = s.groups[f.index],
    v = g.field!,
    ally = s.groups[line.index],
    t = w.terrain;
  if (
    !ally.released ||
    ally.field!.order.task === 'rally' ||
    ally.intent === 'return' ||
    g.crews.length ||
    t.blocks.length ||
    t.hasRiver ||
    t.hasFortifications
  )
    return;
  const zone = movementArea(w, s, g.post);
  const side = Math.sign(g.homeX - line.centroidX) || Math.sign(v.order.x - zone.x) || 1;
  const gap = Math.min(v.gear.reach * 0.7, (f.depth + line.depth) * 0.5 + 5);
  const x = line.centroidX + Math.max(-12, Math.min(12, v.order.x - line.centroidX)),
    z = line.centroidZ + dir * gap;
  // Leave a secured objective only for a useful, nearby position.
  if (distance2(x - zone.x, z - zone.z) > zone.radius && v.inside >= 0.65 * g.active) return;
  if (Math.abs(x) > t.halfW - 0.5 * f.width - 9 || Math.abs(z) > t.halfD - 0.5 * f.depth - 9) return;
  if (v.station && distance2(v.station.x - x, v.station.z - z) > gap * 0.72) v.station = null;
  return usefulGround(w, s, f, { x, z }, dir, side);
}
function usefulGround(
  w: BattleSimulation,
  s: MissionState,
  f: Group,
  a: { x: number; z: number },
  dir: number,
  wing: number,
) {
  const g = s.groups[f.index],
    v = g.field!,
    p = v.passage;
  const line = w.formations[v.order.partner];
  const engaged = line && line.aliveCount && !line.isRouting && !s.groups[line.index].lock;
  if (v.station && v.station.until > w.tick) return v.station;
  const spots = v.aim;
  if (!spots.length || distance2(f.centroidX - a.x, f.centroidZ - a.z) > Math.max(22, 0.7 * f.depth))
    return a;
  const t = w.terrain,
    reach = v.gear.reach;
  const old = v.station ?? a;
  const people: number[] = [];
  for (let j = 0; j < f.initialCount; j += Math.max(1, Math.floor(f.initialCount / 36))) {
    const i = f.startAgentIdx + j;
    if (w.ammo[i] && unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE && !w.mission!.carried[i])
      people.push(i);
  }
  let best = -Infinity;
  let selected = { x: old.x, z: old.z, until: w.tick + 120 };
  const a4 = w.kinematicsA;
  const step = Math.min(f.width * 0.2, reach * 0.28);
  for (const dx of [0, -step, step, -1.6 * step]) {
    for (const dz of [0, -6, 7]) {
      const x = a.x + dx * wing,
        z = a.z + dz * dir;
      const bank = p?.phase === 'inside' ? -1 : dir;
      if (
        (p && ((x - p.x) * wing < f.width * 0.5 + 1 || (z - p.z) * bank < f.depth * 0.5 + 4)) ||
        Math.abs(x) + f.width * 0.5 + 8 > t.halfW ||
        Math.abs(z) + f.depth * 0.5 + 8 > t.halfD ||
        (engaged && (z - line.centroidZ) * dir < (line.depth + f.depth) * 0.34) ||
        t.barrierTime(f.centroidX, f.centroidZ, x, z, 2) !== Infinity
      )
        continue;
      const moved = distance2(x - old.x, z - old.z);
      let value = -moved * 0.13 + 2 * t.getForestCover(x, z);
      for (const i of people) {
        const sx = x + a4[4 * i] - f.centroidX,
          sz = z + a4[4 * i + 1] - f.centroidZ;
        for (const q of spots) {
          const gap = distance2(sx - q.x, sz - q.z);
          if (gap > reach || gap < 2 || (sz - q.z) * dir < 0 || t.barrierTime(sx, sz, q.x, q.z) !== Infinity)
            continue;
          value += 1;
          break;
        }
      }
      if (value > best) {
        best = value;
        selected = { x, z, until: w.tick + 120 };
      }
    }
  }
  if (selected.x !== old.x || selected.z !== old.z) {
    v.stats.stations++;
    if (v.stats.stations === 1)
      note(
        s,
        w.tick,
        f.index,
        'tactic',
        'Shift to a clearer position behind the line',
        undefined,
        v.order.partner,
      );
  }
  v.station = selected;
  return selected;
}

/** Advance the support post only after the transit line has cleared its
 * own lane and a partner has physically created room on the other bank.
 * Hold a sustained window so a single crossing or a brief lull cannot send
 * an entire second line through the formation ahead. */
export function followLine(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    v = g.field!,
    p = v.passage!;
  if (f.armyId || p.job !== 'cover') return;
  if (p.phase === 'moving') {
    if (p.through >= 0.7 * g.active && !f.movement.gateSide) {
      p.phase = 'inside';
      p.since = w.tick;
      note(s, w.tick, f.index, 'tactic', 'Set up behind the line inside the entrance');
    }
    return;
  }
  if (
    p.phase === 'inside' &&
    g.tokens &&
    v.order.partner >= 0 &&
    w.tick - p.since >= 100 &&
    w.tick - v.shotsAt >= 100
  ) {
    const line = w.formations[v.order.partner],
      ally = s.groups[line.index];
    const gap = Math.max((line.depth + f.depth) * 0.5 + 4, v.gear.reach * 0.58);
    const z = line.centroidZ + gap;
    if (
      !line.isRouting &&
      ally.active &&
      ally.released &&
      !ally.lock &&
      g.goalZ - z > 7 &&
      w.terrain.insideFort(g.goalX, z) &&
      w.terrain.barrierTime(f.centroidX, f.centroidZ, g.goalX, z, 2) === Infinity
    ) {
      const reason = 'Keep pace behind ' + line.name;
      if (assign(w, s, f, { ...v.order, z, tick: w.tick, reason })) p.since = w.tick;
    }
    return;
  }
  if (p.phase !== 'support' || !g.tokens) return;
  let partner: Group | undefined;
  let busy = false;
  for (const other of w.formations) {
    if (f === other || other.armyId !== f.armyId || !other.aliveCount || other.isRouting) continue;
    const ally = s.groups[other.index],
      q = ally.field!.passage;
    if (!ally.released || ally.lock || !q || q.wing !== p.wing) continue;
    if (q.job === 'cover') {
      if (q.phase === 'moving' || q.phase === 'inside') busy = true;
      continue;
    }
    if (q.job !== 'open' && q.job !== 'follow') continue;
    if (q.through < ally.active * 0.7 || other.centroidZ > p.z - 8) busy = true;
    if (other.centroidZ + (other.depth + f.depth) * 0.5 + 6 > p.z - f.depth * 0.5 - 6) continue;
    if (!partner || other.centroidZ > partner.centroidZ) partner = other;
  }
  if (!partner || busy || w.tick - v.shotsAt < 140 || f.movement.gateSide) {
    p.window = 0;
    return;
  }
  p.window = (p.window ?? 0) + 20;
  if (p.window < 120) return;
  const z = partner.centroidZ + Math.max((partner.depth + f.depth) * 0.5 + 4, v.gear.reach * 0.58);
  if (z > p.z - f.depth * 0.5 - 5) return;
  const x = p.x + p.wing * (f.width * 0.5 + 1);
  if (
    !w.terrain.insideFort(x, z) ||
    w.terrain.barrierTime(partner.centroidX, partner.centroidZ, x, z, 2) !== Infinity
  )
    return;
  const reason = 'Lane clear · take a supporting position behind ' + partner.name;
  if (!assign(w, s, f, { task: 'support', x, z, tick: w.tick, reason, partner: partner.index })) return;
  p.phase = 'moving';
  p.since = w.tick;
  note(s, w.tick, f.index, 'revision', reason, undefined, partner.index);
  record(s, w.tick, f.index, 'order', reason);
}
