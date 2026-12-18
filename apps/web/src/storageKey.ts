/** Save namespaces are fixed by the build, never by a link or an imported
 * scenario. Leave the main playtest and the earlier command trial intact. */
type Archive = 'command' | 'matchups' | 'archers' | 'field' | undefined;
const trial = import.meta.env?.VITE_BATTLELAB_TRIAL;
const current: Archive =
  trial === 'command' || trial === 'matchups' || trial === 'archers'
    ? trial
    : trial === 'field' || import.meta.env?.MODE === 'candidate'
      ? 'field'
      : undefined;

export const archerTrial = current === 'archers';
export const fieldRelease = current === 'field' || archerTrial;
export const matchupTrial = current === 'matchups';

export function storageKey(key: string, archive: Archive = current) {
  if (archive === 'archers') return 'archer-trial/' + key;
  if (archive === 'field') return 'field/' + key;
  if (archive === 'command') return 'command-trial/' + key;
  if (archive === 'matchups') return 'matchups/' + key;
  return key;
}

export function recoverySlot(version: number, archive: Archive = current) {
  const key = version === 4 ? 'latest' : version === 5 ? 'current-v3' : 'current-v3-r' + version;
  return storageKey(key, archive);
}
