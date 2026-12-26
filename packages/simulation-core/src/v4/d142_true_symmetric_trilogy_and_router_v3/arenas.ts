import { supplyLines, type ScenarioV1 } from '@battlelab/scenario-schema';
import type { D97TheaterId } from '../d113_attention_memory_v3/index.js';
import { symmetricCrossing } from '../d135_seat_bias_audit/arenas.js';
import { trueSymmetricRidge } from '../d138_ridge_symmetry_fix/arenas.js';
import type { D142TrueSymmetricArenaId } from './types.js';

export { trueSymmetricRidge };

/**
 * Opt-in V4 truly symmetric crossing scenario (`v4_true_symmetric_crossing`).
 * Builds on D135's `symmetricCrossing` (`terrain.layout = 'rotation-v1'`,
 * `mission.generals = ['disciplined-v1', 'disciplined-v1']`) and additionally
 * converts army 1's Z-reflected roster (`x, -z`) into exact 180-degree
 * point-symmetry around `(0, 0)` (`-x, -z`).
 *
 * Does NOT modify V2/V3 default scenarios.
 */
export function trueSymmetricCrossing(seed: number): ScenarioV1 {
  const base = symmetricCrossing(seed);
  return {
    ...base,
    id: 'v4_true_symmetric_crossing',
    name: 'The True Symmetric Crossing (V4-D142)',
    description:
      'Point-symmetric V4 evaluation variant of v3_mixed_crossing using layout=rotation-v1, symmetric built-in generals [disciplined-v1, disciplined-v1], and 180-degree rotated army-1 roster.',
    formations: base.formations.map((f) =>
      f.armyId === 1
        ? {
            ...f,
            x: -f.x,
          }
        : { ...f },
    ),
  };
}

/**
 * Opt-in V4 truly symmetric supply scenario (`v4_true_symmetric_supply`).
 * Builds on `supplyLines(seed)` (which already uses `rotateStart` ->
 * `layout = 'rotation-v1'` and 180-degree rotated army-1 formations) and
 * overrides `mission.generals` to symmetric `['disciplined-v1', 'disciplined-v1']`.
 *
 * Does NOT modify V2/V3 default scenarios.
 */
export function trueSymmetricSupply(seed: number): ScenarioV1 {
  const base = supplyLines(seed);
  return {
    ...base,
    id: 'v4_true_symmetric_supply',
    name: 'Supply Lines True Symmetric (V4-D142)',
    description:
      'Point-symmetric V4 evaluation variant of v4_supply_lines using layout=rotation-v1, 180-degree rotated army-1 roster, and symmetric built-in generals [disciplined-v1, disciplined-v1].',
    mission: base.mission
      ? {
          ...base.mission,
          generals: ['disciplined-v1', 'disciplined-v1'],
        }
      : undefined,
  };
}

export function buildD142ArenaScenario(
  arena: D142TrueSymmetricArenaId,
  seed: number,
): ScenarioV1 {
  switch (arena) {
    case 'v4_true_symmetric_crossing':
      return trueSymmetricCrossing(seed);
    case 'v4_true_symmetric_ridge':
      return trueSymmetricRidge(seed);
    case 'v4_true_symmetric_supply':
      return trueSymmetricSupply(seed);
  }
}

export function resolveD142LogicalTheater(arena: D142TrueSymmetricArenaId): D97TheaterId {
  switch (arena) {
    case 'v4_true_symmetric_crossing':
      return 'v3_mixed_crossing';
    case 'v4_true_symmetric_ridge':
      return 'v3_contested_ridge';
    case 'v4_true_symmetric_supply':
      return 'v4_supply_lines';
  }
}

export const D142_TRUE_SYMMETRIC_ARENAS: readonly D142TrueSymmetricArenaId[] = [
  'v4_true_symmetric_crossing',
  'v4_true_symmetric_ridge',
  'v4_true_symmetric_supply',
] as const;
