import { ARCHER_HOLD_RULES, FIELD_RULES, usesFieldTactics } from '@battlelab/scenario-schema';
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
type StudyWorld = BattleSimulation & {
  [study]?: Readonly<FieldSuiteOptions & { protectCrossings?: boolean }>;
};

export function fieldEnabled(w: StudyWorld, feature: Feature): boolean {
  return usesFieldTactics(w.scenario.mission?.commandRules) || w[study]?.[feature] === true;
}

// Keep both the first field release and the isolated #140 test reproducible.
// The combined offline suite follows the updated c85244d experiment.
export function protectCrossings(w: StudyWorld) {
  const rules = w.scenario.mission?.commandRules;
  return rules === FIELD_RULES || rules === ARCHER_HOLD_RULES || w[study]?.protectCrossings === true;
}

export function enableForStudy(w: StudyWorld, feature: Feature | 'protectCrossings') {
  if (usesFieldTactics(w.scenario.mission?.commandRules)) return;
  if (w.tick !== 0) throw Error('Choose study options before starting the simulation');
  w[study] = Object.freeze({ ...w[study], [feature]: true });
}

/** Offline reproduction of the individual and combined historical experiments. */
export function enableFieldSuite(w: BattleSimulation, options: FieldSuiteOptions = {}) {
  if (options.coverWithdrawal !== false) enableForStudy(w, 'protectCrossings');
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
