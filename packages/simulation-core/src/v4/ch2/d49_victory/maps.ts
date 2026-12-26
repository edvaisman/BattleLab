import { BattlefieldTerrain } from '@battlelab/terrain';
import type { D49MapSpec, D49SquadRole, D49SquadSpec, D49Zone, Point2D } from './types.js';

export function createD49Terrain(map: D49MapSpec): BattlefieldTerrain {
  return new BattlefieldTerrain(
    map.terrain,
    map.district ?? false,
    map.expanded ?? false,
    map.streets,
  );
}

const ROLE_BASELINES: Record<
  D49SquadRole,
  { speed: number; power: number; hp: number; attackRange: number; sightRange: number }
> = {
  infantry: { speed: 3.1, power: 1.0, hp: 100, attackRange: 16, sightRange: 72 },
  cavalry: { speed: 5.8, power: 1.25, hp: 115, attackRange: 17, sightRange: 88 },
  scout: { speed: 6.0, power: 0.75, hp: 85, attackRange: 15, sightRange: 96 },
  escort: { speed: 3.0, power: 1.05, hp: 110, attackRange: 18, sightRange: 76 },
  wagon: { speed: 2.3, power: 0.0, hp: 200, attackRange: 0, sightRange: 52 },
  raider: { speed: 5.4, power: 0.95, hp: 95, attackRange: 16, sightRange: 84 },
  captive: { speed: 3.4, power: 0.25, hp: 90, attackRange: 10, sightRange: 64 },
  garrison: { speed: 2.8, power: 1.1, hp: 120, attackRange: 20, sightRange: 78 },
};

export function makeSquad(
  id: string,
  role: D49SquadRole,
  count: number,
  x: number,
  z: number,
  overrides: Partial<Pick<D49SquadSpec, 'speed' | 'power' | 'hp' | 'attackRange' | 'sightRange'>> = {},
): D49SquadSpec {
  return { id, role, count, x, z, ...ROLE_BASELINES[role], ...overrides };
}

function rotPt(p: Point2D): Point2D {
  return { x: p.x === 0 ? 0 : -p.x, z: p.z === 0 ? 0 : -p.z };
}

function rotZone(z: D49Zone): D49Zone {
  const p = rotPt(z);
  let kind = z.kind;
  if (z.kind === 'withdrawal_s0') kind = 'withdrawal_s1';
  else if (z.kind === 'withdrawal_s1') kind = 'withdrawal_s0';
  return { ...z, x: p.x, z: p.z, kind };
}

function rotSquad(s: D49SquadSpec): D49SquadSpec {
  const p = rotPt(s);
  return { ...s, x: p.x, z: p.z };
}

/**
 * Produces a 180-degree reflected copy of a D49 map for seat-fairness
 * verification. Terrain stays identical under `layout: 'rotation-v1'`.
 */
export function buildRot180D49Map(map: D49MapSpec): D49MapSpec {
  return {
    ...map,
    id: `${map.id}__rot180`,
    side0Squads: map.side0Squads.map(rotSquad),
    side1Squads: map.side1Squads.map(rotSquad),
    zones: map.zones.map(rotZone),
    corridorRoute: map.corridorRoute?.map(rotPt),
    crossingLineZ:
      map.crossingLineZ !== undefined
        ? map.crossingLineZ === 0
          ? 0
          : -map.crossingLineZ
        : undefined,
    crossingDirection:
      map.crossingDirection === 'south_to_north'
        ? 'north_to_south'
        : map.crossingDirection === 'north_to_south'
          ? 'south_to_north'
          : undefined,
    withdrawal: {
      ...map.withdrawal,
      side0ZoneId: map.withdrawal.side1ZoneId,
      side1ZoneId: map.withdrawal.side0ZoneId,
    },
  };
}

/**
 * 1. OPEN PLAIN — Sunstep Flats
 * Objectives: pursuit (primary) & raid (secondary)
 * Two paths to victory: catch the fleeing courier/rearguard OR burn the flank baggage caches.
 */
