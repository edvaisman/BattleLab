import { profile } from './profiles.js';
import type { ScenarioV1, FormationPlacement, Mission, TerrainConfig } from './types.js';

/** A rules revision changes whenever the meaning of a saved game changes.
 * Older unversioned playtests can still import their roster and order tape.
 * A declared, unknown revision must never be silently reinterpreted. */
export const RULES_REVISION = 12;
export const RALLY_RULES_REVISION = 12;
export const FIRST_RULES_REVISION = 4;
export function compatibleRevision(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= FIRST_RULES_REVISION &&
    value <= RULES_REVISION
  );
}
export const CARD_DATE = '2026-12-15';
export const features = {
  orders: 'Dated player orders',
  memory: 'Observed banners and short memory',
  panels: 'Directional guard panels',
  gates: 'Enclosed courtyard',
  crossings: 'Bridge and shallow fords',
  blocks: 'Connected streets',
  squares: 'Changes between line and square',
  riders: 'Mounted groups',
  outriders: 'Mounted marker couriers',
  pairs: 'Rotating pairs',
  crews: 'Crewed carts',
  passengers: 'Cart passengers',
  relief: 'Local token transfers',
  reserves: 'Reserve decisions',
  plazas: 'Four public objectives',
} as const;
export type Capability = keyof typeof features;
export function isCapability(key: unknown): key is Capability {
  return typeof key === 'string' && Object.hasOwn(features, key);
}
/** Content requirements are explicit opt-ins for authors. A disabled trigger
 * (e.g. starting without tokens) is allowed separately from missing content. */
export function available(terrain: TerrainConfig, groups: FormationPlacement[], m: Mission) {
  const includes = (test: (f: FormationPlacement) => boolean) => groups.some(test);
  const carts = includes((f) => !!f.platforms);
  return {
    orders: true,
    memory: true,
    panels: includes((f) => profile(f).panel),
    gates: terrain.preset === 'hilltop_fortress',
    crossings: terrain.preset === 'river_crossing' || terrain.riverWidth > 0.05,
    blocks: m.district,
    squares: includes((f) => f.drill === 'variable'),
    riders: includes((f) => f.unitType === 'cavalry'),
    outriders: includes((f) => f.unitType === 'cavalry' && f.rider === 'outrider'),
    pairs: includes(
      (f) =>
        f.count >= 2 && (f.unitType === 'modern_light_infantry' || f.unitType === 'modern_heavy_infantry'),
    ),
    crews: carts,
    passengers: m.district && carts,
    relief:
      m.district &&
      includes(
        (f) =>
          f.duty === 'relief' &&
          profile(f).stock > 0 &&
          groups.some((o) => o !== f && o.duty !== 'relief' && f.armyId === o.armyId && profile(o).stock > 0),
      ),
    reserves: includes((f) => f.duty === 'reserve' || f.duty === 'relief'),
    plazas: m.kind === 'plazas' && m.district,
  } satisfies Record<Capability, boolean>;
}
export function capabilityCheck(
  s: Pick<ScenarioV1, 'terrain' | 'formations' | 'mission'>,
  needs: readonly string[],
) {
  if (!s.mission) throw Error('Requires a V3 mission');
  const capabilities = available(s.terrain, s.formations, s.mission);
  return needs.map((key) => {
    if (!isCapability(key))
      return { key, level: 'unsupported' as const, detail: 'Unknown game mechanic ' + key };
    if (!capabilities[key])
      return { key, level: 'missing' as const, detail: 'Setup does not provide ' + features[key] };
    // Highlight limitations even when the requested capability can run.
    const limited: Partial<Record<Capability, string>> = {
      crossings: 'Baked terrain cells govern passage at each center.',
      crews: 'Four people supply the crew. Turning and occupancy are approximate.',
      panels: 'One guard direction per member and a finite active interval.',
      riders: 'One mobility state per rider, with no independent mount simulation.',
      memory: s.mission?.engine
        ? 'Groups sample visible positions. Static terrain and openings are public.'
        : 'Visibility uses the group banner. Static terrain and opening changes are public.',
      relief: 'Transfers use only the starting token pool.',
      pairs: 'Pairs alternate activity in the game clock.',
      passengers: 'One seat per cart on district maps.',
      outriders: s.mission?.engine
        ? 'Mounted groups can move and spend a finite supply while repositioning.'
        : 'A moving banner and colored markers stand in for the historical role.',
    };
    if (limited[key]) return { key, level: 'approximate' as const, detail: limited[key]! };
    return { key, level: 'implemented' as const, detail: features[key] };
  });
}
