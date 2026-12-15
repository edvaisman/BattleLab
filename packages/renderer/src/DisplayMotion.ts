import { UNIT_CATALOG } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';

// Display-only interpolation data. Authoritative 4 Hz formation summaries and
// the simulation's tightly packed per-agent state are left untouched.
export class DisplayMotion {
  readonly centers;
  readonly previousHeight: Float32Array;
  readonly previousFall: Float32Array;
  readonly previousBlend: Float32Array;
  readonly crews?: Array<{ x: number; z: number; angle: number }>;
  // A one-tick action can occur between published frames. Retain it in
  // simulation seconds so a pause freezes the gesture along with the crowd.
  readonly gestureStart?: Float32Array;
  cut = 0;
  fromTime = 0;
  constructor(view: BattleSimulation) {
    this.previousHeight = new Float32Array(view.agentCount);
    this.previousFall = new Float32Array(view.agentCount);
    this.previousBlend = new Float32Array(view.agentCount);
    this.crews = view.mission?.current.groups.flatMap((g) =>
      g.crews.map(({ x, z, angle }) => ({ x, z, angle })),
    );
    if (!view.mission && view.formations.some((f) => UNIT_CATALOG[f.unitType].role === 'ranged'))
      this.gestureStart = new Float32Array(view.agentCount).fill(-Infinity);
    this.centers = view.formations.map((f) => ({
      fromX: f.centroidX,
      fromZ: f.centroidZ,
      toX: f.centroidX,
      toZ: f.centroidZ,
      fromYaw: f.facing,
      toYaw: f.facing,
      x: f.centroidX,
      z: f.centroidZ,
      yaw: f.facing,
    }));
  }
  record(index: number, x: number, z: number, yaw: number, snap: boolean) {
    const c = this.centers[index];
    c.fromX = snap ? x : c.toX;
    c.fromZ = snap ? z : c.toZ;
    c.fromYaw = snap ? yaw : c.toYaw;
    c.toX = x;
    c.toZ = z;
    c.toYaw = yaw;
  }
  sample(alpha: number) {
    for (const c of this.centers) {
      c.x = c.fromX + (c.toX - c.fromX) * alpha;
      c.z = c.fromZ + (c.toZ - c.fromZ) * alpha;
      c.yaw = c.fromYaw + angleDelta(c.fromYaw, c.toYaw) * alpha;
    }
  }
}

export function angleDelta(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
