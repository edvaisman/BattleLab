import {
  generalLabels,
  isProfile,
  PROFILE_MODES,
  PROFILE_RULES,
  type GeneralMode,
  type Mission,
} from '@battlelab/scenario-schema';

export function addProfiles(select: HTMLSelectElement, compact = false) {
  const group = document.createElement('optgroup');
  group.label = 'General profiles · reports only';
  for (const id of PROFILE_MODES) {
    const { name, alias, summary } = generalLabels[id];
    const option = new Option(compact ? name : name + ' · ' + alias, id);
    option.title = alias + ' · ' + summary;
    group.append(option);
  }
  select.append(group);
}

export function setGenerals(m: Mission, a: GeneralMode, b: GeneralMode) {
  if (m.engine !== 'command-v1') {
    delete m.generals;
    delete m.commandRules;
    return;
  }
  if (a === 'legacy' && b === 'legacy') delete m.generals;
  else m.generals = [a, b];
  if (isProfile(a) || isProfile(b)) m.commandRules ??= PROFILE_RULES;
}

export function aliasLabel(mode: string) {
  return isProfile(mode) ? generalLabels[mode].alias : undefined;
}

export function preferenceHint(mode: string) {
  if (!isProfile(mode)) return '';
  return generalLabels[mode].summary;
}
