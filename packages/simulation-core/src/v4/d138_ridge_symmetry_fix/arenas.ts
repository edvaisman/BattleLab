import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { symmetricRidge } from '../d135_seat_bias_audit/arenas.js';

/**
 * Opt-in V4 truly symmetric ridge scenario (`v4_true_symmetric_ridge`).
 * Builds on D135's `symmetricRidge` (`terrain.layout = 'rotation-v1'`,
 * `mission.generals = ['disciplined-v1', 'disciplined-v1']`) and additionally
 * converts army 1's Z-reflected roster (`x, -z`) into exact 180-degree
 * point-symmetry around the central objective `(0, 0)` (`-x, -z`).
 *
 * Does NOT modify V2/V3 default scenarios.
 */
export function trueSymmetricRidge(seed: number): ScenarioV1 {
  const base = symmetricRidge(seed);
  return {
    ...base,
    id: 'v4_true_symmetric_ridge',
    name: 'The True Symmetric Ridge (V4-D138)',
    description:
      'Point-symmetric V4 evaluation variant of v3_contested_ridge using layout=rotation-v1, symmetric built-in generals [disciplined-v1, disciplined-v1], and 180-degree rotated army-1 roster.',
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
