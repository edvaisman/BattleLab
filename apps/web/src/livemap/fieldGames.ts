/** Authored starts and a player question. No outcomes or overriding policy. */
import { loadGame } from '../battleSetup.js';
import {
  FIELD_RULES,
  SELF_PLAY,
  profileGame,
  type GeneralMode,
  type FieldRequest,
} from '@battlelab/scenario-schema';

type FieldGame = {
  name: string;
  id: string;
  seed: number;
  teams: [GeneralMode, GeneralMode];
  group: string;
  review: number;
  question: string;
  request: FieldRequest;
  revisit?: boolean;
};

export const fieldGames = {
  orchard: {
    name: 'The Long Orchard',
    id: 'neon_long_orchard_wooded',
    seed: 102960200,
    teams: [SELF_PLAY, 'neural-v2'],
    group: 'v_3',
    review: 420,
    question: 'Should the self-play commander widen the line among the trees?',
    request: 'ask-spread',
  },
  thicket: {
    name: 'A second orchard',
    id: 'neon_long_orchard_wooded',
    seed: 68960051,
    teams: [SELF_PLAY, 'neural-v2'],
    group: 'v_3',
    review: 420,
    question: 'Same teams, a new start. Would you ask them to widen the line here?',
    request: 'ask-spread',
  },
  grove: {
    name: 'The same orchard',
    id: 'neon_long_orchard_wooded',
    seed: 102960200,
    teams: ['neural-v2', 'neural-v2'],
    group: 'v_3',
    review: 420,
    question: 'Back with the original commander. Should they hold the near edge?',
    request: 'ask-near',
  },
  edge: {
    name: 'The eastern line',
    id: 'v4_supply_lines',
    seed: 88851001,
    teams: ['neural-v2', 'disciplined-v1'],
    group: 'side0_3',
    review: 520,
    question: 'Should the spears hold the near edge of the eastern post?',
    request: 'ask-near',
  },
  link: {
    name: 'Archers at the center',
    id: 'v4_supply_lines',
    seed: 88001003,
    teams: ['balanced-v1', 'disciplined-v1'],
    group: 'side0_2',
    review: 1120,
    question: 'Should the center bring the archers in to cover the spears?',
    request: 'ask-combine',
  },
  wait: {
    name: 'A second request',
    id: 'v4_supply_lines',
    seed: 68900004,
    teams: ['balanced-v1', 'disciplined-v1'],
    group: 'side0_2',
    review: 1120,
    question: 'Ask the archers to shift their cover for the center spears?',
    request: 'ask-combine',
    revisit: true,
  },
  wing: {
    name: 'The open wing',
    id: 'v3_contested_ridge',
    seed: 88002003,
    teams: ['daring-v1', 'balanced-v1'],
    group: 'side0_3',
    review: 620,
    question: 'Should the right wing brace the spears and screen with outriders?',
    request: 'ask-combine',
  },
} as const satisfies Record<string, FieldGame>;

export type FieldGameId = keyof typeof fieldGames;
// Neon's T9 west diversion, with the cavalry and infantry orders separated.
// Each link starts a live battle. There are no preloaded orders or outcomes.
export const westGames = {
  west: {
    name: 'The western post',
    id: 'v4_supply_lines',
    seed: 101000002,
    teams: ['balanced-v1', 'daring-v1'],
    group: 'side0_8',
  },
  relief: {
    name: 'Hold the line',
    id: 'v4_supply_lines',
    seed: 101850001,
    teams: ['balanced-v1', 'daring-v1'],
    group: 'side0_8',
  },
} as const;
export type WestGameId = keyof typeof westGames;
export const timingGames = {
  reserve: {
    name: 'Cavalry in reserve',
    id: 'v4_supply_lines',
    seed: 101000003,
    teams: ['balanced-v1', 'daring-v1'],
    group: 'side0_10',
    tick: 400,
    next: 1300,
    setup: 'When should the reserve cavalry ride east?',
    now: 'Commit the cavalry?',
    later: 'Ride east now?',
    first: { order: 'hold', label: 'Hold here' },
    direct: { order: 'supply-east', label: 'Ride east' },
    continueLabel: 'Keep holding',
    unit: 'Cavalry',
    delayed: 'Delayed ride east',
  },
  depot: {
    name: 'Back to the depot',
    id: 'v4_supply_lines',
    seed: 101000001,
    teams: ['balanced-v1', 'daring-v1'],
    group: 'side0_2',
    tick: 700,
    next: 1500,
    setup: 'Should the spears give up the center to regroup?',
    now: 'Pull back the spears?',
    later: 'Return to the center?',
    first: { order: 'supply-south', label: 'South depot' },
    direct: { order: 'supply-center', label: 'Take center' },
    continueLabel: 'Stay south',
    unit: 'Spears',
    delayed: 'Regroup then return',
  },
} as const;
export type TimingId = keyof typeof timingGames;
const center = {
  id: 'v4_supply_lines',
  teams: ['balanced-v1', 'disciplined-v1'],
  group: 'side0_9',
  tick: 520,
} as const;
export const helpGames = {
  signal: { ...center, name: 'Help at the center', seed: 68940002 },
  cost: { ...center, name: 'The price of help', seed: 68940003 },
  riders: {
    ...center,
    name: 'Spears or cavalry?',
    seed: 68970001,
    teams: ['balanced-v1', 'daring-v1'],
    alternative: 'side0_10',
  },
  gallop: { ...center, name: 'The second call', seed: 68970002, alternative: 'side0_10' },
} as const;
export type HelpId = keyof typeof helpGames;
export type DirectId = WestGameId | TimingId | HelpId;
export type DecisionId = FieldGameId | DirectId;
export const isTimed = (key: DecisionId): key is TimingId => Object.hasOwn(timingGames, key);
export const isHelp = (key: DecisionId): key is HelpId => Object.hasOwn(helpGames, key);
export const isDirect = (key: DecisionId): key is DirectId => isTimed(key) || isWest(key) || isHelp(key);
export const isWest = (key: DecisionId): key is WestGameId => Object.hasOwn(westGames, key);
export function decision(key: DecisionId) {
  if (isHelp(key)) return helpGames[key];
  return isTimed(key) ? timingGames[key] : isWest(key) ? westGames[key] : fieldGames[key];
}
export function readFieldGame(value: string | null): DecisionId | undefined {
  if (value === null) return;
  if (
    !Object.hasOwn(fieldGames, value) &&
    !Object.hasOwn(westGames, value) &&
    !Object.hasOwn(helpGames, value) &&
    !Object.hasOwn(timingGames, value)
  )
    throw Error('Unknown field decision');
  return value as DecisionId;
}
export function fieldScenario(key: DecisionId) {
  const { id, seed, teams } = decision(key);
  const game = id === 'neon_long_orchard_wooded' ? loadGame(id)! : profileGame(id, seed)!;
  game.seed = seed;
  game.mission!.generals = [...teams];
  game.mission!.commandRules = FIELD_RULES;
  return game;
}
