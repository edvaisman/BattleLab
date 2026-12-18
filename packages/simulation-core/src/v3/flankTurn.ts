import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { enableForStudy, fieldEnabled } from './fieldSuite.js';

export function enableFlankTurn(w: BattleSimulation): void {
  enableForStudy(w, 'flankTurn');
}

export function isFlankTurnEnabled(w: BattleSimulation): boolean {
  return fieldEnabled(w, 'flankTurn');
}

/** Footprint-aware arrival radius at the flanking approach point so wide
 * formations transition to turn-in cleanly instead of aborting on contact. */
export function flankApproachRadius(w: BattleSimulation, f: Group): number {
  if (!isFlankTurnEnabled(w)) return Math.max(3, Math.min(9, f.depth * 0.36));
  return Math.max(6, Math.min(13, f.width * 0.32));
}

/** Once a flanker reaches the side, guarantee a bounded 12s (240-tick) window
 * to execute the inward turn-in strike instead of expiring mid-turn. */
export function flankTurnExpiry(w: BattleSimulation, currentExpires: number): number {
  if (!isFlankTurnEnabled(w)) return currentExpires;
  return Math.max(currentExpires, w.tick + 240);
}
