import { SeededRng } from '@battlelab/simulation-core';
import type { Match, Wall, Group, Actor, Mode } from './policy.js';

export const modes: Mode[] = ['intact', 'gate', 'open', 'sealed'];
export const names = ['West guard', 'East guard', 'Lantern riders', 'Relay riders'];
export const matchVersion = 1;

export interface Recipe {
  version: number;
  seed: number;
  mode: Mode;
  mirror: boolean;
  protection: boolean;
  interrupt: boolean;
}

// Only this small, data-only input can cross the JSON → game boundary.
// Rebuild the arrays from the recipe and reject scripts, extra keys or overrides.
export function readRecipe(value: unknown): Recipe {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected an arena recipe');
  const v = value as Recipe;
  if (
    Object.keys(v).sort().join(',') !== 'interrupt,mirror,mode,protection,seed,version' ||
    v.version !== matchVersion ||
    !Number.isInteger(v.seed) ||
    v.seed < 1 ||
    v.seed > 2147483647 ||
    !modes.includes(v.mode) ||
    typeof v.mirror !== 'boolean' ||
    typeof v.protection !== 'boolean' ||
    typeof v.interrupt !== 'boolean'
  )
    throw Error('Invalid arena recipe');
  return v;
}

export function recipe(seed = 207, mode: Mode = 'intact', overrides: Partial<Recipe> = {}): Recipe {
  return readRecipe({
    version: matchVersion,
    seed,
    mode,
    mirror: false,
    protection: true,
    interrupt: true,
    ...overrides,
  });
}

// All distances passed to the shared rules are integer tenths of a game unit.
// Native buildings use integer footprints. All fronts use the same 30 cells.
export function perimeter(): Wall[] {
  const walls: Wall[] = [];
  const cut = [-102, -80, -58, -36, -12, 12, 36, 58, 80, 102];
  for (const z of [-18, -118])
    for (let j = 0; j < 9; j++)
      walls.push({ x: (cut[j] + cut[j + 1]) * 5, z: z * 10, w: (cut[j + 1] - cut[j]) * 10, d: 40 });
  for (const x of [-102, 102])
    for (let i = 0; i < 6; i++) walls.push({ x: x * 10, z: -280 - i * 160, w: 40, d: 160 });
  return walls;
}

export function arena(source: Recipe): Match {
  const config = readRecipe(source);
  const rng = new SeededRng(config.seed);
  const groups: Group[] = [],
    actors: Actor[] = [];
  // The two teams have the same roles, distances and speeds. Each starts
  // 56 units from the flag, with independent small lateral lane offsets.
  for (const side of [0, 1]) {
    const sign = side === 0 ? 1 : -1;
    const flip = config.mirror ? -1 : 1;
    const horses = rng.next() < 0.5 ? 1 : -1;
    for (let j = 0; j < 4; j++) {
      const role = j < 2 ? 'guard' : j === 2 ? 'light' : 'relay';
      const lane = flip * ([-85, 85, 270 * horses, -270 * horses][j] + rng.int(-20, 21));
      const x = role === 'guard' ? Math.sign(lane) * 58 : Math.sign(lane) * 95;
      const z = -540 + sign * (role === 'guard' ? 14 : role === 'relay' ? -22 : 70);
      const homeZ = -540 + sign * 552;
      groups.push({
        side,
        role,
        start: actors.length,
        size: 6,
        homeX: lane,
        homeZ,
        goalX: x,
        goalZ: z,
        interrupted: j === 0 && config.interrupt,
      });
      for (let i = 0; i < 6; i++) {
        const dx = ((i % 3) - 1) * 33 * flip,
          dz = (i < 3 ? -18 : 18) * sign;
        actors.push({ group: groups.length - 1, side, x: lane + dx, z: homeZ + dz, dx, dz });
      }
    }
  }
  return {
    ...config,
    groups,
    actors,
    walls: perimeter(),
    duration: 400,
    unlock: config.mode === 'intact' ? 60 : config.mode === 'sealed' ? 401 : 0,
  };
}
