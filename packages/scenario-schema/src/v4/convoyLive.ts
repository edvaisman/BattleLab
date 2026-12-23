import { DEFAULT_ASSUMPTIONS } from '../catalog.js';
import { CARD_DATE, RULES_REVISION } from '../capabilities.js';
import { controlTarget } from '../missions.js';
import {
  FIELD_RULES,
  type ArmyId,
  type FormationPlacement,
  type Mission,
  type ScenarioV1,
} from '../types.js';

export type ConvoyPhase = 'KEEP_ROAD_OPEN' | 'REAR_GUARD_HOLD' | 'WITHDRAW_EVAC' | 'COMPLETE';

export interface ConvoyCorridorConfig {
  x: number;
  zMin: number;
  zMax: number;
  halfWidth: number;
  fordZ: number;
}

export interface ConvoyLiveMissionConfig {
  version: 'convoy-live-v1';
  corridor: ConvoyCorridorConfig;
  evacLineZ: number;
  requiredClearedGroups: number;
  wagonGroupIds: string[];
  rearGuardGroupIds: string[];
  escortArmyId: ArmyId;
  raiderArmyId: ArmyId;
  minSurvivingToClear: number;
  rearGuardHoldMinTicks: number;
  maxTicks: number;
}

function makeConvoyArmies(): ScenarioV1['armies'] {
  return [
    {
      id: 0 as ArmyId,
      name: 'Escort',
      factionId: 'roman_republic',
      primaryColor: '#2754a2',
      secondaryColor: '#c2e8fd',
    },
    {
      id: 1 as ArmyId,
      name: 'Raiders',
      factionId: 'roman_republic',
      primaryColor: '#c44634',
      secondaryColor: '#ffe2a8',
    },
  ];
}

function buildConvoyMission(seconds: number, convoyMission: ConvoyLiveMissionConfig): Mission {
  return {
    version: 3,
    revision: RULES_REVISION,
    authored: CARD_DATE,
    policy: 1,
    engine: 'command-v1',
    commandRules: FIELD_RULES,
    generals: ['disciplined-v1', 'daring-v1'],
    kind: 'control',
    scoring: 'cumulative',
    traffic: 'columns-v1',
    seconds,
    sustain: controlTarget('control', seconds),
    x: 0,
    z: convoyMission.corridor.zMin,
    radius: 64,
    stock: 100,
    opening: 'contest',
    district: false,
    orders: [],
    convoyMission,
  };
}

function buildConvoy150Formations(): FormationPlacement[] {
  return [
    // Side 0: Escort & Wagons (150 total, 5 x 30) starting south, advancing north across river ford
    {
      id: 'side0_wagon_1',
      name: 'Supply Column 1',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 30,
      x: -24,
      z: 88,
      facing: Math.PI,
      shape: 'column',
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_wagon_2',
      name: 'Supply Column 2',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 30,
      x: 0,
      z: 100,
      facing: Math.PI,
      shape: 'column',
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_wagon_3',
      name: 'Supply Column 3',
      armyId: 0,
      unitType: 'spear_phalanx',
      count: 30,
      x: 24,
      z: 92,
      facing: Math.PI,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_escort_archers',
      name: 'Escort Archers',
      armyId: 0,
      unitType: 'archers',
      count: 30,
      x: -36,
      z: 120,
      facing: Math.PI,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'flexible',
    },
    {
      id: 'side0_rearguard',
      name: 'Rear Guard',
      armyId: 0,
      unitType: 'spear_phalanx',
      count: 30,
      x: 18,
      z: 132,
      facing: Math.PI,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'hold',
      duty: 'line',
      drill: 'patient',
    },

    // Side 1: Raiders (150 total, 5 x 30) contesting the river crossing from the north
    {
      id: 'side1_raider_west',
      name: 'Raider West',
      armyId: 1,
      unitType: 'light_infantry',
      count: 30,
      x: -54,
      z: -62,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'bold',
    },
    {
      id: 'side1_raider_center',
      name: 'Raider Center',
      armyId: 1,
      unitType: 'spear_phalanx',
      count: 30,
      x: 0,
      z: -56,
      facing: 0,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side1_raider_east',
      name: 'Raider East',
      armyId: 1,
      unitType: 'light_infantry',
      count: 30,
      x: 54,
      z: -62,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'bold',
    },
    {
      id: 'side1_archers',
      name: 'Raider Archers',
      armyId: 1,
      unitType: 'archers',
      count: 30,
      x: -18,
      z: -98,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'line',
      drill: 'flexible',
    },
    {
      id: 'side1_cav',
      name: 'Raider Riders',
      armyId: 1,
      unitType: 'cavalry',
      count: 30,
      x: 68,
      z: -102,
      facing: 0,
      shape: 'column',
      stance: 'advance',
      duty: 'reserve',
      drill: 'bold',
      rider: 'warden',
    },
  ];
}

