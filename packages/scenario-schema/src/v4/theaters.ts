// Adapted from Gemini Neon V4-T4. Published scenarios reuse the same rotation
// contract and map-relative lane names as the four matched fields.
import { rotateStart } from '../pairedFields.js';
import { contestedRidge } from '../contested.js';
import { FIELD_RULES, type FormationPlacement, type Mission, type ScenarioV1 } from '../types.js';

export type V4TheaterId = 'v4_river_valley' | 'v4_wooded_ridge_hidden' | 'v4_compact_town';
export type V4TheaterVariantMode = 'fair_rot180' | 'attack_defense_asymmetric';

export interface V4TheaterMetadata {
  id: V4TheaterId;
  name: string;
  asymmetricId: string;
  asymmetricName: string;
  tagline: string;
  keyFeatures: string[];
  routeLabels: string[];
  defaultTerrainSeed: number;
  defaultSeconds: number;
  defaultRadius: number;
}

export const V4_SEED_PARTITION = {
  min: 73_000_000,
  max: 73_999_999,
  dev: [73_000_000, 73_699_999] as const,
  val: [73_700_000, 73_849_999] as const,
  sealed: [73_850_000, 73_999_999] as const,
} as const;

export const V4_THEATER_CATALOG: Record<V4TheaterId, V4TheaterMetadata> = {
  v4_river_valley: {
    id: 'v4_river_valley',
    name: 'River Valley Crossings',
    asymmetricId: 'v4_river_valley_assault',
    asymmetricName: 'River Valley Assault',
    tagline: 'Take the short bridge or screen a crossing at either shallow ford.',
    keyFeatures: [
      'Central bridge (x=0, narrow 14m deck, fast approach road)',
      'West and East fords (x=±136.8m, wide 20m shallow crossings with flanking cover)',
      'Gentle bank slopes creating distinct elevation vs cover tradeoffs',
    ],
    routeLabels: ['west_ford', 'central_bridge', 'east_ford'],
    defaultTerrainSeed: 73010100,
    defaultSeconds: 480,
    defaultRadius: 64,
  },
  v4_wooded_ridge_hidden: {
    id: 'v4_wooded_ridge_hidden',
    name: 'Wooded Ridge',
    asymmetricId: 'v4_wooded_ridge_hidden_ambush',
    asymmetricName: 'Wooded Ridge Ambush',
    tagline: 'The central road is open to fire. The wooded slopes offer cover for a longer approach.',
    keyFeatures: [
      'Central road corridor (clear sightlines, fast infantry/cavalry transit)',
      'Forested flanking draws on West and East ridges (high cover, elevated firing lines)',
      'Symmetric grove clusters under rot180 for fair concealed-approach testing',
    ],
    routeLabels: ['west_hidden_draw', 'central_ridge_road', 'east_hidden_draw'],
    defaultTerrainSeed: 73020200,
    defaultSeconds: 450,
    defaultRadius: 64,
  },
  v4_compact_town: {
    id: 'v4_compact_town',
    name: 'Compact Town',
    asymmetricId: 'v4_compact_town_assault',
    asymmetricName: 'Compact Town Assault',
    tagline: 'Hold the streets at the center or take cavalry around the open edges of town.',
    keyFeatures: [
      'Central 6×4 masonry block lattice with 30m streets (regular grid in fair rot180)',
      'Wide open cavalry flanks beyond |x| > 165m on the 760m battlefield',
      'Asymmetric variant activates the central avenue choke pinch at z = +30m',
    ],
    routeLabels: ['west_cavalry_flank', 'central_street_grid', 'east_cavalry_flank'],
    defaultTerrainSeed: 73030300,
    defaultSeconds: 480,
    defaultRadius: 64,
  },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function shiftAsymmetricAttackDefense(
  formations: FormationPlacement[],
  theaterId: V4TheaterId,
): FormationPlacement[] {
  // Intentional labeled Attack/Defense asymmetry:
  // Side 0 (Vermilion, attacker) pushes slightly forward on the flank lane;
  // Side 1 (Indigo, defender) anchors closer to the objective center/high ground.
  return formations.map((f) => {
    if (f.armyId === 0) {
      const zShift = theaterId === 'v4_wooded_ridge_hidden' ? -18 : -14;
      const xShift = f.duty === 'wing' ? (f.x < 0 ? -12 : 12) : 0;
      return { ...f, x: f.x + xShift, z: f.z + zShift };
    }
    // Defender pulls front line closer to objective/choke to hold ground.
    const zPull = theaterId === 'v4_river_valley' ? 28 : 22;
    const isFrontLine = f.duty === 'line' && f.unitType === 'spear_phalanx';
    return {
      ...f,
      z: f.z + (isFrontLine ? zPull : 10),
      stance: isFrontLine ? 'hold' : f.stance,
    };
  });
}

function buildTheaterScenario(
  theaterId: V4TheaterId,
  seed: number,
  mode: V4TheaterVariantMode,
  overrides?: Partial<{
    originalTown: true;
    terrainSeed: number;
    hillHeight: number;
    forestDensity: number;
    riverWidth: number;
    radius: number;
    seconds: number;
  }>,
): ScenarioV1 {
  const meta = V4_THEATER_CATALOG[theaterId];
  const base = contestedRidge(seed);
  const isFair = mode === 'fair_rot180';
  if (isFair) rotateStart(base, meta.id, meta.name);

  let preset: ScenarioV1['terrain']['preset'];
  let hillHeight: number;
  let forestDensity: number;
  let riverWidth: number;
  let district = false;
  let streets: Mission['streets'];
  let objectiveZ = 0;

  if (theaterId === 'v4_river_valley') {
    preset = 'river_crossing';
    hillHeight = overrides?.hillHeight ?? (isFair ? 0.35 : 0.45);
    forestDensity = overrides?.forestDensity ?? 0.25;
    riverWidth = overrides?.riverWidth ?? 0.55;
    objectiveZ = isFair ? 0 : -14;
  } else if (theaterId === 'v4_wooded_ridge_hidden') {
    preset = 'forested_valley';
    hillHeight = overrides?.hillHeight ?? (isFair ? 0.55 : 0.62);
    forestDensity = overrides?.forestDensity ?? (isFair ? 0.5 : 0.55);
    riverWidth = 0;
    objectiveZ = isFair ? 0 : -16;
  } else {
    preset = 'open_plains';
    hillHeight = overrides?.hillHeight ?? 0.1;
    forestDensity = overrides?.forestDensity ?? (isFair ? 0.12 : 0.16);
    riverWidth = 0;
    district = true;
    // Regular streets preserve exact rot180 symmetry on fair compact town;
    // default pinched streets activate the intentional z=+30m choke on asymmetric assault.
    streets = isFair ? 'regular' : undefined;
    objectiveZ = 0;
  }

  const baseRoster = base.formations;
  const formations = isFair ? baseRoster : shiftAsymmetricAttackDefense(baseRoster, theaterId);
  if (theaterId === 'v4_compact_town' && !overrides?.originalTown) {
    // The last block ends at |z|=105. A full shield wall projects
    // past its anchor by over 7 m including the seeded placement offset.
    // Slide both armies as complete formations and retain the defender's
    // lead in the assault layout. The reserve and archers keep their gaps.
    const front = Math.min(...formations.map(f=>Math.abs(f.z)));
    const setback = Math.max(0, 105 + 10 - front);
    for (const f of formations) f.z += Math.sign(f.z) * setback;
  }
  const seconds = overrides?.seconds ?? meta.defaultSeconds;
  const radius = overrides?.radius ?? meta.defaultRadius;
  const terrainSeed =
    overrides?.terrainSeed ?? (isFair ? meta.defaultTerrainSeed : meta.defaultTerrainSeed + 50);

  return {
    ...base,
    id: isFair ? meta.id : meta.asymmetricId,
    name: isFair ? meta.name : meta.asymmetricName,
    description: isFair
      ? `${meta.tagline} The terrain and the starting armies match under a half turn.`
      : `Vermilion attacks and Indigo defends from a closer line. Both armies score by holding the circle. ${meta.tagline}`,
    seed,
    terrain: {
      preset,
      size: 'large',
      seed: terrainSeed,
      hillHeight,
      forestDensity,
      riverWidth,
      fortificationStrength: 0,
      ...(isFair && { layout: 'rotation-v1' as const }),
    },
    formations,
    mission: {
      ...base.mission!,
      commandRules: FIELD_RULES,
      ...(theaterId==='v4_river_valley' && {traffic:'columns-v1' as const}),
      seconds,
      radius,
      z: objectiveZ,
      district,
      ...(streets ? { streets } : {}),
    },
  };
}

/** Theater 1: River Valley with multiple crossings (fair rot180 variant). */
export function riverValley(seed = 73_000_000): ScenarioV1 {
  return buildTheaterScenario('v4_river_valley', seed, 'fair_rot180');
}

/** Theater 1: River Valley Attack/Defense (intentional asymmetric variant). */
export function riverValleyAssault(seed = 73_000_000): ScenarioV1 {
  return buildTheaterScenario('v4_river_valley', seed, 'attack_defense_asymmetric');
}

/** Theater 2: Wooded Ridge with a hidden approach (fair rot180 variant). */
export function woodedRidgeHidden(seed = 73_000_000): ScenarioV1 {
  return buildTheaterScenario('v4_wooded_ridge_hidden', seed, 'fair_rot180');
}

/** Theater 2: Wooded Ridge Ambush Attack/Defense (intentional asymmetric variant). */
export function woodedRidgeHiddenAmbush(seed = 73_000_000): ScenarioV1 {
  return buildTheaterScenario('v4_wooded_ridge_hidden', seed, 'attack_defense_asymmetric');
}

/** Theater 3: Compact Town with constrained routes and open flanks (fair rot180 variant). */
export function compactTown(seed = 73_000_000): ScenarioV1 {
  return buildTheaterScenario('v4_compact_town', seed, 'fair_rot180');
}

/** Theater 3: Compact Town Breakthrough Attack/Defense (intentional asymmetric variant). */
export function compactTownAssault(seed = 73_000_000): ScenarioV1 {
  return buildTheaterScenario('v4_compact_town', seed, 'attack_defense_asymmetric');
}

/** Untagged links from the first preview pin the original deployment.
 * Saved scenarios keep their own placements and bypass this constructor. */
export function originalTown(id:string, seed=73_000_000) {
  if(id!=='v4_compact_town' && id!=='v4_compact_town_assault')return;
  return buildTheaterScenario('v4_compact_town',seed,
    id==='v4_compact_town'?'fair_rot180':'attack_defense_asymmetric',{originalTown:true});
}

/**
 * Seeded procedural variant generator for V4 theaters.
 * Produces deterministic terrain/objective variations while preserving exact
 * rot180 symmetry on `fair_rot180` variants.
 */
export function generateTheaterVariant(
  theaterId: V4TheaterId,
  seed: number,
  mode: V4TheaterVariantMode = 'fair_rot180',
): ScenarioV1 {
  if (
    !Object.hasOwn(V4_THEATER_CATALOG, theaterId) ||
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 2147483647 ||
    !['fair_rot180', 'attack_defense_asymmetric'].includes(mode)
  )
    throw RangeError('Invalid theater variant');
  const rng = mulberry32(seed ^ 0x51a7f3c1);
  const meta = V4_THEATER_CATALOG[theaterId];
  const terrainSeed = meta.defaultTerrainSeed + Math.floor(rng() * 10000);
  const radius = Math.round(clamp(meta.defaultRadius + (rng() * 12 - 6), 56, 74));

  if (theaterId === 'v4_river_valley') {
    return buildTheaterScenario(theaterId, seed, mode, {
      terrainSeed,
      hillHeight: Number(clamp(0.28 + rng() * 0.22, 0.2, 0.55).toFixed(3)),
      forestDensity: Number(clamp(0.18 + rng() * 0.18, 0.15, 0.4).toFixed(3)),
      riverWidth: Number(clamp(0.45 + rng() * 0.22, 0.4, 0.7).toFixed(3)),
      radius,
    });
  }
  if (theaterId === 'v4_wooded_ridge_hidden') {
    return buildTheaterScenario(theaterId, seed, mode, {
      terrainSeed,
      hillHeight: Number(clamp(0.45 + rng() * 0.22, 0.4, 0.72).toFixed(3)),
      forestDensity: Number(clamp(0.4 + rng() * 0.22, 0.35, 0.65).toFixed(3)),
      radius,
    });
  }
  return buildTheaterScenario(theaterId, seed, mode, {
    terrainSeed,
    hillHeight: Number(clamp(0.06 + rng() * 0.1, 0.05, 0.2).toFixed(3)),
    forestDensity: Number(clamp(0.08 + rng() * 0.1, 0.06, 0.2).toFixed(3)),
    radius,
  });
}

export const ALL_V4_THEATER_IDS: readonly V4TheaterId[] = [
  'v4_river_valley',
  'v4_wooded_ridge_hidden',
  'v4_compact_town',
] as const;

/** Stable layouts for links and matches. Procedural variants preserve the
 * full terrain parameters in the serialized game. */
const theaterPairs = [
  [riverValley, riverValleyAssault],
  [woodedRidgeHidden, woodedRidgeHiddenAmbush],
  [compactTown, compactTownAssault],
] as const;

export const theaters = ALL_V4_THEATER_IDS.flatMap((id, i) => {
  const m = V4_THEATER_CATALOG[id];
  return [
    {
      id,
      name: m.name,
      detail: 'Matched ground · 3,000',
      scenario: 'Matched control',
      author: theaterPairs[i][0],
    },
    {
      id: m.asymmetricId,
      name: m.asymmetricName,
      detail: 'Uneven starting lines · 3,000',
      scenario: 'Attack and defense',
      author: theaterPairs[i][1],
    },
  ];
});
