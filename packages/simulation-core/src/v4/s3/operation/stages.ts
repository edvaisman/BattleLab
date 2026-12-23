import type { OperationOptionSpec, OperationStageId, OperationStageSpec } from './types.js';

export const OPERATION_STAGES: readonly OperationStageSpec[] = [
  {
    id: 'stage-1-scout-dusk',
    order: 1,
    title: 'Scout Two Routes at Dusk',
    summary:
      'Reconnoiter the approaches before nightfall to gather intelligence on river crossings, enemy screens, and ambush risk.',
    options: [
      {
        id: 'scout-west-draw',
        stageId: 'stage-1-scout-dusk',
        label: 'Scout the West Wooded Draw',
        theater: 'v4_wooded_ridge_hidden',
        variant: 'fair',
        routeTag: 'west_hidden_draw',
        description:
          'Advance through wooded flanking cover at dusk. Slower march, lower exposure, reveals western crossing routes.',
        travelMinutes: 18,
        restRecovery: 0.05,
        resupplyRatio: 0.1,
        requirements: {},
        nextStageId: 'stage-2-crossing',
        grantsScoutRoute: 'west_ford_recon',
        bridgeImpactOnCleanWin: 'intact',
        bridgeImpactOnCostlyWin: 'damaged',
        objectives: [
          { id: 'west_draw', label: 'West Draw Overlook', x: -110, z: -20, radius: 56, friendlyValue: 1.0, enemyValue: 0.7 },
          { id: 'ridge_road', label: 'Ridge Road Watch', x: 0, z: 0, radius: 52, friendlyValue: 0.6, enemyValue: 0.9 },
          { id: 'east_screen', label: 'East Timber Screen', x: 110, z: 10, radius: 50, friendlyValue: 0.4, enemyValue: 0.5 },
        ],
      },
      {
        id: 'scout-ridge-road',
        stageId: 'stage-1-scout-dusk',
        label: 'Push the Central Ridge Road',
        theater: 'v4_wooded_ridge_hidden',
        variant: 'assault',
        routeTag: 'central_ridge_road',
        description:
          'Probe straight down the open ridge road for faster timing and broader visibility of the central bridge.',
        travelMinutes: 10,
        restRecovery: 0.0,
        resupplyRatio: 0.08,
        requirements: {},
        nextStageId: 'stage-2-crossing',
        grantsScoutRoute: 'central_bridge_recon',
        bridgeImpactOnCleanWin: 'intact',
        bridgeImpactOnCostlyWin: 'damaged',
        objectives: [
          { id: 'ridge_road', label: 'Central Ridge Crest', x: 0, z: -16, radius: 58, friendlyValue: 1.0, enemyValue: 1.0 },
          { id: 'west_draw', label: 'West Draw Flank', x: -120, z: 12, radius: 50, friendlyValue: 0.55, enemyValue: 0.65 },
          { id: 'east_draw', label: 'East Draw Flank', x: 120, z: 12, radius: 50, friendlyValue: 0.55, enemyValue: 0.65 },
        ],
      },
    ],
  },
  {
    id: 'stage-2-crossing',
    order: 2,
    title: 'Force or Bypass a Crossing',
    summary:
      'Cross the river valley using either the narrow bridge or one of the shallow flanking fords based on bridge state, fatigue, and ammo.',
    options: [
      {
        id: 'force-bridge',
        stageId: 'stage-2-crossing',
        label: 'Force the Central Bridge',
        theater: 'v4_river_valley',
        variant: 'assault',
        routeTag: 'central_bridge',
        description:
          'Direct assault over the narrow central bridge. Fastest crossing if intact, but demands healthy manpower and intact span.',
        travelMinutes: 12,
        restRecovery: 0.04,
        resupplyRatio: 0.12,
        requirements: {
          requiresIntactBridge: true,
          minAliveRatio: 0.65,
          maxFatigue: 0.68,
        },
        nextStageId: 'stage-3-pursuit',
        bridgeImpactOnCleanWin: 'intact',
        bridgeImpactOnCostlyWin: 'damaged',
        objectives: [
          { id: 'central_bridge', label: 'Central Stone Bridge', x: 0, z: -14, radius: 52, friendlyValue: 1.0, enemyValue: 1.0 },
          { id: 'west_ford', label: 'West Shallow Ford', x: -136, z: 0, radius: 48, friendlyValue: 0.45, enemyValue: 0.5 },
          { id: 'east_ford', label: 'East Shallow Ford', x: 136, z: 0, radius: 48, friendlyValue: 0.45, enemyValue: 0.5 },
        ],
      },
      {
        id: 'bypass-west-ford',
        stageId: 'stage-2-crossing',
        label: 'Bypass via West Ford',
        theater: 'v4_river_valley',
        variant: 'fair',
        routeTag: 'west_ford',
        description:
          'Wide shallow crossing on the western flank with forest cover on approach. Works even if the bridge is damaged.',
        travelMinutes: 20,
        restRecovery: 0.08,
        resupplyRatio: 0.15,
        requirements: {
          minAliveRatio: 0.35,
        },
        nextStageId: 'stage-3-pursuit',
        bridgeImpactOnCleanWin: 'intact',
        bridgeImpactOnCostlyWin: 'damaged',
        objectives: [
          { id: 'west_ford', label: 'West Shallow Ford', x: -136, z: 0, radius: 54, friendlyValue: 1.0, enemyValue: 0.85 },
          { id: 'central_bridge', label: 'Central Bridge Feint', x: 0, z: 0, radius: 52, friendlyValue: 0.6, enemyValue: 0.9 },
          { id: 'east_ford', label: 'East Ford Watch', x: 136, z: 0, radius: 46, friendlyValue: 0.3, enemyValue: 0.4 },
        ],
      },
      {
        id: 'bypass-east-ford',
        stageId: 'stage-2-crossing',
        label: 'Flank via East Ford',
        theater: 'v4_river_valley',
        variant: 'fair',
        routeTag: 'east_ford',
        description:
          'Wide eastern detour requiring fresh ammunition reserves and disciplined pacing to beat the relief clock.',
        travelMinutes: 24,
        restRecovery: 0.1,
        resupplyRatio: 0.18,
        requirements: {
          minAliveRatio: 0.55,
          minAmmoRatio: 0.45,
          maxFatigue: 0.62,
        },
        nextStageId: 'stage-3-pursuit',
        bridgeImpactOnCleanWin: 'intact',
        bridgeImpactOnCostlyWin: 'destroyed',
        objectives: [
          { id: 'east_ford', label: 'East Shallow Ford', x: 136, z: 0, radius: 54, friendlyValue: 1.0, enemyValue: 0.85 },
          { id: 'central_bridge', label: 'Central Bridge Pin', x: 0, z: 0, radius: 52, friendlyValue: 0.55, enemyValue: 0.85 },
          { id: 'west_ford', label: 'West Bank Screen', x: -136, z: 0, radius: 46, friendlyValue: 0.35, enemyValue: 0.45 },
        ],
      },
    ],
  },
  {
    id: 'stage-3-pursuit',
    order: 3,
    title: 'Pursuit Through Town or Woods',
    summary:
      'Press the retreating foe through either the compact masonry town grid or the concealed wooded ridge.',
    options: [
      {
        id: 'pursue-town',
        stageId: 'stage-3-pursuit',
        label: 'Pursuit Through Compact Town',
        theater: 'v4_compact_town',
        variant: 'assault',
        routeTag: 'central_street_grid',
        description:
          'Fast street-grid pursuit with open flanks for cavalry. Requires solid remaining strength and ammo to clear masonry chokes.',
        travelMinutes: 14,
        restRecovery: 0.05,
        resupplyRatio: 0.2,
        requirements: {
          minAliveRatio: 0.55,
          minAmmoRatio: 0.35,
        },
        nextStageId: 'stage-4-finale',
        objectives: [
          { id: 'town_square', label: 'Market Square', x: 0, z: 0, radius: 56, friendlyValue: 0.95, enemyValue: 1.0 },
          { id: 'west_avenue', label: 'West Cavalry Flank', x: -180, z: 0, radius: 52, friendlyValue: 0.85, enemyValue: 0.65 },
          { id: 'east_avenue', label: 'East Cavalry Flank', x: 180, z: 0, radius: 52, friendlyValue: 0.85, enemyValue: 0.65 },
        ],
      },
      {
        id: 'pursue-woods',
        stageId: 'stage-3-pursuit',
        label: 'Pursuit Through the Woods',
        theater: 'v4_wooded_ridge_hidden',
        variant: 'fair',
        routeTag: 'east_hidden_draw',
        description:
          'Concealed pursuit under forest canopy. Lower casualty risk and preserves ammunition, though slower against the relief ETA.',
        travelMinutes: 22,
        restRecovery: 0.12,
        resupplyRatio: 0.14,
        requirements: {
          minAliveRatio: 0.25,
        },
        nextStageId: 'stage-4-finale',
        objectives: [
          { id: 'woods_high_ground', label: 'Ridge Canopy', x: -85, z: -10, radius: 58, friendlyValue: 1.0, enemyValue: 0.85 },
          { id: 'woods_east_draw', label: 'East Draw Cutoff', x: 105, z: -5, radius: 54, friendlyValue: 0.75, enemyValue: 0.75 },
          { id: 'woods_road', label: 'Timber Track', x: 0, z: 12, radius: 48, friendlyValue: 0.5, enemyValue: 0.8 },
        ],
      },
    ],
  },
  {
    id: 'stage-4-finale',
    order: 4,
    title: 'Evacuation or Counterattack Finale',
    summary:
      'Decide the operation: hold the withdrawal corridor until relief arrives, or launch a decisive counterattack.',
    options: [
      {
        id: 'finale-evacuation',
        stageId: 'stage-4-finale',
        label: 'Hold Corridor & Evacuate',
        theater: 'v4_river_valley',
        variant: 'evacuation',
        routeTag: 'evacuation_corridor',
        description:
          'Preserve surviving named groups by holding the exit corridor until the relief column closes the distance.',
        travelMinutes: 10,
        restRecovery: 0.15,
        resupplyRatio: 0.22,
        requirements: {
          minAliveRatio: 0.2,
        },
        nextStageId: null,
        objectives: [
          { id: 'evac_zone', label: 'Southern Evac Corridor', x: 0, z: 120, radius: 66, friendlyValue: 1.0, enemyValue: 0.7 },
          { id: 'rearguard_ridge', label: 'Rearguard Screen', x: 0, z: 0, radius: 58, friendlyValue: 0.85, enemyValue: 1.0 },
          { id: 'flank_watch', label: 'West Ford Watch', x: -136, z: 20, radius: 48, friendlyValue: 0.55, enemyValue: 0.6 },
        ],
      },
      {
        id: 'finale-counterattack',
        stageId: 'stage-4-finale',
        label: 'Decisive Counterattack',
        theater: 'v3_contested_ridge',
        variant: 'assault',
        routeTag: 'ridge_counterattack',
        description:
          'Seize the high ridge decisively before enemy relief can stabilize the line. Only viable with fresh, well-supplied forces.',
        travelMinutes: 8,
        restRecovery: 0.0,
        resupplyRatio: 0.15,
        requirements: {
          minAliveRatio: 0.6,
          minAmmoRatio: 0.4,
          maxFatigue: 0.6,
          maxReliefEtaMinutes: 75,
        },
        nextStageId: null,
        objectives: [
          { id: 'high_ridge', label: 'Contested Ridge Crest', x: 0, z: -20, radius: 62, friendlyValue: 1.0, enemyValue: 1.0 },
          { id: 'west_spur', label: 'West Spur', x: -115, z: -10, radius: 50, friendlyValue: 0.7, enemyValue: 0.7 },
          { id: 'east_spur', label: 'East Spur', x: 115, z: -10, radius: 50, friendlyValue: 0.7, enemyValue: 0.7 },
        ],
      },
    ],
  },
];

export function getStageSpec(stageId: OperationStageId): OperationStageSpec {
  const stage = OPERATION_STAGES.find((s) => s.id === stageId);
  if (!stage) throw new Error(`Unknown operation stage: ${stageId}`);
  return stage;
}

export function getOptionSpec(optionId: string): OperationOptionSpec {
  for (const stage of OPERATION_STAGES) {
    const opt = stage.options.find((o) => o.id === optionId);
    if (opt) return opt;
  }
  throw new Error(`Unknown operation option: ${optionId}`);
}