export const MAP_OPEN_PLAIN: D49MapSpec = {
  id: 'd49_open_plain_sunstep',
  name: 'Sunstep Flats',
  archetype: 'open_plain',
  symmetry: 'fair_rot180',
  category: 'core_map',
  terrain: {
    layout: 'rotation-v1',
    preset: 'open_plains',
    size: 'medium',
    seed: 117_010_001,
    hillHeight: 0.25,
    forestDensity: 0.05,
    riverWidth: 0,
    fortificationStrength: 0,
  },
  maxTicks: 900,
  side0Resources: 400,
  side1Resources: 400,
  side0Squads: [
    makeSquad('s0_cav_w', 'cavalry', 30, -80, 145),
    makeSquad('s0_cav_e', 'cavalry', 30, 80, 145),
    makeSquad('s0_inf_c', 'infantry', 40, 0, 155),
  ],
  side1Squads: [
    makeSquad('s1_cav_w', 'cavalry', 30, 80, -145),
    makeSquad('s1_cav_e', 'cavalry', 30, -80, -145),
    makeSquad('s1_inf_c', 'infantry', 40, 0, -155),
  ],
  zones: [
    { id: 'op_primary', label: 'Courier Intercept Post', x: 0, z: 0, radius: 34, kind: 'primary', dwellTicks: 40 },
    { id: 'op_cache_w', label: 'West Baggage Cache', x: -135, z: -20, radius: 26, kind: 'supply_cache', dwellTicks: 25 },
    { id: 'op_cache_e', label: 'East Baggage Cache', x: 135, z: 20, radius: 26, kind: 'supply_cache', dwellTicks: 25 },
    { id: 'op_withdraw_s0', label: 'South Withdrawal Line', x: 0, z: 225, radius: 36, kind: 'withdrawal_s0' },
    { id: 'op_withdraw_s1', label: 'North Withdrawal Line', x: 0, z: -225, radius: 36, kind: 'withdrawal_s1' },
  ],
  primaryObjective: 'pursuit',
  secondaryObjective: 'raid',
  victoryPaths: [
    {
      id: 'path_a_pursuit',
      label: 'Overtake & Intercept',
      kind: 'primary_objective',
      objectiveType: 'pursuit',
      description: 'Seize the Courier Intercept Post (hold 40 ticks) before the enemy escapes.',
      targetValue: 40,
      bonusScore: 300,
    },
    {
      id: 'path_b_raid',
      label: 'Baggage Raid',
      kind: 'resource_denial',
      objectiveType: 'raid',
      description: 'Sweep the open flanks and burn both baggage caches to collapse enemy supply.',
      targetValue: 2,
      bonusScore: 280,
    },
  ],
  withdrawal: {
    recommendedAtCasualtyRatio: 0.45,
    preservationScoreMax: 320,
    annihilationPenalty: 220,
    orderlyResourceRetention: 0.8,
    routResourceRetention: 0.15,
    side0ZoneId: 'op_withdraw_s0',
    side1ZoneId: 'op_withdraw_s1',
  },
};

/**
 * 2. BROKEN CROSSING — Shattered Ford
 * Objectives: delay (primary) & breakthrough (secondary)
 * Two paths to victory: hold the crossing line until expiry OR punch a flying column across the shallow ford.
 */
