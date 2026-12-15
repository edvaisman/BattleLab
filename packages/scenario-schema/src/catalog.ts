import eraUnits from '../../../content/units/v2-units.json' with { type: 'json' };
import eraFactions from '../../../content/factions/v2-factions.json' with { type: 'json' };
import units from '../../../content/units/v1-units.json' with { type: 'json' };
import formations from '../../../content/formations/v1-formations.json' with { type: 'json' };
import factions from '../../../content/factions/v1-factions.json' with { type: 'json' };
import { MODEL_NAMES } from './types.js';
import type {
  AssumptionMetadata,
  BattlefieldSize,
  CommanderTraits,
  FactionDefinition,
  FormationShape,
  FormationTemplate,
  ModelId,
  SimulationAssumptions,
  TerrainPreset,
  UnitDefinition,
  UnitTypeId,
} from './types.js';

export const COMMAND_STYLES = {
  Daring: { aggression: 95, creativity: 90, discipline: 25 },
  Inventive: { aggression: 60, creativity: 100, discipline: 45 },
  Balanced: { aggression: 50, creativity: 50, discipline: 50 },
  Disciplined: { aggression: 45, creativity: 25, discipline: 95 },
  Cautious: { aggression: 15, creativity: 35, discipline: 85 },
} as const satisfies Record<string, CommanderTraits>;

export function commanderName(traits: CommanderTraits | null | undefined) {
  if (!traits) return 'Original';
  return (
    Object.entries(COMMAND_STYLES).find(
      ([, t]) =>
        t.aggression === traits.aggression &&
        t.creativity === traits.creativity &&
        t.discipline === traits.discipline,
    )?.[0] ?? 'Custom'
  );
}

export const DEFAULT_ASSUMPTIONS: SimulationAssumptions = {
  moraleImpact: 1.0,
  fatigueRate: 1.0,
  chargeMultiplier: 2.5,
  flankingBonus: 1.5,
  arrowLethality: 1.0,
  cohesionStrength: 1.0,
  terrainSlopeEffect: 1.0,
  friendlyFire: false,
};

export const ASSUMPTION_METADATA: AssumptionMetadata[] = [
  {
    key: 'moraleImpact',
    label: 'Morale Shock Sensitivity',
    category: 'historical_interpretation',
    defaultValue: 1.0,
    min: 0.2,
    max: 2.5,
    step: 0.1,
    unit: '×',
    explanation:
      'Scales how rapidly casualties, flanking, encirclement, and nearby routs push formations toward routing. Higher values mirror ancient accounts where decisive collapse precedes total annihilation.',
  },
  {
    key: 'fatigueRate',
    label: 'Fatigue Accumulation',
    category: 'historical_interpretation',
    defaultValue: 1.0,
    min: 0.0,
    max: 2.5,
    step: 0.1,
    unit: '×',
    explanation:
      'Controls stamina depletion during sprinting, charges, melee swings, and uphill movement. Set to 0 to isolate pure tactical geometry from physical exhaustion.',
  },
  {
    key: 'chargeMultiplier',
    label: 'Cavalry & Charge Momentum',
    category: 'historical_interpretation',
    defaultValue: 2.5,
    min: 0.5,
    max: 4.0,
    step: 0.1,
    unit: '×',
    explanation:
      'Peak impact multiplier for sprinting formations and heavy cavalry charges against unbraced targets.',
  },
  {
    key: 'flankingBonus',
    label: 'Flank & Rear Vulnerability',
    category: 'empirical',
    defaultValue: 1.5,
    min: 1.0,
    max: 2.5,
    step: 0.1,
    unit: '×',
    explanation:
      'Damage multiplier applied to attacks outside a soldier’s front shield arc (>60° flank, >120° rear).',
  },
  {
    key: 'arrowLethality',
    label: 'Missile Lethality',
    category: 'game_abstraction',
    defaultValue: 1.0,
    min: 0.2,
    max: 2.5,
    step: 0.1,
    unit: '×',
    explanation:
      'Abstract scalar on arrow, arena pulse and siege projectile damage, allowing experiments between low-lethality harassment and decisive missile volleys.',
  },
  {
    key: 'cohesionStrength',
    label: 'Formation Cohesion Pull',
    category: 'game_abstraction',
    defaultValue: 1.0,
    min: 0.2,
    max: 2.5,
    step: 0.1,
    unit: '×',
    explanation:
      'Controls how tightly soldiers hold assigned formation slots versus breaking ranks to pursue nearby opponents.',
  },
  {
    key: 'terrainSlopeEffect',
    label: 'Terrain Elevation & Slope Impact',
    category: 'empirical',
    defaultValue: 1.0,
    min: 0.0,
    max: 2.5,
    step: 0.1,
    unit: '×',
    explanation:
      'Scales uphill movement drag, downhill momentum, high-ground melee advantage, and elevated missile range extension.',
  },
];

