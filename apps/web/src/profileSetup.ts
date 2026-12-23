import {
  generalLabels,
  isProfile,
  isNeonTeam,
  neonTeamLabels,
  NEON_MODES,
  SELF_PLAY,
  MIXED_MODES,
  isMixed,
  PROFILE_MODES,
  FIELD_RULES,
  PROFILE_RULES,
  type GeneralMode,
  type Mission,
} from '@battlelab/scenario-schema';
import { fieldRelease } from './storageKey.js';

export function addProfiles(select: HTMLSelectElement, compact = false) {
  const group = document.createElement('optgroup');
  group.label = 'General profiles · reports only';
  for (const id of PROFILE_MODES) {
    const { name, alias, summary } = generalLabels[id];
    const option = new Option(compact ? name : name + ' · ' + alias, id);
    option.title = alias + ' · ' + summary;
    group.append(option);
  }
  const trial = document.createElement('optgroup');
  trial.label = 'Trained team · reports only';
  const trained = new Option(compact ? 'Trained pair' : 'Trained General and commanders', 'neural-v2');
  trained.title = preferenceHint(trained.value);
  trial.append(trained);
  const neon = document.createElement('optgroup');
  neon.label = 'Neon experiments · reports only';
  for (const mode of [...NEON_MODES, SELF_PLAY] as const) {
    const option = new Option(neonTeamLabels[mode], mode);
    option.title = preferenceHint(mode);
    neon.append(option);
  }
  const mixed = document.createElement('optgroup');
  mixed.label = 'Mixed teams · reports only';
  for (const mode of MIXED_MODES) {
    const option = new Option(neonTeamLabels[mode], mode);
    option.title = preferenceHint(mode);
    mixed.append(option);
  }
  select.append(group, trial, neon, mixed);
}

export function setGenerals(m: Mission, a: GeneralMode, b: GeneralMode) {
  if (m.engine !== 'command-v1') {
    delete m.generals;
    delete m.commandRules;
    return;
  }
  if (a === 'legacy' && b === 'legacy') delete m.generals;
  else m.generals = [a, b];
  if (isNeonTeam(a) || isNeonTeam(b)) m.commandRules = FIELD_RULES;
  else if (isProfile(a) || isProfile(b)) m.commandRules ??= fieldRelease ? FIELD_RULES : PROFILE_RULES;
}

export function aliasLabel(mode: string) {
  return isProfile(mode) ? generalLabels[mode].alias : undefined;
}

export function preferenceHint(mode: string) {
  if (mode === SELF_PLAY)
    return 'Experimental General and field commanders. Trained in live battles against themselves and other teams. 45,830 parameters, with a separate memory for each officer. Uses field rules v8.';
  if (isMixed(mode)) {
    const general = mode === 'mix-pair-113-v1' ? 'The original trained General' : 'The Neon 113K General';
    const field = mode === 'mix-pair-113-v1' ? 'Neon 113K commanders' : 'the original trained commanders';
    return general + ' sets the plan. ' + (field[0].toUpperCase() + field.slice(1)) +
      ' carry it out. Each commander has a separate memory. Uses field rules v8.';
  }
  if (isNeonTeam(mode)) {
    const size = mode === 'neon-113-v2' ? '112,723' : '44,595';
    const training = mode === 'neon-45-v1' ? 'first training set' : 'expanded training set';
    return (
      'Experimental team with ' +
      size +
      ' parameters, trained by imitation on the ' +
      training +
      '. The General and each commander keep separate memories. Uses field rules v8.'
    );
  }
  if (mode === 'neural-v2')
    return 'Two trained networks choose orders locally. Each commander remembers its own sector. This team is experimental.';
  if (!isProfile(mode)) return '';
  return generalLabels[mode].summary;
}