export const MAP_BROKEN_CROSSING: D49MapSpec = {
  id: 'd49_broken_crossing_ford',
  name: 'Shattered Ford',
  archetype: 'broken_crossing',
  symmetry: 'fair_rot180',
  category: 'core_map',
  terrain: {
    layout: 'rotation-v1',
    preset: 'river_crossing',
    size: 'medium',
    seed: 117_020_001,
    hillHeight: 0.6,
    forestDensity: 0.18,
    riverWidth: 0.55,
    fortificationStrength: 0,
  },
  maxTicks: 950,
  side0Resources: 420,
  side1Resources: 420,
  side0Squads: [
    makeSquad('s0_inf_c', 'infantry', 45, 0, 120),
    makeSquad('s0_esc_w', 'escort', 30, -105, 130),
    makeSquad('s0_scout_e', 'scout', 25, 105, 130),
  ],
  side1Squads: [
    makeSquad('s1_inf_c', 'infantry', 45, 0, -120),
    makeSquad('s1_esc_w', 'escort', 30, 105, -130),
    makeSquad('s1_scout_e', 'scout', 25, -105, -130),
  ],
  zones: [
    { id: 'bc_bridge', label: 'Central Broken Bridge', x: 0, z: 0, radius: 30, kind: 'primary', dwellTicks: 45 },
    { id: 'bc_ford_w', label: 'West Shallow Ford', x: -135, z: -70, radius: 28, kind: 'secondary', dwellTicks: 30 },
    { id: 'bc_ford_e', label: 'East Breakthrough Bank', x: 135, z: 70, radius: 28, kind: 'secondary', dwellTicks: 30 },
    { id: 'bc_withdraw_s0', label: 'South Rally Bank', x: 0, z: 220, radius: 36, kind: 'withdrawal_s0' },
    { id: 'bc_withdraw_s1', label: 'North Rally Bank', x: 0, z: -220, radius: 36, kind: 'withdrawal_s1' },
  ],
  crossingLineZ: -60,
  crossingDirection: 'south_to_north',
  primaryObjective: 'delay',
  secondaryObjective: 'breakthrough',
  victoryPaths: [
    {
      id: 'path_a_delay',
      label: 'Hold the Crossing',
      kind: 'primary_objective',
      objectiveType: 'delay',
      description: 'Control the Central Broken Bridge until the relief window closes.',
      targetValue: 45,
      bonusScore: 320,
    },
    {
      id: 'path_b_breakthrough',
      label: 'Ford Breakthrough',
      kind: 'zone_control',
      objectiveType: 'breakthrough',
      description: 'Force both flanking ford approaches and shatter the far bank screen.',
      targetValue: 2,
      bonusScore: 300,
    },
  ],
  withdrawal: {
    recommendedAtCasualtyRatio: 0.4,
    preservationScoreMax: 340,
    annihilationPenalty: 240,
    orderlyResourceRetention: 0.85,
    routResourceRetention: 0.2,
    side0ZoneId: 'bc_withdraw_s0',
    side1ZoneId: 'bc_withdraw_s1',
  },
};

/**
 * 3. WOODED HEIGHTS — Pinecrown Ridge
 * Objectives: rescue (primary) & defense (secondary)
 * Two paths to victory: extract the stranded scouts from the crest OR hold the wooded heights against attack.
 */
