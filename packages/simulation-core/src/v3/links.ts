import { localScaleX } from '../maneuver.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import { LifecycleState, unpackLifecycle, type FormationRuntimeState as Group } from '../types.js';
import { cosine, sine } from './numeric.js';

/** An adjacent pair of matching tiles extends a tag. Check real owners,
 * their current row and spacing after movement. A roster index alone says
 * nothing about who is in that slot after ranks close. */
export class RowLinks {
  private owners: Int32Array;
  constructor(n: number) {
    this.owners = new Int32Array(n);
  }
  rebuild(w: BattleSimulation, f: Group) {
    for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j++) this.owners[w.slotIndex[j]] = j;
  }
  aligned(w: BattleSimulation, f: Group, i: number) {
    const slot = w.slotIndex[i],
      col = slot % f.cols;
    return (
      (col > 0 && this.pair(w, f, i, slot, slot - 1)) ||
      (col + 1 < f.cols && slot + 1 < f.initialCount && this.pair(w, f, i, slot, slot + 1))
    );
  }
  private pair(w: BattleSimulation, f: Group, i: number, slot: number, next: number) {
    const j = this.owners[next];
    if (unpackLifecycle(w.identityPacked[j]) !== LifecycleState.ALIVE || w.mission!.carried[j]) return false;
    const a = w.kinematicsA,
      x = a[4 * i],
      z = a[4 * i + 1],
      dx = a[4 * j] - x,
      dz = a[4 * j + 1] - z;
    const gap = (f.slotLocalX[next] - f.slotLocalX[slot]) * localScaleX(f.movement);
    const error = (dx - gap * cosine(f.facing)) ** 2 + (dz + gap * sine(f.facing)) ** 2;
    return (
      dx * dx + dz * dz >= 0.6 ** 2 &&
      error <= 0.75 ** 2 &&
      w.terrain.barrierTime(x, z, x + dx, z + dz) === Infinity
    );
  }
}
