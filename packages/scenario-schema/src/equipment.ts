import { UNIT_CATALOG } from './catalog.js';
import { profile } from './profiles.js';
import type { Drill, FormationPlacement } from './types.js';

/** Command trial 1. All values are fictional points, board distances and
 * simulation ticks. No period label, team, skin, drill or scenario affects
 * equipment. The existing catalog supplies the underlying game attributes. */
export function equipment(f: FormationPlacement) {
  const d = UNIT_CATALOG[f.unitType];
  const p = profile(f);
  const mobile = p.role === 'outrider';
  const team = p.role === 'team';
  const crew = !!f.platforms;
  const heavy = p.role === 'support';
  const ranged = team || mobile || p.role === 'relay' || heavy;
  const tracked = f.unitType === 'modern_heavy_infantry';
  const layer = f.protection === 'reinforced' ? 1 : f.protection === 'light' ? -1 : 0;
  return {
    version: 1 as const,
    protection: f.protection ?? 'standard',
    pace: 1 - layer * 0.09,
    armor: Math.max(0, d.armor + layer * 6 + (tracked ? 8 : 0)),
    panel: p.panel && d.shieldBlock > 0,
    block: p.panel ? d.shieldBlock : 0,
    impact: d.attack,
    close: d.meleeRange,
    recovery: Math.ceil((ranged ? 1.5 : d.attackCooldown) * 20),
    pierce: d.armorPierce,
    momentum: d.chargeBonus,
    resistance: d.antiCavalryBonus,
    load: d.fatigueRate,
    volley: ranged ? (team ? 'pulse' : heavy ? 'support' : mobile ? 'mounted' : 'bow') : 'none',
    stock: team ? 24 : heavy ? 10 : mobile ? 12 : ranged ? 16 : 0,
    reach: team ? 52 : heavy ? 56 : mobile ? 32 : ranged ? 40 : d.meleeRange,
    interval: team
      ? 21
      : heavy
        ? 82
        : mobile
          ? 49
          : ranged
            ? Math.round(d.attackCooldown * 20)
            : Math.ceil(d.attackCooldown * 20),
    effect: team ? 53 : heavy ? 67 : mobile ? 24 : ranged ? 29 : 0,
    speed: team ? 79 : heavy ? 29 : 39,
    crew,
  };
}
export type Equipment = ReturnType<typeof equipment>;

export function fieldProfile(f: FormationPlacement) {
  const p = profile(f),
    e = equipment(f);
  return { ...p, panel: e.panel, reach: e.reach, interval: e.interval, stock: e.stock };
}

/** Training changes preferences, never the damage calculation. */
export const doctrine = {
  close: { protect: 0.9, initiative: 0.32, spacing: 0.8, resolve: 0.68 },
  flexible: { protect: 0.58, initiative: 0.62, spacing: 1, resolve: 0.56 },
  patient: { protect: 0.96, initiative: 0.22, spacing: 1.05, resolve: 0.53 },
  bold: { protect: 0.24, initiative: 0.95, spacing: 0.85, resolve: 0.76 },
  pairs: { protect: 0.75, initiative: 0.57, spacing: 1.1, resolve: 0.56 },
  variable: { protect: 0.7, initiative: 0.5, spacing: 0.94, resolve: 0.65 },
  follow: { protect: 0.44, initiative: 0.8, spacing: 0.96, resolve: 0.5 },
} as const satisfies Record<Drill, { protect: number; initiative: number; spacing: number; resolve: number }>;