export const MAP_WOODED_HEIGHTS: D49MapSpec = {
  id: 'd49_wooded_heights_pinecrown',
  name: 'Pinecrown Ridge',
  archetype: 'wooded_heights',
  symmetry: 'fair_rot180',
  category: 'core_map',
  terrain: {
    layout: 'rotation-v1',
    preset: 'forested_valley',
    size: 'medium',
    seed: 117_030_001,
    hillHeight: 1.35,
    forestDensity: 0.72,
    riverWidth: 0,
    fortificationStrength: 0,
  },
  maxTicks: 900,
  side0Resources: 380,
  side1Resources: 380,
  side0Squads: [
    makeSquad('s0_inf_w', 'infantry', 35, -75, 130),
    makeSquad('s0_scout_e', 'scout', 25, 75, 130),
    makeSquad('s0_cap', 'captive', 15, 0, 145),
  ],
  side1Squads: [
    makeSquad('s1_inf_w', 'infantry', 35, 75, -130),
    makeSquad('s1_scout_e', 'scout', 25, -75, -130),
    makeSquad('s1_cap', 'captive', 15, 0, -145),
  ],
  zones: [
    { id: 'wh_rescue', label: 'Stranded Ridge Camp', x: 0, z: 0, radius: 32, kind: 'primary', dwellTicks: 40 },
    { id: 'wh_extract', label: 'South Tree-Line Extract', x: -115, z: 105, radius: 30, kind: 'extraction', dwellTicks: 20 },
    { id: 'wh_watch', label: 'High Canopy Watch', x: 115, z: -105, radius: 28, kind: 'secondary', dwellTicks: 25 },
    { id: 'wh_withdraw_s0', label: 'South Valley Road', x: 0, z: 220, radius: 36, kind: 'withdrawal_s0' },
    { id: 'wh_withdraw_s1', label: 'North Valley Road', x: 0, z: -220, radius: 36, kind: 'withdrawal_s1' },
  ],
  primaryObjective: 'rescue',
  secondaryObjective: 'defense',
  victoryPaths: [
    {
      id: 'path_a_rescue',
      label: 'Extract the Stranded',
      kind: 'extraction',
      objectiveType: 'rescue',
      description: 'Reach the Stranded Ridge Camp and secure the rescue column.',
      targetValue: 40,
      bonusScore: 340,
    },
    {
      id: 'path_b_defense',
      label: 'Hold the Heights',
      kind: 'zone_control',
      objectiveType: 'defense',
      description: 'Secure both the extraction trail and High Canopy Watch to dominate the ridge.',
      targetValue: 2,
      bonusScore: 290,
    },
  ],
  withdrawal: {
    recommendedAtCasualtyRatio: 0.42,
    preservationScoreMax: 330,
    annihilationPenalty: 210,
    orderlyResourceRetention: 0.82,
    routResourceRetention: 0.18,
    side0ZoneId: 'wh_withdraw_s0',
    side1ZoneId: 'wh_withdraw_s1',
  },
};

/**
 * 4. NARROW PASS — Ironthroat Gate
 * Objectives: breakthrough (primary) & defense (secondary)
 * Asymmetric fortified chokepoint with flanking trail trade-offs.
 */
export const MAP_NARROW_PASS: D49MapSpec = {
  id: 'd49_narrow_pass_ironthroat',
  name: 'Ironthroat Gate',
  archetype: 'narrow_pass',
  symmetry: 'asymmetric',
  category: 'core_map',
  terrain: {
    preset: 'hilltop_fortress',
    size: 'medium',
    seed: 117_040_001,
    hillHeight: 1.5,
    forestDensity: 0.22,
    riverWidth: 0,
    fortificationStrength: 0.75,
  },
  maxTicks: 1000,
  side0Resources: 480,
  side1Resources: 480,
  side0Squads: [
    makeSquad('s0_inf_vanguard', 'infantry', 60, 0, 140),
    makeSquad('s0_raider_w', 'raider', 35, -165, 130),
    makeSquad('s0_raider_e', 'raider', 35, 165, 130),
  ],
  side1Squads: [
    makeSquad('s1_gar_gate', 'garrison', 50, 0, 12),
    makeSquad('s1_gar_w', 'garrison', 25, -170, -10),
    makeSquad('s1_gar_e', 'garrison', 25, 170, -10),
  ],
  zones: [
    { id: 'np_gate_breach', label: 'Outer Gate Approach', x: 0, z: 55, radius: 34, kind: 'primary', dwellTicks: 45 },
    { id: 'np_flank_w', label: 'West Cliff Switchback', x: -175, z: 20, radius: 28, kind: 'secondary', dwellTicks: 25 },
    { id: 'np_flank_e', label: 'East Cliff Switchback', x: 175, z: 20, radius: 28, kind: 'secondary', dwellTicks: 25 },
    { id: 'np_withdraw_s0', label: 'South Siege Camp', x: 0, z: 225, radius: 36, kind: 'withdrawal_s0' },
    { id: 'np_withdraw_s1', label: 'North Citadel Road', x: 0, z: -225, radius: 36, kind: 'withdrawal_s1' },
  ],
  crossingLineZ: -50,
  crossingDirection: 'south_to_north',
  primaryObjective: 'breakthrough',
  secondaryObjective: 'defense',
  victoryPaths: [
    {
      id: 'path_a_breakthrough',
      label: 'Force the Gate',
      kind: 'primary_objective',
      objectiveType: 'breakthrough',
      description: 'Hold and break through the Outer Gate Approach.',
      targetValue: 45,
      bonusScore: 360,
    },
    {
      id: 'path_b_flank_denial',
      label: 'Seize Both Switchbacks',
      kind: 'zone_control',
      objectiveType: 'defense',
      description: 'Bypass the gate by capturing both East and West cliff switchbacks.',
      targetValue: 2,
      bonusScore: 320,
    },
  ],
  withdrawal: {
    recommendedAtCasualtyRatio: 0.38,
    preservationScoreMax: 360,
    annihilationPenalty: 250,
    orderlyResourceRetention: 0.85,
    routResourceRetention: 0.15,
    side0ZoneId: 'np_withdraw_s0',
    side1ZoneId: 'np_withdraw_s1',
  },
};

