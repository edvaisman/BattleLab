// Offline observer only. Rebuild after stepping. The world grid still
// contains the start-of-tick pose, and can cap neighborhood visits.
import { type BattleSimulation, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';

type Slot = ReturnType<BattleSimulation['inspectSlots']>[number];
const key = (x: number, z: number) => Math.floor(x / 2) + Math.floor(z / 2) * 65536;
function insert(index: Map<number, Slot[]>, k: number, c: Slot) {
  const cell = index.get(k);
  if (cell) cell.push(c);
  else index.set(k, [c]);
}
/** Optional replay layer, in the same per-group member order as the bodies.
 * Each triple is a destination in sixteenths and the flags computed at
 * full precision. Bit 0 is a shared place, bit 1 a contested return. */
export function spaceSample(w: BattleSimulation, places?: number[][]) {
  const bodies = new Map<number, Slot[]>(),
    targets = new Map<number, Slot[]>();
  const groups = w.mission!.current.groups;
  const slots = w.formations.map((f) =>
    f.isRouting
      ? []
      : w
          .inspectSlots(f.index)
          .filter((c) => !c.seated && unpackLifecycle(w.identityPacked[c.member]) === LifecycleState.ALIVE),
  );
  const owner = new Int32Array(w.agentCount);
  for (const [i, list] of slots.entries())
    for (const c of list) {
      owner[c.member] = i;
      insert(bodies, key(c.x, c.z), c);
      insert(targets, key(c.targetX, c.targetZ), c);
    }
  const rows = [];
  for (const [id, list] of slots.entries()) {
    if (!list.length) continue;
    const f = w.formations[id],
      g = groups[id],
      m = f.movement,
      side = f.armyId;
    let error = 0,
      far = 0,
      ally = 0,
      same = 0,
      other = 0,
      shared = 0,
      mixed = 0,
      inside = 0;
    const who: Record<string, number> = {};
    for (const c of list) {
      const large = c.distance >= 4;
      error += Math.min(c.distance, 50);
      if (large) far++;
      if (c.z < w.terrain.fortLineZ) inside++;
      let d2 = 1,
        nearest = -1,
        member = Infinity,
        over = false,
        near = false;
      const dest = key(c.targetX, c.targetZ),
        actual = key(c.x, c.z);
      for (let dz = -65536; dz <= 65536; dz += 65536)
        for (let dx = -1; dx <= 1; dx++) {
          const k = dx + dz;
          if (large) {
            const cell = bodies.get(dest + k);
            if (cell)
              for (const p of cell) {
                if (p.member === c.member) continue;
                const t = (c.targetX - p.x) ** 2 + (c.targetZ - p.z) ** 2;
                if (t < d2 || (t < 1 && t === d2 && p.member < member)) {
                  d2 = t;
                  nearest = owner[p.member];
                  member = p.member;
                }
              }
          }
          if (!over) {
            const cell = targets.get(dest + k);
            if (cell)
              for (const p of cell) {
                const j = owner[p.member];
                if (
                  j !== id &&
                  w.formations[j].armyId === side &&
                  (c.targetX - p.targetX) ** 2 + (c.targetZ - p.targetZ) ** 2 < 1
                ) {
                  over = true;
                  break;
                }
              }
          }
          if (!near) {
            const cell = bodies.get(actual + k);
            if (cell)
              for (const p of cell) {
                const j = owner[p.member];
                if (
                  j !== id &&
                  w.formations[j].armyId === side &&
                  (c.x - p.x) ** 2 + (c.z - p.z) ** 2 < 1.6 ** 2
                ) {
                  near = true;
                  break;
                }
              }
          }
        }
      if (places) {
        const contested = nearest >= 0 && nearest !== id && w.formations[nearest].armyId === side;
        places[id].push(
          Math.round(16 * c.targetX),
          Math.round(16 * c.targetZ),
          Number(over) | (Number(contested) << 1),
        );
      }
      if (near) mixed++;
      if (over) shared++;
      if (nearest === id) same++;
      else if (nearest >= 0) {
        if (w.formations[nearest].armyId !== side) other++;
        else {
          ally++;
          who[nearest] = (who[nearest] ?? 0) + 1;
        }
      }
    }
    const r = (x: number) => Math.round(x * 100) / 100;
    rows.push({
      t: w.tick / 20,
      id,
      n: list.length,
      order: g.intent,
      phase: m.phase,
      error: r(error),
      far,
      ally,
      same,
      other,
      shared,
      mixed,
      inside,
      who,
      x: r(f.centroidX),
      z: r(f.centroidZ),
      u: r(f.anchorX),
      v: r(f.anchorZ),
      breadth: r(m.breadth),
      goalX: r(g.goalX),
      goalZ: r(g.goalZ),
      front: g.preceding,
      gate: m.gateSide,
      stuck: g.stuck,
    });
  }
  return rows;
}
export type SpaceRow = ReturnType<typeof spaceSample>[number];
