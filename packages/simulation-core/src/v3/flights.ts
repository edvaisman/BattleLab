import type { BattleSimulation } from '../BattleSimulation.js';
import { LifecycleState, unpackArmyId, unpackFormationIdx, unpackLifecycle } from '../types.js';
import { distance2 } from './numeric.js';
const active = (w: BattleSimulation, i: number) =>
  unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE && !w.mission?.carried[i];

/** Swept contact over one normalized tick, shared by both rulesets. */
export function firstTouch(x: number, z: number, dx: number, dz: number, r: number) {
  const c = x * x + z * z - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz,
    b = x * dx + z * dz;
  if (a === 0 || b >= 0) return Infinity;
  const d = b * b - a * c;
  if (d < 0) return Infinity;
  const t = c / (-b + Math.sqrt(d));
  return t <= 1 ? t : Infinity;
}

/** The shared contact solver knows nothing about game effects. Preserve the
 * payload captured when the action was committed even if its source changes. */
export function advanceFlights(
  w: BattleSimulation,
  resolve: (i: number, source: number, dx: number, dz: number, payload: number) => void,
) {
  const pos = w.projPos,
    vel = w.projVel,
    meta = w.projMeta;
  const now = w.kinematicsA,
    prev = w.prevPose;
  let write = 0;
  for (let n = 0; n < w.projCount; n++) {
    const q = n * 3,
      k = n * 4,
      source = meta[k + 3],
      side = w.projFlags[n] & 1;
    const x = pos[q],
      z = pos[q + 2],
      dt = Math.min(0.05, meta[k + 1] - meta[k]);
    const dx = vel[q] * dt,
      dz = vel[q + 2] * dt;
    let time = w.terrain.barrierTime(x, z, x + dx, z + dz, 0.12),
      other = -1;
    const span = distance2(dx, dz);
    // Grid buckets are those from the start of the tick. Cover the entire step,
    // including length beyond the first bucket. No candidate cap for contact.
    w.grid.forEachInRadius(x + dx * 0.5, z + dz * 0.5, span * 0.5 + 4, 3, Infinity, (i) => {
      if (i === source || !active(w, i)) return;
      const friendly = unpackArmyId(w.identityPacked[i]) === side;
      if (friendly && !w.assumptions.friendlyFire) return;
      const j = i * 4;
      const t = firstTouch(
        x - prev[j],
        z - prev[j + 1],
        dx - (now[j] - prev[j]) * (dt * 20),
        dz - (now[j + 1] - prev[j + 1]) * (dt * 20),
        w.kinematicsB[j + 2] + 0.2,
      );
      if (t < time) {
        other = i;
        time = t;
      }
    });
    if (other !== -1) resolve(other, source, -dx, -dz, meta[k + 2]);
    else if (time <= 1 && w.mission && source >= 0 && source < w.agentCount)
      w.mission.coverTicks[2 * unpackFormationIdx(w.identityPacked[source]) + 1] = w.tick;
    if (time <= 1 || meta[k] + dt + 1e-7 >= meta[k + 1]) continue;
    const out = write * 3;
    w.projPrev[out] = x;
    w.projPrev[out + 1] = pos[q + 1];
    w.projPrev[out + 2] = z;
    pos[out] = x + dx;
    pos[out + 1] = w.terrain.getHeight(x + dx, z + dz) + 1.3;
    pos[out + 2] = z + dz;
    if (write !== n) {
      vel.copyWithin(out, q, q + 3);
      meta.copyWithin(write * 4, k, k + 4);
      w.projFlags[write] = w.projFlags[n];
    }
    meta[write * 4] += dt;
    write++;
  }
  w.projCount = write;
}