/**
 * 5. TOWN — Bellmarket Ward
 * Objectives: defense (primary) & rescue (secondary)
 * Street-grid masonry district with wide open cavalry perimeter flanks.
 */
export const MAP_TOWN: D49MapSpec = {
  id: 'd49_town_bellmarket',
  name: 'Bellmarket Ward',
  archetype: 'town',
  symmetry: 'fair_rot180',
  category: 'core_map',
  terrain: {
    layout: 'rotation-v1',
    preset: 'open_plains',
    size: 'medium',
    seed: 117_050_001,
    hillHeight: 0.1,
    forestDensity: 0,
    riverWidth: 0,
    fortificationStrength: 0,
  },
  district: true,
  expanded: false,
  streets: 'regular',
  maxTicks: 900,
  side0Resources: 410,
  side1Resources: 410,
  side0Squads: [
    makeSquad('s0_inf_main', 'infantry', 40, 0, 175),
    makeSquad('s0_cav_w', 'cavalry', 25, -195, 165),
    makeSquad('s0_cav_e', 'cavalry', 25, 195, 165),
  ],
  side1Squads: [
    makeSquad('s1_inf_main', 'infantry', 40, 0, -175),
    makeSquad('s1_cav_w', 'cavalry', 25, 195, -165),
    makeSquad('s1_cav_e', 'cavalry', 25, -195, -165),
  ],
  zones: [
    { id: 'tw_square', label: 'Central Market Square', x: 0, z: 0, radius: 30, kind: 'primary', dwellTicks: 40 },
    { id: 'tw_flank_w', label: 'West Town Gate', x: -195, z: 0, radius: 28, kind: 'secondary', dwellTicks: 25 },
    { id: 'tw_flank_e', label: 'East Town Gate', x: 195, z: 0, radius: 28, kind: 'secondary', dwellTicks: 25 },
    { id: 'tw_withdraw_s0', label: 'South Commons', x: 0, z: 225, radius: 36, kind: 'withdrawal_s0' },
    { id: 'tw_withdraw_s1', label: 'North Commons', x: 0, z: -225, radius: 36, kind: 'withdrawal_s1' },
  ],
  primaryObjective: 'defense',
  secondaryObjective: 'rescue',
  victoryPaths: [
    {
      id: 'path_a_defense',
      label: 'Hold Market Square',
      kind: 'primary_objective',
      objectiveType: 'defense',
      description: 'Control the Central Market Square through the decisive window.',
      targetValue: 40,
      bonusScore: 310,
    },
    {
      id: 'path_b_rescue_gates',
      label: 'Open Both Town Gates',
      kind: 'extraction',
      objectiveType: 'rescue',
      description: 'Encircle the blocks and secure both outer town gates to evacuate citizens.',
      targetValue: 2,
      bonusScore: 300,
    },
  ],
  withdrawal: {
    recommendedAtCasualtyRatio: 0.43,
    preservationScoreMax: 330,
    annihilationPenalty: 220,
    orderlyResourceRetention: 0.8,
    routResourceRetention: 0.2,
    side0ZoneId: 'tw_withdraw_s0',
    side1ZoneId: 'tw_withdraw_s1',
  },
};

