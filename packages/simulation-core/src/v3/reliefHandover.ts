import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { enableForStudy, fieldEnabled } from './fieldSuite.js';

export function enableReliefHandover(w: BattleSimulation): void {
  enableForStudy(w, 'reliefHandover');
}

export function isReliefHandoverEnabled(w: BattleSimulation): boolean {
  return fieldEnabled(w, 'reliefHandover');
}

/** Natural back-to-front spacing for two formations completing a relief
 * handover on the same objective without forcing centroid overlap. */
export function reliefArrivalSpan(incumbent: Group, replacement: Group): number {
  return Math.max(12, Math.min(22, (incumbent.depth + replacement.depth) * 0.65 + 4));
}
