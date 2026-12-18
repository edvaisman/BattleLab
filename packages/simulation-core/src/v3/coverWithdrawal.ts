import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { cosine, distance2, sine } from './numeric.js';

const enabledWorlds = new WeakSet<BattleSimulation>();

/** Opt a single BattleSimulation instance into the moving-cover withdrawal
 * candidate without modifying any public commandRules ID or other instances. */
export function enableCoverWithdrawal(w: BattleSimulation): void {
  enabledWorlds.add(w);
}

export function isCoverWithdrawalEnabled(w: BattleSimulation): boolean {
  return enabledWorlds.has(w);
}

/** Pick a feasible retreat step away from the observed contact normal,
 * preferring nearby public forest cover and avoiding barriers and friendly
 * crowding. Uses only own geometry, public terrain, and friendly footprints. */
export function retreatCoverTarget(
  w: BattleSimulation,
  f: Group,
  normal: number,
): { x: number; z: number; covered: boolean } | null {
  const x = f.centroidX,
    z = f.centroidZ,
    t = w.terrain;
  const ax = -sine(normal),
    az = -cosine(normal);
  const step = Math.max(8, Math.min(14, f.depth * 0.9));
  const width = Math.max(4, Math.min(14, f.width * 0.35));
  const margin = Math.max(12, Math.min(28, f.width * 0.56));
  const clearRadius = Math.min(3, width / 3);
  const hereCover = t.getForestCover(x, z);

  let bestScore = -Infinity;
  let pick: { x: number; z: number; covered: boolean } | null = null;

  for (const scale of [0, 0.55, -0.55, 1.1, -1.1]) {
    const cx = x + ax * step + az * scale * width;
    const cz = z + az * step - ax * scale * width;
    if (
      Math.abs(cx) > t.halfW - margin ||
      Math.abs(cz) > t.halfD - margin ||
      t.barrierTime(x, z, cx, cz, clearRadius) !== Infinity
    )
      continue;

    let crowd = 0;
    for (const ally of w.formations) {
      if (ally.armyId !== f.armyId || ally === f || !ally.aliveCount) continue;
      const room = distance2(cx - ally.centroidX, cz - ally.centroidZ);
      const need = Math.max(5, (ally.width + f.width) * 0.38);
      crowd += Math.max(0, 1 - room / need) * 6;
    }

    const cover = t.getForestCover(cx, cz);
    const score = cover * 12 - crowd - Math.abs(scale) * 0.9 + (scale === 0 ? 0.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      pick = { x: cx, z: cz, covered: cover > hereCover + 0.05 || cover >= 0.25 };
    }
  }
  return pick;
}
