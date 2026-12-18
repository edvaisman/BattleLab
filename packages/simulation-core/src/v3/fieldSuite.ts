import { FIELD_RULES } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';

const features = [
  'coverWithdrawal',
  'guardDiscipline',
  'reliefHandover',
  'cavalryCycle',
  'flankTurn',
] as const;
type Feature = (typeof features)[number];
export type FieldSuiteOptions = Partial<Record<Feature, boolean>>;

// The serialized field revision alone selects the rules for a game, including
// in a Worker, a replay or a newly constructed world resuming a checkpoint.
// The symbol is only used by the offline studies on their historical fixtures.
// No scenario, save file or link can supply a symbol or toggle individual rules.
const study = Symbol('field study');
type StudyWorld = BattleSimulation & { [study]?: Readonly<FieldSuiteOptions> };

export function fieldEnabled(w: StudyWorld, feature: Feature): boolean {
  return w.scenario.mission?.commandRules === FIELD_RULES || w[study]?.[feature] === true;
}

export function enableForStudy(w: StudyWorld, feature: Feature) {
  if (w.tick !== 0) throw Error('Choose study options before starting the simulation');
  w[study] = Object.freeze({ ...w[study], [feature]: true });
}

/** Offline reproduction of the individual and combined historical experiments. */
export function enableFieldSuite(w: BattleSimulation, options: FieldSuiteOptions = {}) {
  for (const feature of features) if (options[feature] !== false) enableForStudy(w, feature);
}

export function getFieldSuiteStatus(w: BattleSimulation): Required<FieldSuiteOptions> {
  return {
    coverWithdrawal: fieldEnabled(w, 'coverWithdrawal'),
    guardDiscipline: fieldEnabled(w, 'guardDiscipline'),
    reliefHandover: fieldEnabled(w, 'reliefHandover'),
    cavalryCycle: fieldEnabled(w, 'cavalryCycle'),
    flankTurn: fieldEnabled(w, 'flankTurn'),
  };
}