export const BATTLEFIELD_DIMENSIONS: Record<
  BattlefieldSize,
  { width: number; depth: number; label: string }
> = {
  small: { width: 340, depth: 340, label: 'Small (340m × 340m)' },
  medium: { width: 520, depth: 520, label: 'Medium (520m × 520m)' },
  large: { width: 760, depth: 760, label: 'Large (760m × 760m)' },
};

export const TERRAIN_PRESET_LABELS: Record<TerrainPreset, { name: string; description: string }> = {
  open_plains: {
    name: 'Open Plains',
    description: 'Broad Mediterranean plain with gentle undulations ideal for grand enveloping maneuvers.',
  },
  rolling_hills: {
    name: 'Rolling Hills',
    description:
      'Two commanding ridges separated by a contested valley; high ground rewards defenders and archers.',
  },
  river_crossing: {
    name: 'River Crossing',
    description:
      'Deep winding river bisected by three tactical crossings (central timber bridge and flanking shallow fords).',
  },
  forested_valley: {
    name: 'Forested Valley',
    description:
      'Dense woodland groves flanking a narrow central track; foliage slows cavalry and screens against missiles.',
  },
  hilltop_fortress: {
    name: 'Hilltop Fortress',
    description:
      'An enclosed courtyard with four destructible walls, a central gatehouse and towers.',
  },
};

export const UNIT_TYPE_IDS: UnitTypeId[] = [
  'light_infantry',
  'heavy_infantry',
  'spear_phalanx',
  'sword_cohort',
  'archers',
  'cavalry',
  'siege_onager',
  'egyptian_infantry',
  'hittite_infantry',
  'han_infantry',
  'han_archers',
  'modern_light_infantry',
  'modern_heavy_infantry',
];

// Versioned JSON is the single source for packaged content.
export const UNIT_CATALOG = { ...units, ...eraUnits } as Record<UnitTypeId, UnitDefinition>;
export const UNIT_BY_NUMERIC_ID: UnitDefinition[] = UNIT_TYPE_IDS.map((id) => UNIT_CATALOG[id]);
export const FORMATION_TEMPLATES = formations as Record<FormationShape, FormationTemplate>;
export const FACTION_CATALOG = { ...factions, ...eraFactions } as Record<string, FactionDefinition>;

// Explicit art overrides must share the unit's animation family.
export function supportsModel(unit: UnitTypeId, model: ModelId): boolean {
  if (!Object.hasOwn(UNIT_CATALOG, unit) || !Object.hasOwn(MODEL_NAMES, model)) return false;
  if (model === 'auto' || model === 'procedural') return true;
  const def = UNIT_CATALOG[unit];
  if (model === 'modern_light' || model === 'modern_heavy') return def.visual.weapon === 'pulse';
  if (model === 'han_archer' || model === 'medieval_archer') return def.visual.weapon === 'bow';
  return def.role === 'melee' || def.role === 'polearm';
}