/**
 * 6. SUPPLY CORRIDOR — Salt Road Run
 * Objectives: escort (primary) & raid (secondary)
 * Large 760x760m rolling corridor where convoys vs flank raiders contest depots.
 */
export const MAP_SUPPLY_CORRIDOR: D49MapSpec = {
  id: 'd49_supply_corridor_salt_road',
  name: 'Salt Road Run',
  archetype: 'supply_corridor',
  symmetry: 'fair_rot180',
  category: 'core_map',
  terrain: {
    layout: 'rotation-v1',
    preset: 'rolling_hills',
    size: 'large',
    seed: 117_060_001,
    hillHeight: 0.85,
    forestDensity: 0.28,
    riverWidth: 0,
    fortificationStrength: 0,
  },
  maxTicks: 1100,
  side0Resources: 550,
  side1Resources: 550,
  side0Squads: [
    makeSquad('s0_esc_lead', 'escort', 40, 0, 210),
    makeSquad('s0_wagon_1', 'wagon', 10, -25, 240),
    makeSquad('s0_wagon_2', 'wagon', 10, 25, 240),
    makeSquad('s0_raider_w', 'raider', 40, -140, 200),
  ],
  side1Squads: [
    makeSquad('s1_esc_lead', 'escort', 40, 0, -210),
    makeSquad('s1_wagon_1', 'wagon', 10, 25, -240),
    makeSquad('s1_wagon_2', 'wagon', 10, -25, -240),
    makeSquad('s1_raider_w', 'raider', 40, 140, -200),
  ],
  corridorRoute: [
    { x: 0, z: 240 },
    { x: 0, z: 80 },
    { x: 0, z: -80 },
    { x: 0, z: -240 },
  ],
  zones: [
    { id: 'sc_depot_mid', label: 'Mid-Road Relay Depot', x: 0, z: 0, radius: 40, kind: 'primary', dwellTicks: 45 },
    { id: 'sc_cache_w', label: 'West Salt Cache', x: -190, z: -40, radius: 32, kind: 'supply_cache', dwellTicks: 25 },
    { id: 'sc_cache_e', label: 'East Salt Cache', x: 190, z: 40, radius: 32, kind: 'supply_cache', dwellTicks: 25 },
    { id: 'sc_withdraw_s0', label: 'South Caravan Depot', x: 0, z: 340, radius: 42, kind: 'withdrawal_s0' },
    { id: 'sc_withdraw_s1', label: 'North Caravan Depot', x: 0, z: -340, radius: 42, kind: 'withdrawal_s1' },
  ],
  primaryObjective: 'escort',
  secondaryObjective: 'raid',
  victoryPaths: [
    {
      id: 'path_a_escort',
      label: 'Escort the Convoy',
      kind: 'primary_objective',
      objectiveType: 'escort',
      description: 'Guide the convoy through the Mid-Road Relay Depot intact.',
      targetValue: 45,
      bonusScore: 360,
    },
    {
      id: 'path_b_raid',
      label: 'Deny Enemy Supply',
      kind: 'resource_denial',
      objectiveType: 'raid',
      description: 'Hit both flanking salt caches to starve the opposing army.',
      targetValue: 2,
      bonusScore: 330,
    },
  ],
  withdrawal: {
    recommendedAtCasualtyRatio: 0.4,
    preservationScoreMax: 380,
    annihilationPenalty: 260,
    orderlyResourceRetention: 0.85,
    routResourceRetention: 0.15,
    side0ZoneId: 'sc_withdraw_s0',
    side1ZoneId: 'sc_withdraw_s1',
  },
};

export const D49_CORE_MAPS: readonly D49MapSpec[] = [
  MAP_OPEN_PLAIN,
  MAP_BROKEN_CROSSING,
  MAP_WOODED_HEIGHTS,
  MAP_NARROW_PASS,
  MAP_TOWN,
  MAP_SUPPLY_CORRIDOR,
];