function buildConvoy1500Formations(): FormationPlacement[] {
  return [
    // Side 0: Escort & Wagons (1,500 total)
    {
      id: 'side0_wagon_1',
      name: 'Supply Column 1',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 250,
      x: -44,
      z: 92,
      facing: Math.PI,
      shape: 'column',
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_wagon_2',
      name: 'Supply Column 2',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 250,
      x: 0,
      z: 108,
      facing: Math.PI,
      shape: 'column',
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_wagon_3',
      name: 'Supply Column 3',
      armyId: 0,
      unitType: 'spear_phalanx',
      count: 250,
      x: 44,
      z: 96,
      facing: Math.PI,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_escort_archers',
      name: 'Escort Archers',
      armyId: 0,
      unitType: 'archers',
      count: 250,
      x: -64,
      z: 142,
      facing: Math.PI,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'flexible',
    },
    {
      id: 'side0_escort_cav',
      name: 'Escort Outriders',
      armyId: 0,
      unitType: 'cavalry',
      count: 200,
      x: 92,
      z: 138,
      facing: Math.PI,
      shape: 'loose',
      stance: 'advance',
      duty: 'wing',
      drill: 'flexible',
      rider: 'outrider',
    },
    {
      id: 'side0_rearguard',
      name: 'Rear Guard',
      armyId: 0,
      unitType: 'spear_phalanx',
      count: 300,
      x: 0,
      z: 168,
      facing: Math.PI,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'hold',
      duty: 'line',
      drill: 'patient',
    },

    // Side 1: Raiders (1,500 total)
    {
      id: 'side1_raider_west',
      name: 'Raider West',
      armyId: 1,
      unitType: 'light_infantry',
      count: 250,
      x: -78,
      z: -68,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'bold',
    },
    {
      id: 'side1_raider_center',
      name: 'Raider Center',
      armyId: 1,
      unitType: 'spear_phalanx',
      count: 300,
      x: 0,
      z: -62,
      facing: 0,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side1_raider_east',
      name: 'Raider East',
      armyId: 1,
      unitType: 'light_infantry',
      count: 250,
      x: 78,
      z: -68,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'bold',
    },
    {
      id: 'side1_archers_w',
      name: 'Raider West Archers',
      armyId: 1,
      unitType: 'archers',
      count: 250,
      x: -44,
      z: -118,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'line',
      drill: 'flexible',
    },
    {
      id: 'side1_archers_e',
      name: 'Raider East Archers',
      armyId: 1,
      unitType: 'archers',
      count: 250,
      x: 44,
      z: -118,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'line',
      drill: 'flexible',
    },
    {
      id: 'side1_cav',
      name: 'Raider Reserve Wardens',
      armyId: 1,
      unitType: 'cavalry',
      count: 200,
      x: 112,
      z: -128,
      facing: 0,
      shape: 'column',
      stance: 'advance',
      duty: 'reserve',
      drill: 'bold',
      rider: 'warden',
    },
  ];
}

