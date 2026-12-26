import type {
  EngagementId,
  EngagementSpec,
  SupplyRouteSpec,
  TheaterSectorId,
  TheaterSectorSpec,
} from './types.js';

/**
 * One shared theater map: Ashford Valley (1200 x 900 coordinate frame).
 * Every engagement in the season takes place at a sector on this map and
 * mutates persistent territory, bridge, supply-route, and intel state.
 */
export const ASHFORD_SECTORS: readonly TheaterSectorSpec[] = [
  {
    id: 'home_depot',
    label: 'Ashford Home Depot',
    x: -420,
    z: -400,
    supplyValue: 1.0,
    defenseBonus: 0.15,
    initialControl: 'friendly',
    adjacent: ['west_woods', 'old_mill'],
  },
  {
    id: 'west_woods',
    label: 'West Timber Approaches',
    x: -280,
    z: -320,
    supplyValue: 0.5,
    defenseBonus: 0.12,
    initialControl: 'contested',
    adjacent: ['home_depot', 'west_ford', 'central_bridge'],
  },
  {
    id: 'old_mill',
    label: 'Old Mill Supply Hub',
    x: -360,
    z: -160,
    supplyValue: 0.85,
    defenseBonus: 0.18,
    initialControl: 'friendly',
    adjacent: ['home_depot', 'west_ford', 'west_causeway'],
  },
  {
    id: 'west_ford',
    label: 'West Shallow Ford',
    x: -220,
    z: -160,
    supplyValue: 0.45,
    defenseBonus: 0.06,
    initialControl: 'contested',
    adjacent: ['west_woods', 'old_mill', 'north_ridge', 'west_causeway'],
  },
  {
    id: 'central_bridge',
    label: 'Central Stone Bridge',
    x: 0,
    z: -180,
    supplyValue: 0.75,
    defenseBonus: 0.12,
    initialControl: 'enemy',
    adjacent: ['west_woods', 'market_town', 'north_ridge'],
  },
  {
    id: 'market_town',
    label: 'Ashford Market Town',
    x: 80,
    z: -40,
    supplyValue: 0.8,
    defenseBonus: 0.1,
    initialControl: 'enemy',
    adjacent: ['central_bridge', 'north_ridge', 'east_depot'],
  },
  {
    id: 'north_ridge',
    label: 'Northern Watch Ridge',
    x: -60,
    z: 80,
    supplyValue: 0.6,
    defenseBonus: 0.2,
    initialControl: 'enemy',
    adjacent: ['west_ford', 'central_bridge', 'market_town', 'west_causeway', 'east_depot', 'rail_cut'],
  },
  {
    id: 'west_causeway',
    label: 'West Causeway',
    x: -260,
    z: 140,
    supplyValue: 0.5,
    defenseBonus: 0.08,
    initialControl: 'enemy',
    adjacent: ['old_mill', 'west_ford', 'north_ridge', 'rail_cut'],
  },
  {
    id: 'east_depot',
    label: 'East Supply Depot',
    x: 260,
    z: 140,
    supplyValue: 0.9,
    defenseBonus: 0.12,
    initialControl: 'enemy',
    adjacent: ['market_town', 'north_ridge', 'rail_cut'],
  },
  {
    id: 'rail_cut',
    label: 'Contested Rail Cut',
    x: 40,
    z: 260,
    supplyValue: 0.7,
    defenseBonus: 0.14,
    initialControl: 'enemy',
    adjacent: ['west_causeway', 'north_ridge', 'east_depot', 'citadel_gate'],
  },
  {
    id: 'citadel_gate',
    label: 'Ashford Citadel Gate',
    x: -20,
    z: 340,
    supplyValue: 0.65,
    defenseBonus: 0.18,
    initialControl: 'enemy',
    adjacent: ['rail_cut', 'citadel_crest'],
  },
  {
    id: 'citadel_crest',
    label: 'Ashford Citadel Crest',
    x: 0,
    z: 400,
    supplyValue: 1.0,
    defenseBonus: 0.22,
    initialControl: 'enemy',
    adjacent: ['citadel_gate'],
  },
];

