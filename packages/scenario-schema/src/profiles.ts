import { UNIT_CATALOG } from './catalog.js';
import type { Drill, FormationPlacement } from './types.js';
export function defaultDrill(f: FormationPlacement): Drill {
  if (f.drill) return f.drill;
  if (f.unitType === 'spear_phalanx' || f.shape === 'shieldwall') return 'close';
  if (f.unitType === 'modern_light_infantry' || f.unitType === 'modern_heavy_infantry') return 'pairs';
  if (f.stance === 'hold') return 'patient';
  if (f.stance === 'charge') return 'bold';
  return 'flexible';
}
export interface Profile {
  role: 'block' | 'cohort' | 'guard' | 'relay' | 'warden' | 'outrider' | 'team' | 'support';
  drill: Drill;
  panel: boolean;
  rider: boolean;
  stock: number;
  interval: number;
  reach: number;
}

export function profile(f: FormationPlacement): Profile {
  const role: Profile['role'] =
    f.unitType === 'cavalry'
      ? (f.rider ?? 'warden')
      : f.unitType === 'spear_phalanx'
        ? 'block'
        : f.unitType === 'sword_cohort'
          ? 'cohort'
          : f.unitType === 'modern_light_infantry' || f.unitType === 'modern_heavy_infantry'
            ? 'team'
            : f.platforms || f.unitType === 'siege_onager'
              ? 'support'
              : UNIT_CATALOG[f.unitType].role === 'ranged'
                ? 'relay'
                : 'guard';
  // All distances, counts and timing below refer to marker play in the game.
  const [stock, interval, reach] =
    role === 'outrider'
      ? [12, 58, 32]
      : role === 'relay'
        ? [14, 64, 38]
        : role === 'support'
          ? [10, 92, 48]
          : role === 'team'
            ? [16, 46, 36]
            : [0, role === 'warden' ? 39 : 50, role === 'block' ? 4.8 : 2.45];
  return {
    role,
    drill: defaultDrill(f),
    panel: role === 'guard' || role === 'cohort' || role === 'block',
    rider: role === 'outrider' || role === 'warden',
    stock,
    interval,
    reach,
  };
}
