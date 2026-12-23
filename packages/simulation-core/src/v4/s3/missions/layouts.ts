import { BattlefieldTerrain } from '@battlelab/terrain';
import type { MissionLayoutSpec, Point2D, SquadSpawnSpec, ZoneSpec } from './types.js';

export function createMissionTerrain(layout: MissionLayoutSpec): BattlefieldTerrain {
  return new BattlefieldTerrain(
    layout.terrain,
    layout.district ?? false,
    layout.expanded ?? false,
    layout.streets,
  );
}

function sq(
  id: string,
  role: SquadSpawnSpec['role'],
  count: number,
  x: number,
  z: number,
  overrides: Partial<Pick<SquadSpawnSpec, 'speed' | 'power' | 'hp' | 'attackRange' | 'sightRange'>> = {},
): SquadSpawnSpec {
  const defaults: Record<
    SquadSpawnSpec['role'],
    { speed: number; power: number; hp: number; attackRange: number; sightRange: number }
  > = {
    scout: { speed: 5.8, power: 0.75, hp: 90, attackRange: 14, sightRange: 88 },
    infantry: { speed: 3.1, power: 1.0, hp: 100, attackRange: 16, sightRange: 72 },
    raider: { speed: 5.5, power: 0.9, hp: 95, attackRange: 15, sightRange: 80 },
    escort: { speed: 3.0, power: 1.0, hp: 105, attackRange: 18, sightRange: 74 },
    wagon: { speed: 2.3, power: 0.0, hp: 180, attackRange: 0, sightRange: 55 },
    carrier: { speed: 4.1, power: 0.65, hp: 110, attackRange: 14, sightRange: 78 },
    guard: { speed: 3.0, power: 1.05, hp: 105, attackRange: 18, sightRange: 74 },
  };
  const d = defaults[role];
  return { id, role, count, x, z, ...d, ...overrides };
}

function rotPt(p: Point2D): Point2D {
  return { x: p.x === 0 ? 0 : -p.x, z: p.z === 0 ? 0 : -p.z };
}

function rotZone(z: ZoneSpec): ZoneSpec {
  const p = rotPt(z);
  return { ...z, x: p.x, z: p.z };
}

function rotSquad(s: SquadSpawnSpec): SquadSpawnSpec {
  const p = rotPt(s);
  return { ...s, x: p.x, z: p.z };
}

/**
 * 180-degree rotation of the entire layout (spawns, zones, convoy waypoints,
 * crossing direction). Terrain remains identical if `layout: 'rotation-v1'`.
 */
export function buildRot180Layout(layout: MissionLayoutSpec): MissionLayoutSpec {
  return {
    ...layout,
    id: `${layout.id}__rot180`,
    attackerSquads: layout.attackerSquads.map(rotSquad),
    defenderSquads: layout.defenderSquads.map(rotSquad),
    zones: layout.zones.map(rotZone),
    extractionZone: layout.extractionZone ? rotZone(layout.extractionZone) : undefined,
    convoyRoute: layout.convoyRoute?.map(rotPt),
    crossingLineZ:
      layout.crossingLineZ !== undefined
        ? layout.crossingLineZ === 0
          ? 0
          : -layout.crossingLineZ
        : undefined,
    crossingDirection:
      layout.crossingDirection === 'south_to_north'
        ? 'north_to_south'
        : layout.crossingDirection === 'north_to_south'
          ? 'south_to_north'
          : undefined,
  };
}

/**
 * Swaps Side 0 and Side 1 starting coordinates while preserving army identities
 * (tests side-swap invariance on symmetric maps).
 */
export function buildSwapSideLayout(layout: MissionLayoutSpec): MissionLayoutSpec {
  const swappedAttackers = layout.attackerSquads.map((s, i) => {
    const partner = layout.defenderSquads[i % layout.defenderSquads.length];
    return { ...s, x: partner.x, z: partner.z };
  });
  const swappedDefenders = layout.defenderSquads.map((s, i) => {
    const partner = layout.attackerSquads[i % layout.attackerSquads.length];
    return { ...s, x: partner.x, z: partner.z };
  });
  return {
    ...layout,
    id: `${layout.id}__swapside`,
    attackerSquads: swappedAttackers,
    defenderSquads: swappedDefenders,
  };
}

/**
 * Swaps attacker/defender roles (the former defenders now occupy the attacker
 * squad slots and execute the active mission).
 */
