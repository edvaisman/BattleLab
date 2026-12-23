import { convoyLive150, convoyLive1500 } from './v4/convoyLive.js';
import { theaters } from './v4/theaters.js';
import { supplyLines } from './supplyLines.js';
import { pairedField, pairedFields } from './pairedFields.js';
import { PROFILE_RULES } from './types.js';
import { validateScenario } from './validation.js';
import { createMission } from './missions.js';
import { openSteppe, woodedValley } from './v4Scenarios.js';
import { contestedRidge, mixedCrossing } from './contested.js';
import type { ScenarioV1 } from './types.js';

/** Enlarge only the mounted team. The same four defending teams, their
 * stock, equipment, support, time limit and banner all come from Relay. */
export function atTheBanner(n: 250 | 1000, seed = n === 250 ? 18120000 : 18130000): ScenarioV1 {
  const game = createMission('relay', { opponent: 'mounted', opponents: n });
  game.id = 'v3_banner_' + n;
  game.seed = seed;
  game.mission!.engine = 'command-v1';
  game.mission!.commandRules = PROFILE_RULES;
  game.mission!.generals = ['maneuvering-v1', 'disciplined-v1'];
  return game;
}

export const profileBoards = [
  {
    id: 'v3_contested_ridge',
    name: 'The Contested Ridge',
    detail: 'Mixed forces · 3,000',
    scenario: 'Ridge control',
  },
  {
    id: 'v3_mixed_crossing',
    name: 'Mixed Crossing',
    detail: 'River approaches · 3,000',
    scenario: 'Crossing control',
  },
  {
    id: 'v3_banner_250',
    name: 'Forty at the banner · 250',
    detail: 'Open field · 290',
    scenario: 'Forty against 250',
  },
  {
    id: 'v3_banner_1000',
    name: 'Forty at the banner · 1,000',
    detail: 'Open field · 1,040',
    scenario: 'Forty against 1,000',
  },
  {
    id: 'v4_wooded_valley',
    name: 'The Wooded Valley',
    detail: 'Wooded ridges · 3,000',
    scenario: 'Valley control',
  },
  {
    id: 'v4_open_steppe',
    name: 'The Open Steppe',
    detail: 'Open plains · 3,000',
    scenario: 'Steppe control',
  },
  {
    id: 'v4_supply_lines',
    name: 'Supply Lines',
    detail: 'Two depots and three fronts · 3,000',
    scenario: 'Supply Lines',
  },
  { id: 'v4_convoy_live_150', name: 'The Last Crossing', detail: 'River convoy · 300', scenario: 'Escort the convoy' },
  { id: 'v4_convoy_live_1500', name: 'The Last Crossing · Grand', detail: 'River convoy · 3,000', scenario: 'Escort the convoy' },
  ...theaters.map(({ id, name, detail, scenario }) => ({ id, name, detail, scenario })),
  ...Object.entries(pairedFields).map(([id, name]) => ({
    id,
    name,
    detail: 'Rotated terrain and armies · 3,000',
    scenario: 'Matched field',
  })),
] as const;
function authored(id: string, seed?: number) {
  switch (id) {
    case 'v4_convoy_live_150':
      return convoyLive150(seed);
    case 'v4_convoy_live_1500':
      return convoyLive1500(seed);
    case 'v4_supply_lines':
      return supplyLines(seed);
    case 'v4_wooded_valley':
      return woodedValley(seed);
    case 'v4_open_steppe':
      return openSteppe(seed);
    case 'v3_contested_ridge':
      return contestedRidge(seed ?? 18100000);
    case 'v3_mixed_crossing':
      return mixedCrossing(seed ?? 18110000);
    case 'v3_banner_250':
      return atTheBanner(250, seed);
    case 'v3_banner_1000':
      return atTheBanner(1000, seed);
  }
  return theaters.find((t) => t.id === id)?.author(seed) ?? pairedField(id, seed);
}

/** Keep the launcher, headless fixtures and direct links on one portable representation. */
export function profileGame(id: string, seed?: number) {
  const raw = authored(id, seed);
  if (!raw) return undefined;
  const checked = validateScenario(raw);
  if (!checked.ok || !checked.value) throw Error(checked.errors.join(' '));
  return checked.value;
}
