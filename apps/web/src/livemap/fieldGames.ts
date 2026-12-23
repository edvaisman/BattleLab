/** Authored starts and a player question. No outcomes or overriding policy. */
import { FIELD_RULES, profileGame, type GeneralMode, type FieldRequest } from '@battlelab/scenario-schema';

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
export function readFieldGame(value: string | null): FieldGameId | undefined {
  if (value === null) return;
  if (!Object.hasOwn(fieldGames, value)) throw Error('Unknown field decision');
  return value as FieldGameId;
}
export function fieldScenario(key: FieldGameId) {
  const { id, seed, teams } = fieldGames[key];
  const game = profileGame(id, seed)!;
  game.mission!.generals = [...teams];
  game.mission!.commandRules = FIELD_RULES;
  return game;
}
