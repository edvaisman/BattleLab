import type { BattleSimulation } from '../BattleSimulation.js';
import { enableForStudy, fieldEnabled } from './fieldSuite.js';

export function enableGuardDiscipline(w: BattleSimulation): void {
  enableForStudy(w, 'guardDiscipline');
}

export function isGuardDisciplineEnabled(w: BattleSimulation): boolean {
  return fieldEnabled(w, 'guardDiscipline');
}
