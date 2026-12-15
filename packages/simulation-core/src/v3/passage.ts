import { followLine, supportStation } from './support.js';
import { doctrine, type Mission } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { note, type Passage } from './fieldState.js';
import type { MissionState } from './state.js';
import { distance2, heading } from './numeric.js';
import { assign } from './assignment.js';
import { specialist } from './roles.js';
import { legal, type Observation, type Intent } from './policy.js';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** Divide a public entrance into responsibilities. A post on the near
 * bank is never a place in the transit queue. Rank uses friendly deployment
 * only. Both sides can make their plans before seeing anyone. */
export function planPassages(w: BattleSimulation, s: MissionState, m: Mission) {
  const t = w.terrain;
  if (m.kind !== 'hold' || !t.enclosure || t.hasRiver || t.blocks.length || !t.insideFort(m.x, m.z)) return;
  const gate = t.fortifications.find((b) => b.isGate);
  if (!gate) return;
  const x = gate.centerX,
    z = t.fortLineZ,
    width = gate.length;
  for (const army of [0, 1] as const) {
    const own = w.formations.filter((f) => {
      if (f.armyId !== army) return false;
      const g = s.groups[f.index];
      return g.released && !g.profile.rider && !g.crews.length && g.homeZ > z === (army === 0);
    });
    const cost = (f: Group) => {
      const g = s.groups[f.index];
      return distance2(g.homeX - x, g.homeZ - z);
    };
    const lines = own
      .filter((f) => !s.groups[f.index].profile.stock)
      .sort((a, b) => cost(a) - cost(b) || a.index - b.index);
    if (!lines.length) continue;
    const wingOf = (f: Group) => (s.groups[f.index].homeX < x ? -1 : 1);
    const both = lines.some((f) => wingOf(f) < 0) && lines.some((f) => wingOf(f) > 0);
    const set = (
      f: Group,
      job: Passage['job'],
      wing: number,
      rank: number,
      partner: number,
      px: number,
      pz: number,
      reason: string,
    ) => {
      const g = s.groups[f.index],
        v = g.field!;
      v.passage = {
        x,
        z,
        width,
        wing,
        rank,
        job,
        through: 0,
        holding: 0,
        phase: job === 'cover' ? 'support' : army ? 'stand' : 'approach',
        since: 0,
      };
      assign(w, s, f, {
        x: px,
        z: pz,
        tick: 0,
        partner,
        reason,
        task: job === 'cover' ? 'support' : job === 'shoulder' || job === 'open' ? 'wing' : 'secure',
      });
    };
    for (const wing of [-1, 1]) {
      const row = lines.filter((f) => wingOf(f) === wing);
      const first = row[0];
      if (!first) continue;
      for (const [rank, f] of row.entries()) {
        if (army === 0) {
          const fan = rank % 2 === 0 && (both || row.length > 1);
          const lateral = fan
            ? Math.min(m.radius * 0.68, width * 0.5 + f.width * 0.38)
            : Math.min(m.radius * 0.34, f.width * 0.5 + 1);
          const back = rank < 2 ? (fan ? 0.34 : 0.04) : fan ? -0.19 : -0.43;
          const px = m.x + wing * lateral,
            pz = Math.min(m.z + m.radius * back, z - 9 - f.depth * 0.5);
          set(
            f,
            fan ? 'open' : 'follow',
            wing,
            rank,
            rank ? row[rank - 1].index : -1,
            px,
            pz,
            fan
              ? 'Clear the exit and turn onto the outer ground'
              : 'Follow through the gap toward the objective',
          );
        } else {
          // Only the first two ranks cover an entrance. Keep the remaining
          // groups responsible for the objective even when the gate is busy.
          if (rank > 1 || lines.length < 2) continue;
          const inner = both ? Math.min(first.width * 0.5 + 0.35, width * 0.32) : 0;
          const offset = rank ? inner + 0.48 * (first.width + f.width) : inner;
          const px = x + wing * offset,
            pz = z - 0.5 * f.depth - (rank ? 17 : 5);
          if (distance2(px - m.x, pz - m.z) > m.radius + f.width * 0.42 || !t.insideFort(px, pz)) continue;
          set(
            f,
            rank ? 'shoulder' : 'seal',
            wing,
            rank,
            rank ? first.index : -1,
            px,
            pz,
            rank ? 'Keep the outside of the entrance covered' : 'Close the entrance from inside',
          );
        }
      }
    }
    // Allocate a separate apron beside the lane, facing the opening. Depth
    // includes the front half of the supporting formation.
    const load = [0, 0];
    for (const f of own
      .filter((f) => specialist(s.groups[f.index].profile))
      .sort((a, b) => b.width - a.width || a.index - b.index)) {
      const g = s.groups[f.index];
      const partner = lines.find((l) => wingOf(l) === wingOf(f)) ?? lines[0];
      const wing = wingOf(partner),
        k = wing < 0 ? 0 : 1;
      if (army && !s.groups[partner.index].field!.passage) continue;
      const back = army ? partner.depth + f.depth * 0.5 + 8 : f.depth * 0.5 + 5;
      const px = army ? x + wing * (f.width * 0.5 + 1) : x + wing * (width * 0.29 + f.width * 0.5);
      const pz = z + (army ? -1 : 1) * (back + Math.min(load[k], g.field!.gear.reach * 0.19));
      load[k] += f.depth + 3;
      set(f, 'cover', wing, 0, partner.index, px, pz, 'Cover ' + partner.name + ' from beside the route');
    }
  }
}

