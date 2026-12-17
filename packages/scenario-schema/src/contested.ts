import { PROFILE_RULES } from './types.js';
import { CARD_DATE, RULES_REVISION } from './capabilities.js';
import { DEFAULT_ASSUMPTIONS } from './catalog.js';
import { controlTarget } from './missions.js';
import type { ArmyId, FormationPlacement, Mission, ScenarioV1, UnitTypeId } from './types.js';

/**
 * Shared 1,500-person mixed-force roster (10 formations per side, 3,000 total):
 * - 4x shield/spear infantry of 200 (800): 3 active on left/center/right, 1 reserve
 * - 2x foot archers of 150 (300): supporting behind the infantry line
 * - 2x mounted archers of 100 (200): outriders on both wings
 * - 2x heavy cavalry of 100 (200): 1 active on wing, 1 reserve
 *
 * Starting rosters and geometry remain fixed across seeds when comparing profiles.
 */
function buildMixedRoster(): FormationPlacement[] {
  const formations: FormationPlacement[] = [];
  const armyNames: [string, string] = ['Vermilion', 'Indigo'];

  for (const armyId of [0, 1] as const) {
    const sign = armyId === 0 ? 1 : -1;
    const facing = armyId === 0 ? Math.PI : 0;
    let index = 0;

    const add = (
      unitType: UnitTypeId,
      count: number,
      x: number,
      z: number,
      extra: Partial<FormationPlacement> = {},
    ) => {
      index += 1;
      formations.push({
        id: `side${armyId}_${index}`,
        name: `${armyNames[armyId]} ${index}`,
        armyId,
        unitType,
        count,
        x,
        z: sign * z,
        facing,
        shape: 'line',
        // Space the shield ranks for the full range of seeded spawn offsets.
        ...(unitType === 'spear_phalanx' && { spacing: 1.2 }),
        stance: 'advance',
        duty: 'line',
        ...extra,
      });
    };

    // Front line: three shield/spear infantry formations covering left, center, and right approaches
    add('spear_phalanx', 200, -82, 118, {
      name: `${armyNames[armyId]} Left Spears`,
      shape: 'shieldwall',
      drill: 'close',
      duty: 'line',
    });
    add('spear_phalanx', 200, 0, 112, {
      name: `${armyNames[armyId]} Center Spears`,
      shape: 'shieldwall',
      drill: 'close',
      duty: 'line',
    });
    add('spear_phalanx', 200, 82, 118, {
      name: `${armyNames[armyId]} Right Spears`,
      shape: 'shieldwall',
      drill: 'close',
      duty: 'line',
    });

    // Ranged support: two foot archer formations behind the infantry line
    add('archers', 150, -46, 158, {
      name: `${armyNames[armyId]} Left Archers`,
      shape: 'line',
      drill: 'flexible',
      duty: 'line',
    });
    add('archers', 150, 46, 158, {
      name: `${armyNames[armyId]} Right Archers`,
      shape: 'line',
      drill: 'flexible',
      duty: 'line',
    });

    // Mobile wings: two mounted archer formations (outriders) and one active heavy cavalry (warden)
    add('cavalry', 100, -168, 134, {
      name: `${armyNames[armyId]} Left Outriders`,
      shape: 'loose',
      drill: 'flexible',
      duty: 'wing',
      rider: 'outrider',
    });
    add('cavalry', 100, 168, 134, {
      name: `${armyNames[armyId]} Right Outriders`,
      shape: 'loose',
      drill: 'flexible',
      duty: 'wing',
      rider: 'outrider',
    });
    add('cavalry', 100, -132, 170, {
      name: `${armyNames[armyId]} Left Wardens`,
      shape: 'column',
      drill: 'bold',
      duty: 'wing',
      rider: 'warden',
    });

    // Genuine reserves: one shield/spear infantry and one heavy cavalry held behind the line
    add('spear_phalanx', 200, 0, 204, {
      name: `${armyNames[armyId]} Reserve Spears`,
      shape: 'shieldwall',
      drill: 'patient',
      duty: 'reserve',
    });
    add('cavalry', 100, 128, 204, {
      name: `${armyNames[armyId]} Reserve Wardens`,
      shape: 'column',
      drill: 'bold',
      duty: 'reserve',
      rider: 'warden',
    });
  }

  return formations;
}

