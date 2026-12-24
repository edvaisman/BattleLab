import {
  D49_CORE_MAPS,
  MAP_BROKEN_CROSSING,
  MAP_NARROW_PASS,
  MAP_SUPPLY_CORRIDOR,
  MAP_TOWN,
  MAP_WOODED_HEIGHTS,
  makeSquad,
} from './maps.js';
import type { D49MapSpec } from './types.js';

/**
 * Short Lesson 1: Rescue vs Annihilation on Wooded Heights.
 * Small 40 vs 40 skirmish demonstrating that extracting the stranded scouts
 * wins faster and preserves more troops than chasing enemy infantry.
 */
export const LESSON_RESCUE_VS_ANNIHILATION: D49MapSpec = {
  ...MAP_WOODED_HEIGHTS,
  id: 'd49_lesson_rescue',
  name: 'Lesson: Rescue on the Ridge',
  category: 'lesson',
  lessonGoal:
    'Extract the stranded ridge camp rather than fighting an unnecessary war of attrition in the trees.',
  maxTicks: 480,
  side0Squads: [
    makeSquad('s0_scout_lead', 'scout', 15, -55, 110),
    makeSquad('s0_inf_guard', 'infantry', 15, 55, 110),
    makeSquad('s0_cap', 'captive', 10, 0, 120),
  ],
  side1Squads: [
    makeSquad('s1_scout_lead', 'scout', 15, 55, -110),
    makeSquad('s1_inf_guard', 'infantry', 15, -55, -110),
    makeSquad('s1_cap', 'captive', 10, 0, -120),
  ],
  zones: [
    { id: 'wh_rescue', label: 'Stranded Ridge Camp', x: 0, z: 0, radius: 34, kind: 'primary', dwellTicks: 22 },
    { id: 'wh_extract', label: 'South Tree-Line Extract', x: -100, z: 95, radius: 30, kind: 'extraction', dwellTicks: 14 },
    { id: 'wh_watch', label: 'High Canopy Watch', x: 100, z: -95, radius: 28, kind: 'secondary', dwellTicks: 14 },
    { id: 'wh_withdraw_s0', label: 'South Valley Road', x: 0, z: 215, radius: 36, kind: 'withdrawal_s0' },
    { id: 'wh_withdraw_s1', label: 'North Valley Road', x: 0, z: -215, radius: 36, kind: 'withdrawal_s1' },
  ],
  victoryPaths: [
    { ...MAP_WOODED_HEIGHTS.victoryPaths[0], targetValue: 22 },
    { ...MAP_WOODED_HEIGHTS.victoryPaths[1], targetValue: 2 },
  ],
};

/**
 * Short Lesson 2: Orderly Withdrawal on Broken Crossing.
 * Teaches that when a holding force faces collapse, withdrawing in good order
 * to the friendly rally bank preserves troops, supply, and score over rout.
 */
export const LESSON_ORDERLY_WITHDRAWAL: D49MapSpec = {
  ...MAP_BROKEN_CROSSING,
  id: 'd49_lesson_withdrawal',
  name: 'Lesson: Orderly Withdrawal',
  category: 'lesson',
  lessonGoal:
    'Recognize an unfavorable crossing and withdraw in good order to preserve army strength and supplies.',
  symmetry: 'asymmetric',
  maxTicks: 460,
  side0Resources: 450,
  side1Resources: 450,
  side0Squads: [
    makeSquad('s0_rear_c', 'infantry', 24, 0, 125),
    makeSquad('s0_rear_w', 'scout', 16, -90, 135),
  ],
  side1Squads: [
    makeSquad('s1_assault_c', 'infantry', 60, 0, -95),
    makeSquad('s1_assault_w', 'cavalry', 30, -100, -105),
    makeSquad('s1_assault_e', 'cavalry', 30, 100, -105),
  ],
  zones: [
    { id: 'bc_bridge', label: 'Central Broken Bridge', x: 0, z: 0, radius: 32, kind: 'primary', dwellTicks: 30 },
    { id: 'bc_ford_w', label: 'West Shallow Ford', x: -135, z: -70, radius: 28, kind: 'secondary', dwellTicks: 20 },
    { id: 'bc_ford_e', label: 'East Breakthrough Bank', x: 135, z: 70, radius: 28, kind: 'secondary', dwellTicks: 20 },
    { id: 'bc_withdraw_s0', label: 'South Rally Bank', x: 0, z: 220, radius: 38, kind: 'withdrawal_s0' },
    { id: 'bc_withdraw_s1', label: 'North Rally Bank', x: 0, z: -220, radius: 38, kind: 'withdrawal_s1' },
  ],
  victoryPaths: [
    { ...MAP_BROKEN_CROSSING.victoryPaths[0], targetValue: 30 },
    { ...MAP_BROKEN_CROSSING.victoryPaths[1], targetValue: 2 },
  ],
};

/**
 * Short Lesson 3: Two Paths in Town.
 * Demonstrates choosing between fighting for the central market square
 * or sweeping open flanks to secure both outer gates.
 */
