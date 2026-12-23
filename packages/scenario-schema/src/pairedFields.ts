/** Explicit opt-in variants of the original four fields. Rotate the authored
 * deployment once, then serialize positions. Never transform loaded games. */
import { FIELD_RULES, type ScenarioV1 } from './types.js';
import { contestedRidge, mixedCrossing } from './contested.js';
import { openSteppe, woodedValley } from './v4Scenarios.js';

export const pairedFields = {
  v4_paired_ridge: 'Matched Ridge',
  v4_paired_crossing: 'Matched Crossing',
  v4_paired_valley: 'Matched Valley',
  v4_paired_steppe: 'Matched Steppe',
} as const;

export function rotateStart(game: ScenarioV1, id: string, name: string): ScenarioV1 {
  game.id = id;
  game.name = name;
  game.terrain.layout = 'rotation-v1';
  game.mission!.commandRules = FIELD_RULES;
  for (const f of game.formations) {
    if (f.armyId !== 1 || f.x === 0) continue;
    f.x = -f.x;
    // The map and command trace label lanes from west to east on both sides.
    f.name = f.name.replace(/\b(Left|Right)\b/, (s) => (s === 'Left' ? 'Right' : 'Left'));
  }
  return game;
}

export function pairedField(id: string, seed?: number) {
  if (!Object.hasOwn(pairedFields, id)) return undefined;
  const key = id as keyof typeof pairedFields;
  const factory = {
    v4_paired_ridge: contestedRidge,
    v4_paired_crossing: mixedCrossing,
    v4_paired_valley: woodedValley,
    v4_paired_steppe: openSteppe,
  }[key];
  const game = rotateStart(factory(seed), id, pairedFields[key]);
  game.description =
    'Two armies of 1,500 contest one objective. The opposing army, heights and cover are rotated by half a turn. Swap Generals to test the other side.';
  return game;
}
