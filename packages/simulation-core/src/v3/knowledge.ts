import type { BattleSimulation } from '../BattleSimulation.js';
import {
  LifecycleState,
  unpackArmyId,
  unpackFormationIdx,
  unpackLifecycle,
  type FormationRuntimeState as Group,
} from '../types.js';
import { record, type Contact, type MissionState } from './state.js';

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

/** A report is a memory, and a banner is an average. Neither is an
 * occupant. Sample only the public neighborhood of a currently seen flag.
 * Return a value, never an identity for the council to follow. The same
 * check is repeated from the end poses before any marker is committed. */
export function occupant(w: BattleSimulation, f: Group, c: Contact) {
  if (!c.seen || w.tick - c.tick > 12 || w.tick < c.tick) return;
  const t = w.terrain,
    a = w.kinematicsA;
  if (t.barrierTime(f.centroidX, f.centroidZ, c.x, c.z) !== Infinity) return;
  let nearest = 9 * 9,
    result: { x: number; z: number } | undefined;
  w.grid.forEachInRadius(c.x, c.z, 10, 1 << (f.armyId ^ 1), 24, (i) => {
    const id = w.identityPacked[i];
    if (
      unpackFormationIdx(id) !== c.group ||
      unpackArmyId(id) === f.armyId ||
      unpackLifecycle(id) !== LifecycleState.ALIVE ||
      w.mission!.carried[i]
    )
      return;
    const x = a[4 * i],
      z = a[4 * i + 1],
      d2 = (x - c.x) ** 2 + (z - c.z) ** 2;
    if (d2 >= nearest) return;
    const max = 68 - 30 * Math.min(1, t.getForestCover(x, z));
    if (
      (x - f.centroidX) ** 2 + (z - f.centroidZ) ** 2 > max * max ||
      t.barrierTime(f.centroidX, f.centroidZ, x, z) !== Infinity
    )
      return;
    nearest = d2;
    result = { x, z };
  });
  return result;
}

export const REPORT_DELAY = 20;
/** Capture a single observed banner every two seconds per team. The
 * general receives this copy one second later even if the observer moves,
 * loses contact or changes assignment. Its original observation time
 * determines expiry. Rotate through senders to avoid first-index priority. */
export function report(w: BattleSimulation, s: MissionState) {
  for (const army of [0, 1] as const) {
    const previous = s.reports[army];
    if (previous && w.tick - previous.tick >= MEMORY_TICKS) s.reports[army] = null;
    const pending = s.pendingReports[army];
    if (pending && w.tick >= pending.received) {
      s.pendingReports[army] = null;
      if (w.tick - pending.tick < MEMORY_TICKS) {
        s.reports[army] = pending;
        s.messages[army]++;
      }
    }
    if (w.tick % 40 !== 0) continue;
    const n = w.formations.length;
    for (let i = 0; i < n; i++) {
      const f = w.formations[(s.nextSource[army] + i) % n];
      if (f.armyId !== army || !f.aliveCount || f.isRouting) continue;
      const g = s.groups[f.index],
        c = g.contact;
      if (!c?.seen || w.tick - c.tick > 20) continue;
      const front = g.field?.front;
      s.pendingReports[army] = {
        ...(front
          ? {
              front: {
                x: front.x,
                z: front.z,
                span: front.span,
                facing: f.facing,
                engaged: g.pressureUntil > w.tick || front.distance < 0.6 * f.depth + 5,
              },
            }
          : {}),
        army,
        source: f.index,
        post: g.post,
        tick: c.tick,
        received: w.tick + REPORT_DELAY,
        x: c.x,
        z: c.z,
      };
      s.nextSource[army] = (f.index + 1) % n;
      break;
    }
  }
}