export function buildSwapRoleLayout(layout: MissionLayoutSpec): MissionLayoutSpec {
  return {
    ...layout,
    id: `${layout.id}__swaprole`,
    attackerSquads: layout.defenderSquads.map((s) => ({ ...s, id: `role_${s.id}` })),
    defenderSquads: layout.attackerSquads.map((s) => ({ ...s, id: `role_${s.id}` })),
  };
}

export const S3_MISSION_LAYOUTS: ReadonlyArray<MissionLayoutSpec> = [
  // ── 1. NIGHT RECONNAISSANCE (3 layouts, incl. 40v250) ─────────────────────
  {
    id: 's3_recon_wooded_valley',
    name: 'Night Recon — Wooded Valley',
    objective: 'night_reconnaissance',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'forested_valley',
      size: 'medium',
      seed: 99010100,
      hillHeight: 0.35,
      forestDensity: 0.5,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    maxTicks: 1500,
    visibilityMultiplier: 0.45,
    attackerSquads: [
      sq('att_scout_w', 'scout', 20, -145, 165),
      sq('att_scout_e', 'scout', 20, 145, 165),
    ],
    defenderSquads: [
      sq('def_center_1', 'guard', 60, -25, -10),
      sq('def_center_2', 'guard', 60, 25, -10),
    ],
    zones: [
      { id: 'beacon_w', label: 'West Ridge Beacon', x: -165, z: -75, radius: 34, dwellTicks: 40 },
      { id: 'beacon_e', label: 'East Timber Beacon', x: 165, z: -75, radius: 34, dwellTicks: 40 },
    ],
    extractionZone: { id: 'recon_extract', label: 'South Extract', x: 0, z: 185, radius: 40 },
    targetQuorum: 2,
    minAttackerSurvivors: 8,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_recon_rolling_ridge',
    name: 'Night Recon — Rolling Ridge',
    objective: 'night_reconnaissance',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'rolling_hills',
      size: 'large',
      seed: 99010200,
      hillHeight: 0.42,
      forestDensity: 0.25,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    maxTicks: 1800,
    visibilityMultiplier: 0.48,
    attackerSquads: [
      sq('att_scout_w', 'scout', 25, -210, 230),
      sq('att_scout_e', 'scout', 25, 210, 230),
    ],
    defenderSquads: [
      sq('def_garrison_w', 'guard', 75, -40, 0),
      sq('def_garrison_e', 'guard', 75, 40, 0),
    ],
    zones: [
      { id: 'beacon_nw', label: 'NW Cairn', x: -230, z: -120, radius: 38, dwellTicks: 45 },
      { id: 'beacon_ne', label: 'NE Cairn', x: 230, z: -120, radius: 38, dwellTicks: 45 },
    ],
    extractionZone: { id: 'recon_extract_ridge', label: 'Ridge Extract', x: 0, z: 250, radius: 45 },
    targetQuorum: 2,
    minAttackerSurvivors: 10,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_recon_40v250_forest',
    name: 'Night Recon — 40 vs 250 Forest Watch',
    objective: 'night_reconnaissance',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'forested_valley',
      size: 'large',
      seed: 99010300,
      hillHeight: 0.35,
      forestDensity: 0.55,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    maxTicks: 1900,
    visibilityMultiplier: 0.4,
    attackerSquads: [
      sq('att_scout_w', 'scout', 20, -240, 250),
      sq('att_scout_e', 'scout', 20, 240, 250),
    ],
    defenderSquads: [
      sq('def_camp_1', 'infantry', 125, -35, -15),
      sq('def_camp_2', 'infantry', 125, 35, -15),
    ],
    zones: [
      { id: 'beacon_far_w', label: 'West Watch Lantern', x: -260, z: -130, radius: 40, dwellTicks: 35 },
      { id: 'beacon_far_e', label: 'East Watch Lantern', x: 260, z: -130, radius: 40, dwellTicks: 35 },
    ],
    extractionZone: { id: 'extract_40v250', label: 'South Timberline', x: 0, z: 270, radius: 48 },
    targetQuorum: 2,
    minAttackerSurvivors: 8,
    forceRatioTag: '40v250',
  },

  // ── 2. BREAKOUT (2 layouts) ───────────────────────────────────────────────
  {
    id: 's3_breakout_fort_ring',
    name: 'Breakout — Fortress Perimeter',
    objective: 'breakout',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'hilltop_fortress',
      size: 'medium',
      seed: 99020100,
      hillHeight: 0.3,
      forestDensity: 0.15,
      riverWidth: 0,
      fortificationStrength: 0.4,
    },
    maxTicks: 1600,
    visibilityMultiplier: 0.85,
    attackerSquads: [
      sq('att_pocket_1', 'raider', 35, -15, 70),
      sq('att_pocket_2', 'raider', 35, 15, 70),
    ],
    defenderSquads: [
      sq('def_ring_c', 'infantry', 60, 0, -5),
      sq('def_ring_s', 'guard', 40, 0, 145),
    ],
    zones: [
      { id: 'exit_west', label: 'West Causeway Exit', x: -190, z: 165, radius: 38 },
      { id: 'exit_east', label: 'East Orchard Exit', x: 190, z: 165, radius: 38 },
    ],
    targetQuorum: 30,
    minAttackerSurvivors: 15,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_breakout_river_pocket',
    name: 'Breakout — River Pocket',
    objective: 'breakout',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'river_crossing',
      size: 'large',
      seed: 99020200,
      hillHeight: 0.22,
      forestDensity: 0.2,
      riverWidth: 0.35,
      fortificationStrength: 0,
    },
    maxTicks: 1700,
    visibilityMultiplier: 0.9,
    attackerSquads: [
      sq('att_pocket_w', 'raider', 35, -35, 130),
      sq('att_pocket_e', 'raider', 35, 35, 130),
    ],
    defenderSquads: [
      sq('def_north_block', 'infantry', 65, 0, 20),
      sq('def_south_block', 'guard', 45, 0, 225),
    ],
    zones: [
      { id: 'exit_sw', label: 'SW Ford Road', x: -245, z: 235, radius: 42 },
      { id: 'exit_se', label: 'SE Meadow Gate', x: 245, z: 235, radius: 42 },
    ],
    targetQuorum: 30,
    minAttackerSurvivors: 15,
    forceRatioTag: 'matched',
  },

  // ── 3. RECOVERY UNDER PURSUIT (2 layouts, 1 fair_rot180) ──────────────────
  {
    id: 's3_recovery_valley_pass',
    name: 'Recovery Under Pursuit — Valley Pass',
    objective: 'recovery_under_pursuit',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'forested_valley',
      size: 'large',
      seed: 99030100,
      hillHeight: 0.3,
      forestDensity: 0.35,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    maxTicks: 1800,
    visibilityMultiplier: 0.9,
    attackerSquads: [
      sq('att_carrier', 'carrier', 25, -180, -40),
      sq('att_screen', 'raider', 25, -120, -10),
    ],
    defenderSquads: [
      sq('def_pursuer_1', 'infantry', 55, 130, 0),
      sq('def_pursuer_2', 'infantry', 55, 170, 50),
    ],
    zones: [{ id: 'asset_cache', label: 'Stranded Ledger Cache', x: -210, z: -135, radius: 36 }],
    extractionZone: { id: 'recovery_home', label: 'South Sanctuary', x: -165, z: 250, radius: 44 },
    targetQuorum: 1,
    minAttackerSurvivors: 8,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_recovery_steppe_run',
    name: 'Recovery Under Pursuit — Steppe Run',
    objective: 'recovery_under_pursuit',
    symmetry: 'fair_rot180',
    terrain: {
      preset: 'open_plains',
      size: 'large',
      seed: 99030200,
      hillHeight: 0.12,
      forestDensity: 0,
      riverWidth: 0,
      fortificationStrength: 0,
      layout: 'rotation-v1',
    },
    maxTicks: 1800,
    visibilityMultiplier: 1.0,
    attackerSquads: [
      sq('att_carrier_s', 'carrier', 30, -140, 140),
      sq('att_escort_s', 'raider', 30, 140, 140),
    ],
    defenderSquads: [
      sq('def_pursuer_n1', 'raider', 30, 140, -140),
      sq('def_pursuer_n2', 'carrier', 30, -140, -140),
    ],
    zones: [{ id: 'steppe_cache', label: 'Central Relic', x: -175, z: 0, radius: 36 }],
    extractionZone: { id: 'steppe_extract', label: 'East Depot', x: 175, z: 0, radius: 45 },
    targetQuorum: 1,
    minAttackerSurvivors: 10,
    forceRatioTag: 'matched',
  },

  // ── 4. DENIAL OF MOVING SUPPLIES (3 layouts, incl. 40v1000) ───────────────
  {
    id: 's3_supply_river_convoy',
    name: 'Supply Denial — River Convoy',
    objective: 'denial_of_moving_supplies',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'river_crossing',
      size: 'large',
      seed: 99040100,
      hillHeight: 0.2,
      forestDensity: 0.25,
      riverWidth: 0.35,
      fortificationStrength: 0,
    },
    maxTicks: 1900,
    visibilityMultiplier: 0.9,
    attackerSquads: [
      sq('att_raider_w', 'raider', 28, -210, 145),
      sq('att_raider_e', 'raider', 28, 210, 145),
    ],
    defenderSquads: [
      sq('def_wagon_1', 'wagon', 1, -240, -125),
      sq('def_wagon_2', 'wagon', 1, -280, -125),
      sq('def_wagon_3', 'wagon', 1, -320, -125),
      sq('def_escort_1', 'escort', 55, -240, -90),
      sq('def_escort_2', 'escort', 55, -280, -160),
    ],
    zones: [{ id: 'supply_depot', label: 'East Supply Depot', x: 250, z: -125, radius: 40 }],
    convoyRoute: [
      { x: -240, z: -125 },
      { x: -60, z: -125 },
      { x: 110, z: -125 },
      { x: 250, z: -125 },
    ],
    targetQuorum: 2,
    minAttackerSurvivors: 8,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_supply_plains_caravan',
    name: 'Supply Denial — Plains Caravan',
    objective: 'denial_of_moving_supplies',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'open_plains',
      size: 'medium',
      seed: 99040200,
      hillHeight: 0.1,
      forestDensity: 0,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    maxTicks: 1600,
    visibilityMultiplier: 1.0,
    attackerSquads: [
      sq('att_raider_1', 'raider', 24, -140, 145),
      sq('att_raider_2', 'raider', 24, 140, 145),
    ],
    defenderSquads: [
      sq('def_wagon_1', 'wagon', 1, -180, -95),
      sq('def_wagon_2', 'wagon', 1, -210, -95),
      sq('def_wagon_3', 'wagon', 1, -225, -110),
      sq('def_escort_1', 'escort', 45, -165, -70),
    ],
    zones: [{ id: 'plains_depot', label: 'East Granary', x: 185, z: -95, radius: 36 }],
    convoyRoute: [
      { x: -180, z: -95 },
      { x: 0, z: -95 },
      { x: 185, z: -95 },
    ],
    targetQuorum: 2,
    minAttackerSurvivors: 6,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_supply_40v1000_ambush',
    name: 'Supply Denial — 40 vs 1000 Flank Raid',
    objective: 'denial_of_moving_supplies',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'forested_valley',
      size: 'large',
      seed: 99040300,
      hillHeight: 0.35,
      forestDensity: 0.5,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    maxTicks: 1900,
    visibilityMultiplier: 0.5,
    attackerSquads: [
      sq('att_raider_w', 'raider', 20, -210, -220, { power: 1.0, speed: 6.2 }),
      sq('att_raider_e', 'raider', 20, -130, -220, { power: 1.0, speed: 6.2 }),
    ],
    defenderSquads: [
      sq('def_wagon_1', 'wagon', 1, -260, -130),
      sq('def_wagon_2', 'wagon', 1, -295, -130),
      sq('def_wagon_3', 'wagon', 1, -330, -130),
      sq('def_main_army_1', 'infantry', 500, -40, 140),
      sq('def_main_army_2', 'infantry', 500, 40, 140),
    ],
    zones: [{ id: 'depot_40v1000', label: 'East Camp Depot', x: 265, z: -130, radius: 42 }],
    convoyRoute: [
      { x: -260, z: -130 },
      { x: -40, z: -130 },
      { x: 140, z: -130 },
      { x: 265, z: -130 },
    ],
    targetQuorum: 2,
    minAttackerSurvivors: 5,
    forceRatioTag: '40v1000',
  },

  // ── 5. SIGNAL RELAY CHAIN (2 fair_rot180 layouts) ─────────────────────────
  {
    id: 's3_relay_hills_network',
    name: 'Signal Relay — Hills Network',
    objective: 'signal_relay_chain',
    symmetry: 'fair_rot180',
    terrain: {
      preset: 'rolling_hills',
      size: 'medium',
      seed: 99050100,
      hillHeight: 0.35,
      forestDensity: 0.15,
      riverWidth: 0,
      fortificationStrength: 0,
      layout: 'rotation-v1',
    },
    maxTicks: 1800,
    visibilityMultiplier: 0.85,
    attackerSquads: [
      sq('att_signal_w', 'scout', 25, -130, 145),
      sq('att_signal_e', 'scout', 25, 130, 145),
    ],
    defenderSquads: [
      sq('def_signal_e', 'scout', 25, 130, -145),
      sq('def_signal_w', 'scout', 25, -130, -145),
    ],
    zones: [
      { id: 'relay_a', label: 'Relay Alpha', x: -145, z: 45, radius: 34, dwellTicks: 25, order: 0 },
      { id: 'relay_b', label: 'Relay Beta', x: 145, z: 0, radius: 34, dwellTicks: 25, order: 1 },
      { id: 'relay_c', label: 'Relay Gamma', x: -120, z: -115, radius: 34, dwellTicks: 25, order: 2 },
    ],
    targetQuorum: 3,
    minAttackerSurvivors: 8,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_relay_valley_beacons',
    name: 'Signal Relay — Valley Beacons',
    objective: 'signal_relay_chain',
    symmetry: 'fair_rot180',
    terrain: {
      preset: 'forested_valley',
      size: 'medium',
      seed: 99050200,
      hillHeight: 0.3,
      forestDensity: 0.35,
      riverWidth: 0,
      fortificationStrength: 0,
      layout: 'rotation-v1',
    },
    maxTicks: 1800,
    visibilityMultiplier: 0.75,
    attackerSquads: [
      sq('att_val_w', 'scout', 25, -140, 155),
      sq('att_val_e', 'scout', 25, 140, 155),
    ],
    defenderSquads: [
      sq('def_val_e', 'scout', 25, 140, -155),
      sq('def_val_w', 'scout', 25, -140, -155),
    ],
    zones: [
      { id: 'vrelay_a', label: 'South Grove Relay', x: 145, z: 55, radius: 34, dwellTicks: 25, order: 0 },
      { id: 'vrelay_b', label: 'West Hollow Relay', x: -145, z: -25, radius: 34, dwellTicks: 25, order: 1 },
      { id: 'vrelay_c', label: 'North Ridge Relay', x: 120, z: -125, radius: 34, dwellTicks: 25, order: 2 },
    ],
    targetQuorum: 3,
    minAttackerSurvivors: 8,
    forceRatioTag: 'matched',
  },

  // ── 6. DELAY AT THE CROSSING (2 layouts, 1 fair_rot180) ───────────────────
  {
    id: 's3_delay_bridge_watch',
    name: 'Delay at the Crossing — Bridge Watch',
    objective: 'hold_the_crossing_delay',
    symmetry: 'asymmetric',
    terrain: {
      preset: 'river_crossing',
      size: 'medium',
      seed: 99060100,
      hillHeight: 0.2,
      forestDensity: 0.2,
      riverWidth: 0.35,
      fortificationStrength: 0,
    },
    maxTicks: 1600,
    visibilityMultiplier: 0.95,
    attackerSquads: [
      sq('att_vanguard_w', 'raider', 35, -140, 130),
      sq('att_vanguard_e', 'raider', 35, 140, 130),
    ],
    defenderSquads: [
      sq('def_bridge_guard', 'guard', 60, 0, -90),
      sq('def_reserve', 'infantry', 50, 0, -155),
    ],
    zones: [
      { id: 'ford_w', label: 'West Ford Approach', x: -95, z: -105, radius: 42 },
      { id: 'ford_e', label: 'East Ford Approach', x: 95, z: -105, radius: 42 },
    ],
    crossingLineZ: -85,
    crossingDirection: 'south_to_north',
    targetQuorum: 28,
    minAttackerSurvivors: 15,
    forceRatioTag: 'matched',
  },
  {
    id: 's3_delay_high_ridge',
    name: 'Delay at the Crossing — High Ridge Pass',
    objective: 'hold_the_crossing_delay',
    symmetry: 'fair_rot180',
    terrain: {
      preset: 'rolling_hills',
      size: 'large',
      seed: 99060200,
      hillHeight: 0.4,
      forestDensity: 0.2,
      riverWidth: 0,
      fortificationStrength: 0,
      layout: 'rotation-v1',
    },
    maxTicks: 1600,
    visibilityMultiplier: 0.95,
    attackerSquads: [
      sq('att_pass_w', 'raider', 40, -195, 185),
      sq('att_pass_e', 'raider', 40, 195, 185),
    ],
    defenderSquads: [
      sq('def_pass_e', 'raider', 40, 195, -185),
      sq('def_pass_w', 'raider', 40, -195, -185),
    ],
    zones: [
      { id: 'ridge_west', label: 'West Crest Pass', x: -185, z: 0, radius: 48 },
      { id: 'ridge_east', label: 'East Crest Pass', x: 185, z: 0, radius: 48 },
    ],
    crossingLineZ: 0,
    crossingDirection: 'south_to_north',
    targetQuorum: 30,
    minAttackerSurvivors: 15,
    forceRatioTag: 'matched',
  },
];

export const S3_LAYOUT_BY_ID: Readonly<Record<string, MissionLayoutSpec>> = Object.fromEntries(
  S3_MISSION_LAYOUTS.map((l) => [l.id, l]),
);