export const LESSON_TWO_PATHS_TOWN: D49MapSpec = {
  ...MAP_TOWN,
  id: 'd49_lesson_two_paths_town',
  name: 'Lesson: Two Paths in Town',
  category: 'lesson',
  lessonGoal:
    'Either contest the central market square head-on or use mounted speed on the flanks to open both town gates.',
  maxTicks: 480,
  side0Squads: [
    makeSquad('s0_inf_main', 'infantry', 20, 0, 170),
    makeSquad('s0_cav_w', 'cavalry', 15, -195, 155),
    makeSquad('s0_cav_e', 'cavalry', 15, 195, 155),
  ],
  side1Squads: [
    makeSquad('s1_inf_main', 'infantry', 20, 0, -170),
    makeSquad('s1_cav_w', 'cavalry', 15, 195, -155),
    makeSquad('s1_cav_e', 'cavalry', 15, -195, -155),
  ],
  zones: [
    { id: 'tw_square', label: 'Central Market Square', x: 0, z: 0, radius: 30, kind: 'primary', dwellTicks: 24 },
    { id: 'tw_flank_w', label: 'West Town Gate', x: -195, z: 0, radius: 30, kind: 'secondary', dwellTicks: 16 },
    { id: 'tw_flank_e', label: 'East Town Gate', x: 195, z: 0, radius: 30, kind: 'secondary', dwellTicks: 16 },
    { id: 'tw_withdraw_s0', label: 'South Commons', x: 0, z: 220, radius: 36, kind: 'withdrawal_s0' },
    { id: 'tw_withdraw_s1', label: 'North Commons', x: 0, z: -220, radius: 36, kind: 'withdrawal_s1' },
  ],
  victoryPaths: [
    { ...MAP_TOWN.victoryPaths[0], targetValue: 24 },
    { ...MAP_TOWN.victoryPaths[1], targetValue: 2 },
  ],
};

/**
 * 3,000-Person Showcase: Salt Road Run (1,500 vs 1,500).
 * Exercises large-scale supply corridor escort vs flank raiding at 3,000 total represented personnel.
 */
export const SHOWCASE_SALT_ROAD_3000: D49MapSpec = {
  ...MAP_SUPPLY_CORRIDOR,
  id: 'd49_showcase_salt_road_3000',
  name: 'Salt Road Run (3,000-Person Showcase)',
  category: 'showcase_3000',
  forceRatioLabel: '1,500 vs 1,500 (3,000 total)',
  maxTicks: 1000,
  side0Resources: 1500,
  side1Resources: 1500,
  side0Squads: [
    makeSquad('s0_esc_vanguard', 'escort', 450, 0, 200),
    makeSquad('s0_esc_rear', 'infantry', 450, 0, 260),
    makeSquad('s0_wagon_1', 'wagon', 50, -30, 230),
    makeSquad('s0_wagon_2', 'wagon', 50, 30, 230),
    makeSquad('s0_cav_w', 'cavalry', 250, -165, 195),
    makeSquad('s0_raider_e', 'raider', 250, 165, 195),
  ],
  side1Squads: [
    makeSquad('s1_esc_vanguard', 'escort', 450, 0, -200),
    makeSquad('s1_esc_rear', 'infantry', 450, 0, -260),
    makeSquad('s1_wagon_1', 'wagon', 50, 30, -230),
    makeSquad('s1_wagon_2', 'wagon', 50, -30, -230),
    makeSquad('s1_cav_w', 'cavalry', 250, 165, -195),
    makeSquad('s1_raider_e', 'raider', 250, -165, -195),
  ],
};

/**
 * Asymmetric Challenge: Ironthroat Gate (960 Attackers vs 240 Defenders — 4:1 ratio).
 * Tests breakthrough against fortified chokepoint, flank switchback seizure, and orderly withdrawal.
 */
export const CHALLENGE_IRONTHROAT_ASYMMETRIC: D49MapSpec = {
  ...MAP_NARROW_PASS,
  id: 'd49_challenge_ironthroat_asym',
  name: 'Ironthroat Gate (4:1 Asymmetric Challenge)',
  category: 'asymmetric_challenge',
  symmetry: 'asymmetric',
  forceRatioLabel: '960 Attackers vs 240 Defenders (4:1)',
  maxTicks: 900,
  side0Resources: 900,
  side1Resources: 600,
  side0Squads: [
    makeSquad('s0_assault_c', 'infantry', 480, 0, 150),
    makeSquad('s0_flank_w', 'raider', 240, -170, 135),
    makeSquad('s0_flank_e', 'raider', 240, 170, 135),
  ],
  side1Squads: [
    makeSquad('s1_gar_gate', 'garrison', 120, 0, 12),
    makeSquad('s1_gar_w', 'garrison', 60, -170, -10),
    makeSquad('s1_gar_e', 'garrison', 60, 170, -10),
  ],
};

export const D49_LESSON_CONFIGS: readonly D49MapSpec[] = [
  LESSON_RESCUE_VS_ANNIHILATION,
  LESSON_ORDERLY_WITHDRAWAL,
  LESSON_TWO_PATHS_TOWN,
];

export const D49_ALL_SCENARIOS: readonly D49MapSpec[] = [
  ...D49_CORE_MAPS,
  ...D49_LESSON_CONFIGS,
  SHOWCASE_SALT_ROAD_3000,
  CHALLENGE_IRONTHROAT_ASYMMETRIC,
];

export const D49_SCENARIO_BY_ID: ReadonlyMap<string, D49MapSpec> = new Map(
  D49_ALL_SCENARIOS.map((m) => [m.id, m]),
);
