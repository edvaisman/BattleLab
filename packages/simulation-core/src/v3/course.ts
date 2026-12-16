import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import type { MissionState } from './state.js';
import { distance2 } from './numeric.js';

/** Value short alternative steps using only public ground and friendly
 * footprints. Existing corridors remain responsible for barriers and queues.
 * An alternative must beat continuing forward by a meaningful margin. */
export function course(
  w: BattleSimulation,
  s: MissionState,
  f: Group,
  u: number,
  b: number,
  mode: 'cover' | 'clear' | 'edge',
) {
  const x = f.centroidX,
    z = f.centroidZ,
    g = s.groups[f.index],
    v = g.field!;
  const t = w.terrain,
    m = f.movement;
  if (g.preceding >= 0 || m.gateSide || m.trace.length || !g.released || g.lock) return null;
  if (v.clearLeg && v.clearLeg.until > w.tick && distance2(x - v.clearLeg.x, z - v.clearLeg.z) > 2)
    return v.clearLeg;
  const dist = distance2(u - x, b - z);
  if (dist < 1) return null;
  const sx = (u - x) / dist,
    sz = (b - z) / dist,
    step = Math.min(dist, Math.max(6, Math.min(15, f.depth)));
  const width = Math.max(4, Math.min(18, f.width * 0.48));
  const goal = s.score.zones[g.post];
  const margin = Math.max(12, Math.min(28, f.width * 0.56));
  let pick: null | { x: number; z: number; until: number } = null,
    best = -Infinity;
  for (const scale of [0, 0.62, -0.62, 1.25, -1.25]) {
    const a = x + sx * step + sz * scale * width,
      c = z + sz * step - sx * scale * width;
    if (
      Math.abs(a) > t.halfW - margin ||
      Math.abs(c) > t.halfD - margin ||
      t.barrierTime(x, z, a, c, Math.min(3, width / 3)) !== Infinity
    )
      continue;
    let cost = 0;
    for (const ally of w.formations) {
      if (ally.armyId !== f.armyId || ally === f || !ally.aliveCount) continue;
      const room = distance2(a - ally.centroidX, c - ally.centroidZ);
      const need = Math.max(5, (ally.width + f.width) * 0.38);
      cost += Math.max(0, 1 - room / need) * 8;
    }
    const path = distance2(u - a, b - c);
    const beyond = goal ? Math.max(0, distance2(a - goal.x, c - goal.z) - goal.radius) : 0;
    const cover = t.getForestCover(a, c);
    const score =
      -cost -
      path * 0.47 -
      beyond * (v.urgent ? 1 : 0.18) +
      cover * (mode === 'cover' ? 11 : 1) -
      Math.abs(scale) * (mode === 'edge' ? 0.3 : 1.1) +
      (scale === 0 ? 0.66 : 0);
    if (score > best) {
      best = score;
      pick = scale === 0 ? null : { x: a, z: c, until: w.tick + 46 };
    }
  }
  v.clearLeg = pick;
  return pick;
}
