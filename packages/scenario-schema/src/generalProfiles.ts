import type { CommanderTraits, ProfileMode } from './types.js';

/** Fixed on load. No combat parameter, enemy tag or person name is read by the policy. */
export interface Preferences extends Readonly<CommanderTraits> {
  readonly preservation: number;
  readonly commitment: number; // ordinary interval between changes, in ticks
  readonly reserveCost: number;
}

export const generalPreferences: Readonly<Record<ProfileMode, Preferences>> = {
  'balanced-v1': {
    aggression: 52,
    discipline: 62,
    creativity: 48,
    preservation: 50,
    commitment: 600,
    reserveCost: 24,
  },
  'daring-v1': {
    aggression: 88,
    discipline: 45,
    creativity: 56,
    preservation: 26,
    commitment: 500,
    reserveCost: 8,
  },
  'disciplined-v1': {
    aggression: 42,
    discipline: 91,
    creativity: 36,
    preservation: 58,
    commitment: 800,
    reserveCost: 32,
  },
  'maneuvering-v1': {
    aggression: 60,
    discipline: 53,
    creativity: 95,
    preservation: 46,
    commitment: 600,
    reserveCost: 21,
  },
  'economical-v1': {
    aggression: 32,
    discipline: 66,
    creativity: 43,
    preservation: 93,
    commitment: 900,
    reserveCost: 40,
  },
};

export const generalLabels: Record<ProfileMode, { name: string; alias: string; summary: string }> = {
  'balanced-v1': {
    name: 'Balanced',
    alias: 'Staff Officer',
    summary: 'Contest the objective with support and keep a reserve for changes.',
  },
  'daring-v1': {
    name: 'Daring',
    alias: 'Alexander',
    summary: 'Concentrate early. Break off if support falls away.',
  },
  'disciplined-v1': {
    name: 'Disciplined',
    alias: 'Wellington',
    summary: 'Hold a supported line and commit a reserve when the enemy threatens.',
  },
  'maneuvering-v1': {
    name: 'Maneuvering',
    alias: 'Hannibal',
    summary: 'Press a reachable flank while the center holds. Shorten the route under time pressure.',
  },
  'economical-v1': {
    name: 'Economical',
    alias: 'Fabius',
    summary: 'Protect tired formations and spend reserves when ground or time is at risk.',
  },
};
