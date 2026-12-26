/**
 * Neon #164 Delivery 60 — Featured encounters, scale stress scenarios,
 * and modern asymmetric scenarios (40 vs ~250 and 40 vs ~1,000).
 */
import {
  DEFAULT_ASSUMPTIONS,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { assertD60Seed, type FeaturedEncounterId } from './types.js';

export function buildBridgeReliefScenario(seed: number): ScenarioV1 {
  assertD60Seed(seed);
  return {
    schemaVersion: 1,
    id: `d60_bridge_relief_${seed}`,
    name: 'Bridge Relief (D60 Featured)',
    description: 'River crossing relief encounter with escorted archers and finite ammo.',
    era: 'medieval',
    seed,
    terrain: {
      preset: 'river_crossing',
      size: 'medium',
      seed: seed % 99_999,
      hillHeight: 0.25,
      forestDensity: 0.14,
      riverWidth: 0.22,
      fortificationStrength: 0.1,
    },
    armies: [
      {
        id: 0,
        name: 'Relief Column',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#bfdbfe',
      },
      {
        id: 1,
        name: 'Crossing Raiders',
        factionId: 'steppe_nomads',
        primaryColor: '#dc2626',
        secondaryColor: '#fecaca',
      },
    ],
    formations: [
      {
        id: 'rel_vanguard',
        name: 'Relief Vanguard',
        armyId: 0,
        unitType: 'spear_phalanx',
        count: 60,
        x: -36,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'rel_archers',
        name: 'Escort Archers',
        armyId: 0,
        unitType: 'archers',
        count: 40,
        x: -58,
        z: -8,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
      {
        id: 'rel_guard',
        name: 'Post Guard',
        armyId: 0,
        unitType: 'sword_cohort',
        count: 50,
        x: -52,
        z: 22,
        facing: Math.PI / 2,
        shape: 'column',
        stance: 'hold',
      },
      {
        id: 'raid_spear',
        name: 'Raider Center',
        armyId: 1,
        unitType: 'sword_cohort',
        count: 70,
        x: 36,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'raid_cav',
        name: 'Raider Flankers',
        armyId: 1,
        unitType: 'cavalry',
        count: 40,
        x: 42,
        z: -32,
        facing: -Math.PI / 2,
        shape: 'wedge',
        stance: 'flank_left',
      },
      {
        id: 'raid_arch',
        name: 'Raider Bowmen',
        armyId: 1,
        unitType: 'archers',
        count: 40,
        x: 62,
        z: 10,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
    ],
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

export function buildRidgeHoldScenario(seed: number): ScenarioV1 {
  assertD60Seed(seed);
  return {
    schemaVersion: 1,
    id: `d60_ridge_hold_${seed}`,
    name: 'Ridge Hold (D60 Featured)',
    description: 'Defensive ridge hold with command post, deputy succession, and flanking threat.',
    era: 'medieval',
    seed,
    terrain: {
      preset: 'open_plains',
      size: 'medium',
      seed: seed % 99_999,
      hillHeight: 0.42,
      forestDensity: 0.12,
      riverWidth: 0,
      fortificationStrength: 0.25,
    },
    armies: [
      {
        id: 0,
        name: 'Ridge Garrison',
        factionId: 'high_medieval',
        primaryColor: '#0284c7',
        secondaryColor: '#bae6fd',
      },
      {
        id: 1,
        name: 'Assault Force',
        factionId: 'steppe_nomads',
        primaryColor: '#b91c1c',
        secondaryColor: '#fecaca',
      },
    ],
    formations: [
      {
        id: 'ridge_center',
        name: 'Center Line',
        armyId: 0,
        unitType: 'spear_phalanx',
        count: 80,
        x: -24,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'hold',
      },
      {
        id: 'ridge_left',
        name: 'Left Post',
        armyId: 0,
        unitType: 'sword_cohort',
        count: 40,
        x: -28,
        z: -34,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'hold',
      },
      {
        id: 'ridge_arch',
        name: 'Ridge Archers',
        armyId: 0,
        unitType: 'archers',
        count: 60,
        x: -44,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
      {
        id: 'assault_main',
        name: 'Main Assault',
        armyId: 1,
        unitType: 'sword_cohort',
        count: 100,
        x: 34,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'assault_wing',
        name: 'Wing Cavalry',
        armyId: 1,
        unitType: 'cavalry',
        count: 45,
        x: 40,
        z: -42,
        facing: -Math.PI / 2,
        shape: 'wedge',
        stance: 'flank_left',
      },
      {
        id: 'assault_arch',
        name: 'Assault Bowmen',
        armyId: 1,
        unitType: 'archers',
        count: 55,
        x: 56,
        z: 18,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
    ],
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

/**
 * 40 modern troops vs ~opponentCount (250 or 1,000) opponents.
 */
export function buildModernAsymmetricScenario(
  seed: number,
  opponentCount: number,
): ScenarioV1 {
  assertD60Seed(seed);
  if (opponentCount < 40 || opponentCount > 5000) {
    throw new RangeError(`opponentCount=${opponentCount} out of [40, 5000]`);
  }

  const modernLight = 24;
  const modernHeavy = 16; // Total = 40 modern troops

  // Split opponents into balanced blocks
  const blockCount = opponentCount >= 600 ? 5 : 3;
  const basePerBlock = Math.floor(opponentCount / blockCount);
  const remainder = opponentCount - basePerBlock * blockCount;

  const formations: FormationPlacement[] = [
    {
      id: 'mod_light',
      name: 'Modern Light Squad',
      armyId: 0,
      unitType: 'modern_light_infantry',
      count: modernLight,
      x: -48,
      z: -10,
      facing: Math.PI / 2,
      shape: 'loose',
      stance: 'skirmish',
    },
    {
      id: 'mod_heavy',
      name: 'Modern Heavy Squad',
      armyId: 0,
      unitType: 'modern_heavy_infantry',
      count: modernHeavy,
      x: -44,
      z: 10,
      facing: Math.PI / 2,
      shape: 'line',
      stance: 'hold',
    },
  ];

  for (let i = 0; i < blockCount; i++) {
    const z = (i - (blockCount - 1) / 2) * (opponentCount >= 600 ? 28 : 24);
    const count = basePerBlock + (i === Math.floor(blockCount / 2) ? remainder : 0);
    formations.push({
      id: `opp_blk_${i}`,
      name: `Opponent Wave ${i + 1}`,
      armyId: 1,
      unitType: i % 3 === 2 ? 'archers' : 'sword_cohort',
      count,
      x: i % 3 === 2 ? 78 : 52,
      z,
      facing: -Math.PI / 2,
      shape: 'line',
      stance: i % 3 === 2 ? 'skirmish' : 'advance',
    });
  }

  return {
    schemaVersion: 1,
    id: `d60_modern_40v${opponentCount}_${seed}`,
    name: `Modern 40 vs ${opponentCount} (D60)`,
    description: `Asymmetric encounter: 40 modern infantry vs ${opponentCount} opponents.`,
    era: 'Fictional modern',
    seed,
    terrain: {
      preset: 'open_plains',
      size: opponentCount >= 600 ? 'large' : 'medium',
      seed: seed % 99_999,
      hillHeight: 0.28,
      forestDensity: 0.08,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'Modern Platoon (40)',
        factionId: 'lumen_club',
        primaryColor: '#0f766e',
        secondaryColor: '#99f6e4',
      },
      {
        id: 1,
        name: `Opposing Host (${opponentCount})`,
        factionId: 'steppe_nomads',
        primaryColor: '#b91c1c',
        secondaryColor: '#fecaca',
      },
    ],
    formations,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

/**
 * Balanced scale scenario for 300, 3,000, or 10,000 total agents.
 */
export function buildScaleScenario(seed: number, totalAgents: number): ScenarioV1 {
  assertD60Seed(seed);
  if (totalAgents < 20 || totalAgents > 20_000) {
    throw new RangeError(`totalAgents=${totalAgents} out of [20, 20000]`);
  }
  const perSide = Math.floor(totalAgents / 2);
  const infPerBlock = Math.floor(perSide * 0.14);
  const archPerBlock = Math.floor(perSide * 0.08);
  const cavPerBlock = Math.floor(perSide * 0.05);
  const remainder = perSide - (infPerBlock * 4 + archPerBlock * 3 + cavPerBlock * 2);

  const formations: FormationPlacement[] = [];
  for (const side of [0, 1] as const) {
    const dir = side === 0 ? 1 : -1;
    const facing = side === 0 ? Math.PI / 2 : -Math.PI / 2;
    const prefix = side === 0 ? 'a' : 'b';
    const spread = totalAgents >= 5000 ? 34 : totalAgents >= 1500 ? 26 : 16;

    for (let i = 0; i < 4; i++) {
      const z = (i - 1.5) * spread;
      formations.push({
        id: `${prefix}_inf_${i}`,
        name: `${prefix.toUpperCase()} Inf ${i + 1}`,
        armyId: side,
        unitType: i % 2 === 0 ? 'sword_cohort' : 'spear_phalanx',
        count: infPerBlock + (i === 1 ? remainder : 0),
        x: -dir * 42,
        z,
        facing,
        shape: 'line',
        stance: 'advance',
      });
    }
    for (let i = 0; i < 3; i++) {
      const z = (i - 1) * (spread * 1.25);
      formations.push({
        id: `${prefix}_arch_${i}`,
        name: `${prefix.toUpperCase()} Arch ${i + 1}`,
        armyId: side,
        unitType: 'archers',
        count: archPerBlock,
        x: -dir * 68,
        z,
        facing,
        shape: 'line',
        stance: 'skirmish',
      });
    }
    for (let i = 0; i < 2; i++) {
      const z = i === 0 ? -spread * 2.4 : spread * 2.4;
      formations.push({
        id: `${prefix}_cav_${i}`,
        name: `${prefix.toUpperCase()} Cav ${i + 1}`,
        armyId: side,
        unitType: 'cavalry',
        count: cavPerBlock,
        x: -dir * 48,
        z,
        facing,
        shape: 'wedge',
        stance: i === 0 ? 'flank_left' : 'flank_right',
      });
    }
  }

  return {
    schemaVersion: 1,
    id: `d60_scale_${totalAgents}_${seed}`,
    name: `Scale Stress (${totalAgents} agents)`,
    description: `D60 integrated scale benchmark with ${totalAgents} agents.`,
    era: 'medieval',
    seed,
    terrain: {
      preset: 'open_plains',
      size: totalAgents >= 5000 ? 'large' : 'medium',
      seed: seed % 99_999,
      hillHeight: 0.2,
      forestDensity: 0.1,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'Force Alpha',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#bfdbfe',
      },
      {
        id: 1,
        name: 'Force Bravo',
        factionId: 'steppe_nomads',
        primaryColor: '#dc2626',
        secondaryColor: '#fecaca',
      },
    ],
    formations,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

export function buildFeaturedEncounters(baseSeed: number): Array<{
  id: FeaturedEncounterId;
  scenario: ScenarioV1;
}> {
  assertD60Seed(baseSeed, 'dev');
  return [
    { id: 'bridge_relief', scenario: buildBridgeReliefScenario(baseSeed) },
    { id: 'ridge_hold', scenario: buildRidgeHoldScenario(baseSeed + 1) },
    {
      id: 'modern_pulse_asymmetry',
      scenario: buildModernAsymmetricScenario(baseSeed + 2, 250),
    },
  ];
}
