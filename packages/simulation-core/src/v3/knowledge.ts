import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { record, type MissionState } from './state.js';

export const MEMORY_TICKS = 120;
/** A formation has a public map and a visible flag at its actual group center.
 * Only the last observed flag is retained. No instance or live target reference
 * is ever given to the selector or used to pursue a missing group. */
export function observe(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    t = w.terrain,
    x = f.centroidX,
    z = f.centroidZ;
  const old = g.contact;
  let best: Group | undefined,
    score = Infinity;
  for (const other of w.formations) {
    if (other.armyId === f.armyId || !other.aliveCount || other.isRouting) continue;
    const a = other.centroidX,
      b = other.centroidZ;
    const d2 = (a - x) ** 2 + (b - z) ** 2;
    // Wood tiles shorten the marker reveal radius. Buildings and closed walls are opaque.
    const max = 68 - 30 * Math.min(1, t.getForestCover(a, b));
    if (d2 > max * max) continue;
    const rank = d2 * (old?.group === other.index ? 0.78 : 1);
    if (rank >= score || t.barrierTime(x, z, a, b) < Infinity) continue;
    score = rank;
    best = other;
  }
  if (best) {
    if (!old?.seen || old.group !== best.index) {
      g.stats.observed++;
      record(s, w.tick, f.index, 'contact', 'Opposing banner in view');
    }
    const signal = s.groups[best.index].profile.stock > 0;
    const same = old?.seen && old.group === best.index;
    const firstSeen = same ? (old.firstSeen ?? old.tick) : w.tick;
    // Compare two observed locations of the same flag. A change of
    // distance alone could reflect movement by the observer.
    let movingAwayUntil = same ? (old.movingAwayUntil ?? 0) : 0;
    if (same && w.tick > old.tick && w.tick - old.tick <= 24) {
      const dx = old.x - x,
        dz = old.z - z;
      const away = dx * (best.centroidX - old.x) + dz * (best.centroidZ - old.z);
      if (away > Math.sqrt(dx * dx + dz * dz) * 0.045 * (w.tick - old.tick)) movingAwayUntil = w.tick + 26;
      else if (away < 0) movingAwayUntil = 0;
    }
    g.contact = {
      group: best.index,
      tick: w.tick,
      x: best.centroidX,
      z: best.centroidZ,
      seen: true,
      signal,
      mounted: s.groups[best.index].riding,
      firstSeen,
      movingAwayUntil,
    };
    return;
  }
  if (!old) return;
  if (old.seen) {
    old.seen = false;
    g.stats.lost++;
    record(s, w.tick, f.index, 'lost', 'Contact lost. Last position retained.');
  }
  if (w.tick - old.tick >= MEMORY_TICKS) {
    g.stats.expired++;
    g.contact = null;
    record(s, w.tick, f.index, 'expire', 'Last position expired');
  }
}

/** Share only an already observed marker. Local updates never refresh its date. */
export function report(w: BattleSimulation, s: MissionState) {
  for (const army of [0, 1] as const) {
    const previous = s.reports[army];
    if (previous && w.tick - previous.tick >= MEMORY_TICKS) s.reports[army] = null;
    if (w.tick % 40 !== 0) continue;
    for (const f of w.formations) {
      if (f.armyId !== army || !f.aliveCount || f.isRouting) continue;
      const c = s.groups[f.index].contact;
      if (!c?.seen || w.tick - c.tick > 20) continue;
      s.reports[army] = { army, source: f.index, tick: c.tick, x: c.x, z: c.z };
      break;
    }
  }
}