function buildBaseScenario(
  id: 'v3_contested_ridge' | 'v3_mixed_crossing',
  name: string,
  description: string,
  seed: number,
  terrain: ScenarioV1['terrain'],
  seconds: number,
  radius: number,
): ScenarioV1 {
  const mission: Mission = {
    version: 3,
    revision: RULES_REVISION,
    authored: CARD_DATE,
    policy: 1,
    engine: 'command-v1',
    commandRules: PROFILE_RULES,
    generals: ['daring-v1', 'disciplined-v1'],
    kind: 'control',
    scoring: 'cumulative',
    seconds,
    sustain: controlTarget('control', seconds),
    x: 0,
    z: 0,
    radius,
    stock: 100,
    opening: 'contest',
    district: false,
    orders: [],
  };

  return {
    id,
    schemaVersion: 1,
    name,
    era: 'Mixed · 3,000 people',
    description,
    seed,
    armies: [
      {
        id: 0 as ArmyId,
        name: 'Vermilion',
        factionId: 'roman_republic',
        primaryColor: '#c44634',
        secondaryColor: '#ffe2a8',
      },
      {
        id: 1 as ArmyId,
        name: 'Indigo',
        factionId: 'roman_republic',
        primaryColor: '#2754a2',
        secondaryColor: '#c2e8fd',
      },
    ],
    terrain,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
    formations: buildMixedRoster(),
    mission,
    historicalNote: {
      facts: [],
      disputed: ['The response of mixed formations to unfamiliar command styles is synthetic.'],
      reconstruction: [
        'Identical 1,500-person mixed armies with shield/spear infantry, foot archers, mounted archers, heavy cavalry, and two genuine reserves per side.',
      ],
      abstractions: [
        'Uniforms illustrate roles. Tags, energy, recovery, stock, and cumulative control scoring are fictional game rules.',
      ],
    },
  };
}

/**
 * Primary V3 mixed-force demonstration: The Contested Ridge (3,000 people).
 * Rolling command field with one cumulative ground-control objective, a center
 * and two flank approaches, room for mounted movement, and fixed mirrored rosters.
 * Horizon (420s / 8,400 ticks, sustain 120) allows approach (~25-50s), contact,
 * reserve commitment, counter-response, and redeployment or relief.
 */
export function contestedRidge(seed = 18100000): ScenarioV1 {
  return buildBaseScenario(
    'v3_contested_ridge',
    'The Contested Ridge',
    'Identical 1,500-person mixed armies contest a central rolling ground with infantry, foot archers, outriders, heavy cavalry, and two reserves per side.',
    seed,
    {
      preset: 'rolling_hills',
      size: 'large',
      seed: 10000,
      hillHeight: 0.55,
      forestDensity: 0,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    420,
    64,
  );
}

/**
 * Constrained-terrain transfer check: The Mixed Crossing (3,000 people).
 * Uses the exact same 1,500-vs-1,500 mixed roster and cumulative objective on
 * a river crossing with a central bridge and two flanking fords.
 */
export function mixedCrossing(seed = 18110000): ScenarioV1 {
  return buildBaseScenario(
    'v3_mixed_crossing',
    'The Mixed Crossing',
    'Identical 1,500-person mixed armies contest the central river crossing across one bridge and two shallow fords with reserves on both banks.',
    seed,
    {
      preset: 'river_crossing',
      size: 'large',
      seed: 10015,
      hillHeight: 0,
      forestDensity: 0,
      riverWidth: 0.5,
      fortificationStrength: 0,
    },
    480,
    64,
  );
}