function buildConvoy10kFormations(): FormationPlacement[] {
  return [
    // Side 0: Escort & Wagons (5,000 total)
    {
      id: 'side0_wagon_1',
      name: 'Supply Column 1',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 1000,
      x: -66,
      z: 104,
      facing: Math.PI,
      shape: 'column',
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_wagon_2',
      name: 'Supply Column 2',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 1000,
      x: 0,
      z: 116,
      facing: Math.PI,
      shape: 'column',
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_wagon_3',
      name: 'Supply Column 3',
      armyId: 0,
      unitType: 'spear_phalanx',
      count: 1000,
      x: 66,
      z: 104,
      facing: Math.PI,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side0_escort_archers',
      name: 'Escort Archers',
      armyId: 0,
      unitType: 'archers',
      count: 1000,
      x: -88,
      z: 162,
      facing: Math.PI,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'flexible',
    },
    {
      id: 'side0_rearguard',
      name: 'Rear Guard',
      armyId: 0,
      unitType: 'spear_phalanx',
      count: 1000,
      x: 88,
      z: 162,
      facing: Math.PI,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'hold',
      duty: 'line',
      drill: 'patient',
    },

    // Side 1: Raiders (5,000 total)
    {
      id: 'side1_raider_west',
      name: 'Raider West',
      armyId: 1,
      unitType: 'light_infantry',
      count: 1000,
      x: -92,
      z: -74,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'bold',
    },
    {
      id: 'side1_raider_center',
      name: 'Raider Center',
      armyId: 1,
      unitType: 'spear_phalanx',
      count: 1000,
      x: 0,
      z: -68,
      facing: 0,
      shape: 'shieldwall',
      spacing: 1.2,
      stance: 'advance',
      duty: 'line',
      drill: 'close',
    },
    {
      id: 'side1_raider_east',
      name: 'Raider East',
      armyId: 1,
      unitType: 'light_infantry',
      count: 1000,
      x: 92,
      z: -74,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'wing',
      drill: 'bold',
    },
    {
      id: 'side1_archers',
      name: 'Raider Archers',
      armyId: 1,
      unitType: 'archers',
      count: 1000,
      x: -44,
      z: -134,
      facing: 0,
      shape: 'line',
      stance: 'advance',
      duty: 'line',
      drill: 'flexible',
    },
    {
      id: 'side1_cav',
      name: 'Raider Reserve Wardens',
      armyId: 1,
      unitType: 'cavalry',
      count: 1000,
      x: 122,
      z: -140,
      facing: 0,
      shape: 'column',
      stance: 'advance',
      duty: 'reserve',
      drill: 'bold',
      rider: 'warden',
    },
  ];
}

function buildScenario(
  id: string,
  name: string,
  era: string,
  description: string,
  seed: number,
  formations: FormationPlacement[],
  seconds: number,
  corridor: ConvoyCorridorConfig,
  evacLineZ: number,
): ScenarioV1 {
  const convoyMission: ConvoyLiveMissionConfig = {
    version: 'convoy-live-v1',
    corridor,
    evacLineZ,
    requiredClearedGroups: 3,
    wagonGroupIds: ['side0_wagon_1', 'side0_wagon_2', 'side0_wagon_3'],
    rearGuardGroupIds: ['side0_rearguard'],
    escortArmyId: 0,
    raiderArmyId: 1,
    minSurvivingToClear: 0.25,
    rearGuardHoldMinTicks: 60,
    maxTicks: seconds * 20,
  };

  return {
    id,
    schemaVersion: 1,
    name,
    era,
    description,
    seed,
    armies: makeConvoyArmies(),
    terrain: {
      preset: 'river_crossing',
      size: 'large',
      seed: 16100,
      hillHeight: 0,
      forestDensity: 0,
      riverWidth: 0.45,
      fortificationStrength: 0,
    },
    assumptions: { ...DEFAULT_ASSUMPTIONS },
    formations,
    mission: buildConvoyMission(seconds, convoyMission),
    historicalNote: {
      facts: [],
      disputed: ['Live convoy scoring and evacuation rules are synthetic game rules.'],
      reconstruction: [
        'Escort must move three wagon groups across the river corridor, hold rear guard, then evacuate survivors.',
      ],
      abstractions: [
        'Each supply column represents its cargo and the soldiers guarding it. There are no separate cart models.',
      ],
    },
  };
}

