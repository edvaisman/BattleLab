/** Owner playtest. Only the local worker instantiates the battle. */
import {
  isNeonTeam,
  neonTeamLabels,
  pairedFields,
  type ArmyId,
  type ProfileMode,
  type NeonTeam,
} from '@battlelab/scenario-schema';
export const fields = {
  v3_contested_ridge: 'Contested Ridge',
  v4_wooded_valley: 'Wooded Valley',
  v4_open_steppe: 'Open Steppe',
  v3_mixed_crossing: 'Mixed Crossing',
  ...pairedFields,
} as const;
export type Coach = 'neural-v2' | NeonTeam;
export const teams = { 'neural-v2': 'Trained pair', ...neonTeamLabels } as const;
export function learned(mode: string): mode is Coach {
  return mode === 'neural-v2' || isNeonTeam(mode);
}
export const rivals = {
  'daring-v1': 'Daring',
  'balanced-v1': 'Balanced',
  'disciplined-v1': 'Disciplined',
  'maneuvering-v1': 'Maneuvering',
  'economical-v1': 'Economical',
  ...teams,
} as const satisfies Record<ProfileMode | Coach, string>;
export type Setup = {
  field: keyof typeof fields;
  seed: number;
  side: ArmyId;
  rival: keyof typeof rivals;
  // Omitted on every link made before the first Neon trial.
  team?: Coach;
  start: 20 | 420 | 720 | 920 | 1520;
};
export const first: Setup = {
  field: 'v3_contested_ridge',
  seed: 19000000,
  side: 0,
  rival: 'daring-v1',
  start: 920,
};
export const pauses = [20, 420, 720, 920, 1520];
export const sides = ['Vermilion', 'Indigo'] as const;
export const front = ['Left', 'Center', 'Right'] as const;
export type Duration = 100 | 300 | 600 | 'end';
export const time = (t: number) =>
  Math.floor(t / 1200) + ':' + String(Math.floor(t / 20) % 60).padStart(2, '0');
export const exact = (t: number) => time(t) + (t % 20 ? ((t % 20) / 20).toFixed(2).slice(1) : '');
export function check(value: unknown, message = 'This order cannot be used in this review.'): asserts value {
  if (!value) throw new Error(message);
}
export function valid(s: Setup) {
  check(
    s &&
      Object.hasOwn(fields, s.field) &&
      Object.hasOwn(rivals, s.rival) &&
      (s.team === undefined || learned(s.team)) &&
      (s.side === 0 || s.side === 1) &&
      Number.isSafeInteger(s.seed) &&
      s.seed >= 1 &&
      s.seed <= 2147483647 &&
      pauses.includes(s.start),
    'Choose a listed battle and a whole seed from 1 to 2,147,483,647.',
  );
  return {
    field: s.field,
    seed: s.seed,
    side: s.side,
    rival: s.rival,
    start: s.start,
    ...(s.team && s.team !== 'neural-v2' && { team: s.team }),
  };
}
export function fromLink(search: string): Setup {
  const q = new URLSearchParams(search);
  if (!q.size) return { ...first };
  check(
    q.getAll('team').length <= 1 &&
      Object.keys(first).every((k) => q.getAll(k).length === 1) &&
      /^[01]$/.test(q.get('side') ?? '') &&
      /^\d+$/.test(q.get('seed') ?? '') &&
      /^\d+$/.test(q.get('start') ?? ''),
    'The link is incomplete. Choose a new battle.',
  );
  return valid({
    field: q.get('field') as Setup['field'],
    side: Number(q.get('side')) as ArmyId,
    start: Number(q.get('start')) as Setup['start'],
    seed: Number(q.get('seed')),
    rival: q.get('rival') as Setup['rival'],
    ...(q.has('team') && { team: q.get('team') as Coach }),
  });
}
export function url(s: Setup) {
  return (
    './desk.html?' + new URLSearchParams(Object.entries(valid(s)).map(([k, v]) => [k, String(v)])).toString()
  );
}