export const ASHFORD_SUPPLY_ROUTES: readonly SupplyRouteSpec[] = [
  {
    id: 'route_bridge_main',
    label: 'Central Bridge Main Supply Line',
    from: 'home_depot',
    to: 'north_ridge',
    via: ['west_woods', 'central_bridge', 'market_town'],
    capacity: 1.0,
    requiresBridge: true,
  },
  {
    id: 'route_west_ford',
    label: 'Old Mill & West Ford Bypass',
    from: 'home_depot',
    to: 'north_ridge',
    via: ['old_mill', 'west_ford'],
    capacity: 0.78,
    requiresBridge: false,
  },
  {
    id: 'route_forward_rail',
    label: 'Forward Rail & Citadel Line',
    from: 'north_ridge',
    to: 'citadel_gate',
    via: ['rail_cut'],
    capacity: 0.85,
    requiresBridge: false,
  },
];

/**
 * 12 named engagements spanning 8 campaign days on the single Ashford Valley map.
 * Expands the original 4 linked missions (scout -> crossing -> pursuit -> finale)
 * into a branching season with TWO plausible paths back from defeat:
 *   1. `eng-3-fallback-woods` (Rearguard in Timber Draw — rest/morale recovery)
 *   2. `eng-3-rally-mill` (Old Mill Depot Stand — supply/ammo/officer recovery)
 */