export function convoyLive150(seed = 80000000): ScenarioV1 {
  return buildScenario(
    'v4_convoy_live_150',
    'The Last Crossing · 300',
    'V4 · 300 people',
    'Get three supply columns over the river. Hold the near bank, then bring your rear guard home.',
    seed,
    buildConvoy150Formations(),
    240,
    { x: 0, zMin: -28, zMax: 28, halfWidth: 96, fordZ: 0 },
    -52,
  );
}

export function convoyLive1500(seed = 80000001): ScenarioV1 {
  return buildScenario(
    'v4_convoy_live_1500',
    'The Last Crossing · 3,000',
    'V4 · 3,000 people',
    'Move three columns of supplies through a contested crossing. Cover the approach and get the survivors out.',
    seed,
    buildConvoy1500Formations(),
    360,
    { x: 0, zMin: -32, zMax: 32, halfWidth: 112, fordZ: 0 },
    -64,
  );
}

export function convoyLive10k(seed = 80000002): ScenarioV1 {
  return buildScenario(
    'v4_convoy_live_10k',
    'The Last Crossing · 10,000',
    'V4 · 10,000 people',
    'A large-scale convoy crossing for stress testing.',
    seed,
    buildConvoy10kFormations(),
    360,
    { x: 0, zMin: -36, zMax: 36, halfWidth: 136, fordZ: 0 },
    -72,
  );
}

/** Short, versioned by scenario, and completely represented in the ordinary
 * order list for Worker play, recovery and standalone scenario JSON.
 * For saved games these are never reapplied to the recorded directives. */
export function setConvoyOpening(game: ScenarioV1, challenge: string) {
  if (game.mission?.orders.length) throw new Error('An opening needs a fresh convoy');
  if (!game?.mission?.convoyMission) throw new Error('Unknown convoy opening');
  const orders = game.mission.orders;
  if (game.id === 'v4_convoy_live_150' && (challenge === 'bridge' || challenge === 'east')) {
    orders.push({
      tick: 41,
      group: game.mission.convoyMission.wagonGroupIds[2],
      order: challenge === 'bridge' ? 'cross-bridge' : 'cross-east',
    });
  } else if (
    game.id === 'v4_convoy_live_1500' &&
    ['guard-west','guard-east','guard-hq','signal-east','signal-west','signal-bridge'].includes(challenge)
  ) {
    // A recorded intervention in the normal queue. Every player order can
    // still fail, and neither AI controller gets to inspect the future.
    const ids = game.mission.convoyMission.wagonGroupIds;
    for (const group of [...ids, 'side0_escort_archers', 'side0_escort_cav']) {
      const east = group === ids[2] || group === 'side0_escort_cav';
      orders.push({ tick: 41, group, order: east ? 'cross-east' : 'cross-west' });
    }
    if (challenge.startsWith('signal-'))
      orders.push({
        tick: 41,
        group: game.mission.convoyMission.rearGuardGroupIds[0],
        order: challenge === 'signal-east' ? 'after-cover-east'
          : challenge === 'signal-west' ? 'after-cover-west' : 'after-cover-bridge',
      });
    else if (challenge !== 'guard-hq')
      orders.push({
        tick: 3620,
        group: 'side0_rearguard',
        order: challenge === 'guard-east' ? 'cross-east' : 'cross-west',
      });
  } else throw new Error('Unknown convoy opening');
}
