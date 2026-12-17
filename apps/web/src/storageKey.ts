/** The command trial and main playtest can share an origin and the same
 * simulation revision without sharing a compatible save format. The
 * archive flag is set at build time. Links cannot select another slot. */
export const commandTrial = import.meta.env?.VITE_BATTLELAB_TRIAL === 'command';

export function storageKey(key: string, trial = commandTrial) {
  return trial ? 'command-trial/' + key : key;
}

export function recoverySlot(version: number, trial = commandTrial) {
  const key = version === 4 ? 'latest' : version === 5 ? 'current-v3' : 'current-v3-r' + version;
  return storageKey(key, trial);
}
