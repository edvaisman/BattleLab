import { contestedRidge } from './contested.js';
import { rotateStart } from './pairedFields.js';
import type { ScenarioV1 } from './types.js';

/** R3-T2 on a 760m field, in the same order as SUPPLY_ORDERS. The
 * three forward posts are shared. Side 0 starts south and side 1 north. */
export const SUPPLY_POSTS = [
  { name: 'West', x: -106, z: 0, radius: 36 },
  { name: 'Center', x: 0, z: 0, radius: 42 },
  { name: 'East', x: 106, z: 0, radius: 36 },
  { name: 'South depot', x: 0, z: 129, radius: 34 },
  { name: 'North depot', x: 0, z: -129, radius: 34 },
] as const;

/** Tenths of a point per second before the supply bonus. */
export const SUPPLY_PHASES = [
  { from: 0, name: 'Opening', weights: [8, 12, 8, 8, 8] },
  { from: 1200, name: 'Flanks', weights: [16, 9, 16, 6, 6] },
  { from: 2400, name: 'Breakthrough', weights: [11, 16, 11, 6, 6] },
] as const;
export function supplyPhase(tick: number) {
  return tick < SUPPLY_PHASES[1].from ? 0 : tick < SUPPLY_PHASES[2].from ? 1 : 2;
}
export function supplyLines(seed = 67110000): ScenarioV1 {
  const game = rotateStart(contestedRidge(seed), 'v4_supply_lines', 'Supply Lines');
  game.description =
    'Keep your depot and one forward post for 50% more points. The center pays most at first. The flanks surge at 60 seconds and the center takes priority again at 120.';
  game.terrain.preset = 'open_plains';
  game.terrain.hillHeight = 0;
  const m = game.mission!;
  m.supply = 'lines-v1';
  m.radius = 42;
  m.seconds = 180;
  m.sustain = 460;
  return game;
}
