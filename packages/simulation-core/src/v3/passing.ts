import { counterflow } from './traffic.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationMovement } from '../maneuver.js';
import { LifecycleState, unpackArmyId, unpackLifecycle } from '../types.js';
import { cosine, sine, distance2 } from './numeric.js';

/** A person trying to return to a slot immediately in front of a wide
 * departing piece or an isolated straggler can cancel its entire step.
 * Collect requests
 * against the common starting pose. The closest one wins. This changes a
 * walking destination for one tick only, never a position or slot owner. */
export class Passing {
  readonly gap: Float32Array;
  readonly x: Float32Array;
  readonly z: Float32Array;
  constructor(count: number) {
    this.gap = new Float32Array(count);
    this.x = new Float32Array(count);
    this.z = new Float32Array(count);
  }
  prepare(w: BattleSimulation, move: FormationMovement) {
    this.gap.fill(0);
    counterflow(w, move, this);
    const a = w.kinematicsA,
      b = w.kinematicsB,
      ids = w.identityPacked;
    for (const f of w.formations) {
      if (!f.isRouting || !f.aliveCount) continue;
      const last = f.aliveCount <= 4 && w.tick - f.movement.routedAt > 120;
      if (!last && b[f.startAgentIdx * 4 + 2] < 1.25) continue;
      const cos = cosine(f.facing),
        sin = sine(f.facing);
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (unpackLifecycle(ids[i]) !== LifecycleState.ROUTING) continue;
        const x = a[i * 4],
          z = a[i * 4 + 1],
          radius = b[i * 4 + 2];
        const slot = move.slot(f, w.slotIndex[i], x, z, cos, sin);
        let sx = slot.x - x,
          sz = slot.z - z;
        if (sx * sx + sz * sz < 2.25) {
          // Reaching the moving slot does not end the passage.
          sx = f.movement.nextX - x;
          sz = f.movement.nextZ - z;
        }
        const d = distance2(sx, sz);
        if (d < 0.4) continue;
        const dx = sx / d,
          dz = sz / d;
        const reach = radius + 3.6;
        w.grid.forEachInRadius(x, z, reach, 1 << f.armyId, 24, (j) => {
          if (unpackArmyId(ids[j]) !== f.armyId || unpackLifecycle(ids[j]) !== LifecycleState.ALIVE) return;
          const k = j * 4,
            small = b[k + 2];
          if (last ? small > radius + 0.3 : small * 1.7 >= radius) return;
          const rx = a[k] - x,
            rz = a[k + 1] - z;
          const ahead = rx * dx + rz * dz;
          const lateral = rx * dz - rz * dx;
          const width = radius + small + 0.65;
          if (ahead < -width || ahead > reach || Math.abs(lateral) > width + 0.8) return;
          const q = rx * rx + rz * rz + 0.001;
          if (this.gap[j] && this.gap[j] <= q) return;
          if (w.terrain.barrierTime(x, z, a[k], a[k + 1]) !== Infinity) return;
          this.gap[j] = q;
          const offset = (lateral < 0 ? -1 : 1) * Math.max(0, width - Math.abs(lateral));
          this.x[j] = a[k] + dz * offset;
          this.z[j] = a[k + 1] - dx * offset;
        });
      }
    }
  }
}