export const SEASON_ENGAGEMENTS: readonly EngagementSpec[] = [
  {
    id: 'eng-1-dusk-recon',
    day: 1,
    label: 'Dusk Recon of Ashford Approaches',
    sectorId: 'west_woods',
    theaterTemplate: 'v4_wooded_ridge_hidden',
    variant: 'fair',
    routeTag: 'west_hidden_draw',
    description:
      'Screen the western timber approaches before nightfall, map crossing defenses, and open the season campaign.',
    restRecovery: 0.04,
    baseResupplyRatio: 0.14,
    fatigueDelta: 0.12,
    grantsSightingTag: 'crossing_recon',
    requirements: {},
    nextOnWin: ['eng-2-stone-bridge', 'eng-2-west-ford'],
    nextOnDefeat: ['eng-3-fallback-woods', 'eng-3-rally-mill'],
  },
  {
    id: 'eng-2-stone-bridge',
    day: 2,
    label: 'Storm the Central Stone Bridge',
    sectorId: 'central_bridge',
    theaterTemplate: 'v4_river_valley',
    variant: 'assault',
    routeTag: 'central_bridge',
    description:
      'Direct assault across the main stone span. High tempo and shorter supply line, but vulnerable to bridge damage.',
    restRecovery: 0.02,
    baseResupplyRatio: 0.12,
    fatigueDelta: 0.22,
    commitmentCostTroops: 24,
    commitmentSectorId: 'central_bridge',
    commitmentDurationDays: 2,
    grantsSightingTag: 'town_garrison_intel',
    bridgeImpactOnCostlyWin: 'damaged',
    bridgeImpactOnDefeat: 'destroyed',
    requirements: {
      minAliveRatio: 0.5,
      requiresBridgeIntact: true,
    },
    nextOnWin: ['eng-3-market-square'],
    nextOnDefeat: ['eng-3-fallback-woods', 'eng-3-rally-mill'],
  },
  {
    id: 'eng-2-west-ford',
    day: 2,
    label: 'Secure the West Shallow Ford',
    sectorId: 'west_ford',
    theaterTemplate: 'v4_river_valley',
    variant: 'fair',
    routeTag: 'west_ford',
    description:
      'Wider crossing over the western ford. Preserves the stone bridge and keeps the Old Mill supply route open.',
    restRecovery: 0.06,
    baseResupplyRatio: 0.18,
    fatigueDelta: 0.16,
    grantsSightingTag: 'ridge_flank_intel',
    bridgeImpactOnCostlyWin: 'intact',
    bridgeImpactOnDefeat: 'damaged',
    requirements: {
      minAliveRatio: 0.35,
    },
    nextOnWin: ['eng-3-market-square', 'eng-4-north-ridge'],
    nextOnDefeat: ['eng-3-fallback-woods', 'eng-3-rally-mill'],
  },
  {
    id: 'eng-3-market-square',
    day: 3,
    label: 'Clear Ashford Market Town',
    sectorId: 'market_town',
    theaterTemplate: 'v4_compact_town',
    variant: 'assault',
    routeTag: 'central_street_grid',
    description:
      'Drive enemy rear detachments out of the masonry market grid to claim a forward supply base.',
    restRecovery: 0.04,
    baseResupplyRatio: 0.22,
    fatigueDelta: 0.18,
    grantsSightingTag: 'east_depot_intel',
    requirements: {
      minAliveRatio: 0.3,
    },
    nextOnWin: ['eng-4-north-ridge'],
    nextOnDefeat: ['eng-3-fallback-woods', 'eng-3-rally-mill'],
  },
  {
    id: 'eng-3-fallback-woods',
    day: 3,
    label: 'Rearguard in Timber Draw',
    sectorId: 'west_woods',
    theaterTemplate: 'v4_wooded_ridge_hidden',
    variant: 'evacuation',
    routeTag: 'timber_rearguard',
    description:
      'Recovery Path A: Break contact into wooded cover, rest exhausted formations, and stabilize morale before re-entering the valley.',
    isRecoveryPath: 'rearguard_woods',
    restRecovery: 0.28,
    baseResupplyRatio: 0.12,
    fatigueDelta: 0.06,
    grantsSightingTag: 'west_flank_recovery',
    requirements: {},
    nextOnWin: ['eng-4-north-ridge'],
    nextOnDefeat: ['eng-3-rally-mill', 'eng-4-north-ridge'],
  },
  {
    id: 'eng-3-rally-mill',
    day: 3,
    label: 'Old Mill Depot Stand',
    sectorId: 'old_mill',
    theaterTemplate: 'v4_compact_town',
    variant: 'fair',
    routeTag: 'old_mill_rally',
    description:
      'Recovery Path B: Hold the Old Mill supply hub to restore ammo throughput, bring wounded officers back on duty, and regroup.',
    isRecoveryPath: 'rally_mill',
    restRecovery: 0.14,
    baseResupplyRatio: 0.34,
    fatigueDelta: 0.12,
    grantsSightingTag: 'supply_hub_secured',
    requirements: {},
    nextOnWin: ['eng-4-north-ridge'],
    nextOnDefeat: ['eng-4-north-ridge'],
  },
  {
    id: 'eng-4-north-ridge',
    day: 4,
    label: 'Hold Northern Watch Ridge',
    sectorId: 'north_ridge',
    theaterTemplate: 'v3_contested_ridge',
    variant: 'fair',
    routeTag: 'north_ridge_pivot',
    description:
      'Mid-season pivot controlling both lateral supply lines into the upper valley. Key strategic fork for Days 5–8.',
    restRecovery: 0.06,
    baseResupplyRatio: 0.18,
    fatigueDelta: 0.16,
    commitmentCostTroops: 20,
    commitmentSectorId: 'north_ridge',
    commitmentDurationDays: 2,
    grantsSightingTag: 'upper_valley_intel',
    requirements: {},
    nextOnWin: ['eng-5-east-depot', 'eng-5-west-flank'],
    nextOnDefeat: ['eng-5-west-flank'],
  },
  {
    id: 'eng-5-east-depot',
    day: 5,
    label: 'Interdict East Supply Depot',
    sectorId: 'east_depot',
    theaterTemplate: 'v4_compact_town',
    variant: 'assault',
    routeTag: 'east_depot_raid',
    description:
      'Seize enemy ammunition dumps in the eastern valley. High reward for late-season resupply, steeper fatigue cost.',
    restRecovery: 0.02,
    baseResupplyRatio: 0.32,
    fatigueDelta: 0.2,
    grantsSightingTag: 'rail_cut_east_intel',
    requirements: {
      minAliveRatio: 0.3,
    },
    nextOnWin: ['eng-6-rail-cut'],
    nextOnDefeat: ['eng-6-rail-cut'],
  },
  {
    id: 'eng-5-west-flank',
    day: 5,
    label: 'Turn the West Causeway',
    sectorId: 'west_causeway',
    theaterTemplate: 'v4_wooded_ridge_hidden',
    variant: 'fair',
    routeTag: 'west_causeway_flank',
    description:
      'Methodical flanking march along the western causeway. Keeps units fresher and avoids direct depot counterfire.',
    restRecovery: 0.1,
    baseResupplyRatio: 0.16,
    fatigueDelta: 0.11,
    grantsSightingTag: 'rail_cut_west_intel',
    requirements: {},
    nextOnWin: ['eng-6-rail-cut'],
    nextOnDefeat: ['eng-6-rail-cut'],
  },
  {
    id: 'eng-6-rail-cut',
    day: 6,
    label: 'Contested Rail Cut',
    sectorId: 'rail_cut',
    theaterTemplate: 'v4_river_valley',
    variant: 'fair',
    routeTag: 'rail_cut_corridor',
    description:
      'Clear the fortified rail embankment that links the mid-valley supply base to the citadel approach.',
    restRecovery: 0.06,
    baseResupplyRatio: 0.2,
    fatigueDelta: 0.16,
    grantsSightingTag: 'citadel_gate_intel',
    requirements: {},
    nextOnWin: ['eng-7-citadel-approach'],
    nextOnDefeat: ['eng-7-citadel-approach'],
  },
  {
    id: 'eng-7-citadel-approach',
    day: 7,
    label: 'Approach to Ashford Citadel',
    sectorId: 'citadel_gate',
    theaterTemplate: 'v4_compact_town',
    variant: 'assault',
    routeTag: 'citadel_gate_approach',
    description:
      'Break through the outer gateworks to position the remaining exhausted formations for the decisive crest battle.',
    restRecovery: 0.08,
    baseResupplyRatio: 0.18,
    fatigueDelta: 0.17,
    grantsSightingTag: 'citadel_crest_intel',
    requirements: {},
    nextOnWin: ['eng-8-decisive-finale'],
    nextOnDefeat: ['eng-8-decisive-finale'],
  },
  {
    id: 'eng-8-decisive-finale',
    day: 8,
    label: 'Ashford Citadel Decisive Battle',
    sectorId: 'citadel_crest',
    theaterTemplate: 'v3_contested_ridge',
    variant: 'assault',
    routeTag: 'citadel_crest_finale',
    description:
      'Final battle for control of the Ashford Valley theater. Winner decides the entire season campaign.',
    isFinale: true,
    restRecovery: 0.0,
    baseResupplyRatio: 0.16,
    fatigueDelta: 0.2,
    requirements: {},
    nextOnWin: [],
    nextOnDefeat: [],
  },
];

