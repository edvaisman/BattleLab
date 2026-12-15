import type { Mission } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { Company } from './state.js';
import { arrivalCost, courtyardPosts, specialist } from './roles.js';
import { inZone } from './objective.js';

type Box = { x: number; z: number; halfW: number; halfD: number };
function overlap(a: Box, b: Box) {
  const wide = Math.min(a.x + a.halfW, b.x + b.halfW) - Math.max(a.x - a.halfW, b.x - b.halfW);
  if (wide <= 0) return 0;
  const deep = Math.min(a.z + a.halfD, b.z + b.halfD) - Math.max(a.z - a.halfD, b.z - b.halfD);
  return wide * Math.max(0, deep);
}

/** Reserve group footprints once at deployment. Each side sees only its own
 * assignments and public terrain. An assignment is a preference for the
 * guide. The fine solver remains responsible for terrain and other actors.
 * At most 80 groups, 441 candidate points per group, no per-tick cost. */
export function reserveGround(w: BattleSimulation, m: Mission, groups: Company[]) {
  if (m.district || m.kind === 'plazas' || m.kind === 'passage' || m.kind === 'withdraw') return;
  const t = w.terrain;
  const inside = t.enclosure && t.insideFort(m.x, m.z);
  for (const side of [0, 1]) {
    const people = w.formations.filter((f) => f.armyId === side);
    const area = people.reduce((sum, f) => sum + (f.width + 1) * (f.depth + 1), 0);
    if (people.length < 2 || area < Math.PI * m.radius * m.radius * 0.33) continue;
    const posts = courtyardPosts(w, m, people, groups);
    const occupied: Box[] = [];
    const approach = people
      .map((f) => {
        const g = groups[f.index];
        const hold = f.stance === 'hold' && inZone(m, g.homeX, g.homeZ);
        const distance = arrivalCost(g, m, t.fortLineZ, posts);
        const apron = posts && g.goalZ > t.fortLineZ;
        // The apron is separate from all the courtyard reservations.
        const priority =
          posts && g.homeZ < t.fortLineZ ? (specialist(g.profile) ? 1 : g.goalZ > m.z ? 0 : 2) : 0;
        return { f, g, hold: hold || apron, priority, distance };
      })
      .sort(
        (a, b) =>
          Number(b.hold) - Number(a.hold) ||
          a.priority - b.priority ||
          a.distance - b.distance ||
          (a.f.id === b.f.id ? 0 : a.f.id < b.f.id ? -1 : 1),
      );
    const step = m.radius / 10;
    const planned = new Set<number>();
    for (const { f, g, hold } of approach) {
      // Approach posts for marker roles belong to the entry path. They
      // are never overflow space at the opposite edge of the courtyard.
      if (posts && g.homeZ > t.fortLineZ && specialist(g.profile)) continue;
      if (planned.has(f.index)) continue;
      planned.add(f.index);
      const halfW = f.width * 0.5 + 1,
        halfD = f.depth * 0.5 + 1;
      const originalX = g.goalX,
        originalZ = g.goalZ;
      // Reserve symmetric wings together. Otherwise the first group in the
      // scenario array gets the first choice of central space on both sides.
      const centered = Math.abs(g.homeX - m.x) < 0.001;
      const mate = centered
        ? undefined
        : approach.find(
            (other) =>
              !planned.has(other.f.index) &&
              other.hold === hold &&
              groups[other.f.index].profile.role === g.profile.role &&
              Math.abs(other.g.homeX + g.homeX - 2 * m.x) < 0.001 &&
              Math.abs(other.g.homeZ - g.homeZ) < 0.001 &&
              other.f.width === f.width &&
              other.f.depth === f.depth,
          );
      const twin = { x: 2 * m.x - originalX, z: originalZ, halfW, halfD };
      if (!hold) {
        let best = Infinity;
        const box = { x: originalX, z: originalZ, halfW, halfD };
        for (let iz = -9; iz <= 9; iz++)
          for (let ix = -9; ix <= 9; ix++) {
            const r2 = ix * ix + iz * iz;
            if (r2 > 90) continue;
            if ((centered && ix !== 0) || (mate && ix * (g.homeX - m.x) <= 0)) continue;
            const x = m.x + ix * step,
              z = m.z + iz * step;
            if (Math.abs(x) > t.halfW - 15 || Math.abs(z) > t.halfD - 15) continue;
            if (inside && (!t.insideFort(x, z) || z + Math.min(halfD, 16) > t.fortLineZ - 3)) continue;
            // Prefer nearby lanes and avoid wasting the outer ranks outside
            // the circle. Penalize changes of wing even on a crowded board.
            const edge =
              Math.max(0, Math.abs(x - m.x) + halfW - m.radius) ** 2 +
              Math.max(0, Math.abs(z - m.z) + halfD - m.radius) ** 2;
            let cost =
              (x - originalX) ** 2 +
              (z - originalZ) ** 2 * 0.55 +
              edge * 1.6 +
              ((x - m.x) * (g.homeX - m.x) < 0 ? m.radius * m.radius * 0.7 : 0);
            if (cost >= best) continue;
            box.x = x;
            box.z = z;
            if (mate) {
              twin.x = 2 * m.x - x;
              twin.z = z;
              cost += overlap(box, twin) * 14;
            }
            for (const used of occupied) {
              cost += mate ? (overlap(box, used) + overlap(twin, used)) * 7 : overlap(box, used) * 14;
              if (cost >= best) break;
            }
            if (cost < best) {
              g.goalX = x;
              g.goalZ = z;
              best = cost;
            }
          }
      }
      occupied.push({ x: g.goalX, z: g.goalZ, halfW, halfD });
      if (mate) {
        if (!hold) {
          mate.g.goalX = 2 * m.x - g.goalX;
          mate.g.goalZ = g.goalZ;
        }
        occupied.push({ x: mate.g.goalX, z: mate.g.goalZ, halfW, halfD });
        planned.add(mate.f.index);
      }
    }
  }
}
