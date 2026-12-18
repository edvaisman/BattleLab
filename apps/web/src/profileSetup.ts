import {
  generalLabels,
  isProfile,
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
  select.append(group, trial);
}

export function setGenerals(m: Mission, a: GeneralMode, b: GeneralMode) {
  if (m.engine !== 'command-v1') {
    delete m.generals;
    delete m.commandRules;
    return;
  }
  if (a === 'legacy' && b === 'legacy') delete m.generals;
  else m.generals = [a, b];
  if (isProfile(a) || isProfile(b)) m.commandRules ??= fieldRelease ? FIELD_RULES : PROFILE_RULES;
}

export function aliasLabel(mode: string) {
  return isProfile(mode) ? generalLabels[mode].alias : undefined;
}

export function preferenceHint(mode: string) {
  if (mode === 'neural-v2')
    return 'Two trained networks choose orders locally. Each commander remembers its own sector. This team is experimental.';
  if (!isProfile(mode)) return '';
  return generalLabels[mode].summary;
}
