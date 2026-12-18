import type { BattleSimulation } from '../BattleSimulation.js';
import { enableForStudy, fieldEnabled } from './fieldSuite.js';

export function enableCavalryCycle(w: BattleSimulation): void {
  enableForStudy(w, 'cavalryCycle');
}

export function isCavalryCycleEnabled(w: BattleSimulation): boolean {
  return fieldEnabled(w, 'cavalryCycle');
}

/** True on open ground when opted in; preserves legacy recovery on river/enclosure
 * bottlenecks so heavy cavalry does not retreat out of bridge fights. */
export function isCavalryCanterAllowed(w: BattleSimulation): boolean {
  return isCavalryCycleEnabled(w) && !w.terrain.hasRiver && !w.terrain.enclosure;
}

/** Deeper post-charge break-clear distance (30m vs 19m) on open ground. */
export function cavalryBreakClearDistance(w: BattleSimulation): number {
  return isCavalryCanterAllowed(w) ? 30 : 19;
}