export function reviewPassages(w: BattleSimulation, s: MissionState) {
  for (const f of w.formations) {
    const g = s.groups[f.index],
      v = g.field!,
      p = v.passage;
    if (!p || g.lock || !g.released || f.isRouting || !f.aliveCount) continue;
    if (p.job === 'cover') followLine(w, s, f);
    if (p.job === 'open' || p.job === 'follow') {
      let phase = p.phase;
      if (
        phase === 'advance' &&
        p.through >= 0.8 * g.active &&
        distance2(f.centroidX - g.goalX, f.centroidZ - g.goalZ) < 8
      )
        phase = 'stand';
      if (
        phase === 'spread' &&
        (p.wing * (f.centroidX - p.x) > 0.53 * p.width ||
          (w.tick - p.since >= 560 && p.through > g.active * 0.5))
      )
        phase = 'advance';
      if (phase === 'approach' || phase === 'cross') {
        if (p.through >= 0.12 * g.active && f.anchorZ < p.z - 4)
          phase = p.job === 'open' ? 'spread' : 'advance';
        else if (p.through || f.movement.gateSide) phase = 'cross';
      }
      if (p.phase !== phase) {
        p.phase = phase;
        p.since = w.tick;
        if (phase === 'spread')
          note(s, w.tick, f.index, 'tactic', 'First files clear · make room for the next group');
      }
    }
  }
}

type Choose<T> = (
  intent: Intent,
  reason: string,
  x: number,
  z: number,
  facing: number,
  duration?: number,
) => T;
export function passageLeg<T>(
  w: BattleSimulation,
  s: MissionState,
  f: Group,
  o: Observation,
  choose: Choose<T>,
) {
  const g = s.groups[f.index],
    v = g.field!,
    a = v.order,
    p = v.passage;
  if (!p || g.lock || !g.released || f.isRouting) return;
  const front = v.front;
  if (p.job === 'cover') {
    const at = supportStation(w, s, f);
    const near = distance2(f.anchorX - at.x, f.anchorZ - at.z) < 4;
    const angle = f.armyId ? 0 : Math.PI;
    const use = near && legal(o, 'relay');
    return choose(
      use ? 'relay' : 'join',
      !o.hasTokens
        ? 'Remain clear of the route after stock runs out'
        : use && a.partner >= 0
          ? 'Support ' + w.formations[a.partner].name + ' from a clear station'
          : a.reason,
      at.x,
      at.z,
      angle,
      42,
    );
  }
  if (p.phase === 'stand' && (p.job === 'open' || p.job === 'follow')) return;
  const guard =
    legal(o, 'guard') &&
    (o.pressured || o.warned) &&
    (p.job === 'seal' || doctrine[g.profile.drill].protect + v.stress * 0.65 > (v.urgent ? 0.88 : 0.48));
  const intent = guard ? 'guard' : front && legal(o, 'contest') ? 'contest' : 'join';
  if (p.job === 'seal' || p.job === 'shoulder') {
    if (p.job === 'shoulder' && front) {
      const visible = v.aim.filter((q) => q.z < p.z - 6 && p.wing * (q.x - p.x) > p.width * 0.34);
      if (visible.length) {
        const local = visible.reduce((l, r) =>
          distance2(l.x - f.centroidX, l.z - f.centroidZ) < distance2(r.x - f.centroidX, r.z - f.centroidZ)
            ? l
            : r,
        );
        const shift = clamp((local.x - a.x) * p.wing + f.width * 0.3, -f.width * 0.36, f.width * 0.15);
        const x = a.x + p.wing * shift,
          z = Math.min(p.z - f.depth * 0.5 - 5, clamp(local.z - f.depth * 0.4, a.z - 10, a.z + 10));
        return choose(
          intent,
          'Turn toward the observed gap beside the watch',
          x,
          z,
          heading(local.x - x, local.z - z),
        );
      }
    }
    const turn = p.job === 'shoulder' && front ? heading(-p.wing * 0.5, 1) : 0;
    return choose(intent, a.reason, a.x, a.z, turn);
  }
  // An individual contact may orient the line, but it cannot cancel the
  // responsibility to clear the route for the rest of the army.
  if (p.phase === 'spread') {
    const edge = p.x + p.wing * (p.width * 0.5 + f.width * 0.41);
    const along = p.z - Math.max(10, 0.5 * f.depth + 5);
    return choose(
      front ? 'contest' : 'join',
      'Turn out beyond the opening · clear the following lane',
      edge,
      along,
      Math.PI,
    );
  }
  const outside = p.phase === 'approach' || p.phase === 'cross';
  const turn = !outside && front ? clamp((front.x - f.centroidX) / Math.max(8, f.width), -0.54, 0.54) : 0;
  return choose(
    outside ? 'join' : intent,
    outside ? 'Pass through the assigned lane' : a.reason,
    a.x,
    a.z,
    heading(turn, -1),
  );
}
