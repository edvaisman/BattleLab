import { contestedRidge } from './contested.js';
import { FIELD_RULES, type ScenarioV1 } from './types.js';

/**
 * V4 mixed-force transfer scenario: The Wooded Valley (3,000 people).
 * Uses the exact same 1,500-vs-1,500 mirrored mixed roster as The Contested
 * Ridge on a forested valley with a central road corridor and wooded high
 * ground on both flanks. Tests cover withdrawal, flank turns, and heavy
 * cavalry cycling around real forest cover without altering legacy V3 scenes.
 */
export function woodedValley(seed = 18120000): ScenarioV1 {
  const base = contestedRidge(seed);
  return {
    ...base,
    id: 'v4_wooded_valley',
    mission: { ...base.mission!, commandRules: FIELD_RULES },
    name: 'The Wooded Valley',
    description:
      'Two armies of 1,500 fight for the valley road. Watch for archers on the slopes and cavalry turning in from the woods.',
    terrain: {
      preset: 'forested_valley',
      size: 'large',
      seed: 10025,
      hillHeight: 0.45,
      forestDensity: 0.45,
      riverWidth: 0,
      fortificationStrength: 0,
    },
  };
}

/**
 * V4 mixed-force transfer scenario: The Open Steppe (3,000 people).
 * Uses the exact same 1,500-vs-1,500 mirrored mixed roster on flat open plains
 * with wide maneuver lanes, isolating pure flanking, relief timing, and heavy
 * cavalry cycling without hill or river constraints.
 */
export function openSteppe(seed = 18130000): ScenarioV1 {
  const base = contestedRidge(seed);
  return {
    ...base,
    id: 'v4_open_steppe',
    name: 'The Open Steppe',
    description:
      'Two armies of 1,500 fight for an open plain. Riders have room for a second charge, but the infantry have little cover.',
    terrain: {
      preset: 'open_plains',
      size: 'large',
      seed: 10035,
      hillHeight: 0.15,
      forestDensity: 0,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    mission: { ...base.mission!, commandRules: FIELD_RULES, radius: 68 },
  };
}
