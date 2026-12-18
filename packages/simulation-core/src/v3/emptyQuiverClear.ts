import type { BattleSimulation } from '../BattleSimulation.js';

const enabledWorlds = new WeakSet<BattleSimulation>();

/** Opt a single BattleSimulation instance into the empty-quiver clear-space
 * clamp without modifying any public commandRules ID or other instances. */
export function enableEmptyQuiverClear(w: BattleSimulation): void {
  enabledWorlds.add(w);
}

export function isEmptyQuiverClearEnabled(w: BattleSimulation): boolean {
  return enabledWorlds.has(w);
}

/** Keep "Stock exhausted · clear space for the active group" from marching
 * empty-quiver foot archers forward past their current line toward the enemy
 * when their active support order anchor lies ahead of them. */
export function emptyQuiverClearZ(
  w: BattleSimulation,
  z: number,
  anchorZ: number,
  home: number,
  zoneRadius: number,
): number {
  const target = anchorZ + home * Math.min(12, zoneRadius * 0.25);
  if (!isEmptyQuiverClearEnabled(w)) return target;
  return home > 0 ? Math.max(z, target) : Math.min(z, target);
}