export const SECTOR_BY_ID: Readonly<Record<TheaterSectorId, TheaterSectorSpec>> = Object.fromEntries(
  ASHFORD_SECTORS.map((s) => [s.id, s]),
) as Record<TheaterSectorId, TheaterSectorSpec>;

export const ENGAGEMENT_BY_ID: Readonly<Record<EngagementId, EngagementSpec>> = Object.fromEntries(
  SEASON_ENGAGEMENTS.map((e) => [e.id, e]),
) as Record<EngagementId, EngagementSpec>;

export function getSectorSpec(id: TheaterSectorId): TheaterSectorSpec {
  const spec = SECTOR_BY_ID[id];
  if (!spec) throw new Error(`Unknown theater sector: ${id}`);
  return spec;
}

export function getEngagementSpec(id: EngagementId): EngagementSpec {
  const spec = ENGAGEMENT_BY_ID[id];
  if (!spec) throw new Error(`Unknown season engagement: ${id}`);
  return spec;
}

export function getInitialTerritory(): Record<TheaterSectorId, 'friendly' | 'enemy' | 'contested'> {
  const out = {} as Record<TheaterSectorId, 'friendly' | 'enemy' | 'contested'>;
  for (const s of ASHFORD_SECTORS) {
    out[s.id] = s.initialControl;
  }
  return out;
}
