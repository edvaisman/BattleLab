import type {
  ExcludedMechanicRecord,
  LeagueOpponent,
  LeagueScenario,
} from './types.js';

/**
 * Curated league of current, retired, and unorthodox BattleLab opponents.
 * All modes come verbatim from `@battlelab/scenario-schema` GENERAL_MODES.
 */
export const LEAGUE_OPPONENTS: readonly LeagueOpponent[] = [
  // Current baseline & flagship agents
  {
    mode: 'balanced-v1',
    category: 'current',
    label: 'Balanced v1',
    traitSummary: 'Default symmetric posture balancing center and flanks.',
  },
  {
    mode: 'disciplined-v1',
    category: 'current',
    label: 'Disciplined v1',
    traitSummary: 'Low-variance holding doctrine resisting early overcommitment.',
  },
  {
    mode: 'maneuvering-v1',
    category: 'current',
    label: 'Maneuvering v1',
    traitSummary: 'Shifts reserves laterally in response to delivered flank reports.',
  },
  {
    mode: 'neon-113-v2',
    category: 'current',
    label: 'Neon 113K v2',
    traitSummary: 'Current Neon neural commander trained for delayed control scoring.',
  },
  // Retired / legacy agents
  {
    mode: 'fair',
    category: 'retired',
    label: 'Fair (Legacy)',
    traitSummary: 'Retired report-bounded rule commander without modern profile doctrine.',
  },
  {
    mode: 'command-rules',
    category: 'retired',
    label: 'Command Rules (Legacy)',
    traitSummary: 'Retired deterministic command-chain rule set.',
  },
  {
    mode: 'neural-v1',
    category: 'retired',
    label: 'Neural v1 (Legacy)',
    traitSummary: 'First-generation neural baseline retired in favor of v2/Neon.',
  },
  // Unorthodox / asymmetric opponents
  {
    mode: 'daring-v1',
    category: 'unorthodox',
    label: 'Daring v1',
    traitSummary: 'Aggressively chases flank threats and commits reserves early.',
  },
  {
    mode: 'economical-v1',
    category: 'unorthodox',
    label: 'Economical v1',
    traitSummary: 'Hoards strength and avoids attrition until late phases.',
  },
  {
    mode: 'mix-pair-113-v1',
    category: 'unorthodox',
    label: 'Original HQ · 113K Field',
    traitSummary: 'Hybrid mismatch pairing legacy HQ policy with Neon 113K deputies.',
  },
  {
    mode: 'mix-113-pair-v1',
    category: 'unorthodox',
    label: '113K HQ · Original Field',
    traitSummary: 'Inverted hybrid pairing Neon 113K HQ with legacy field deputies.',
  },
] as const;

/**
 * Standard and unusual scenarios for searching delayed-payoff surprises.
 * All IDs correspond to real `profileGame()` boards in `@battlelab/scenario-schema`.
 */
export const LEAGUE_SCENARIOS: readonly LeagueScenario[] = [
  {
    id: 'v4_supply_lines',
    label: 'Supply Lines (Two Depots, Three Fronts)',
    unusual: true,
    tacticalPressure:
      'Multiple control axes create delayed trade-offs between early attrition and late depot dominance.',
  },
  {
    id: 'v4_wooded_valley',
    label: 'The Wooded Valley',
    unusual: true,
    tacticalPressure:
      'Wooded ridges disrupt sightlines and amplify report lag, rewarding patience and reserves.',
  },
  {
    id: 'v4_open_steppe',
    label: 'The Open Steppe',
    unusual: false,
    tacticalPressure:
      'High-mobility open plains punish poorly timed pullbacks and reward flank diversions.',
  },
  {
    id: 'v3_contested_ridge',
    label: 'The Contested Ridge',
    unusual: false,
    tacticalPressure:
      'Elevation gradient forces sharp trade-offs between contesting early vs. preserving spears.',
  },
  {
    id: 'v3_mixed_crossing',
    label: 'Mixed Crossing (River Approaches)',
    unusual: true,
    tacticalPressure:
      'Chokepoint river approaches delay reinforcements and punish premature commitment.',
  },
] as const;

/**
 * Explicit exclusions required by Delivery 58.
 */
export const EXCLUDED_MECHANICS: readonly ExcludedMechanicRecord[] = [
  {
    kind: 'scoring_exploit',
    rule: 'Reject any candidate that abuses objective tick-boundary glitches, degenerate zero-combat stalls, or invalid victory paths.',
    enforcement: 'Evaluated on standard cumulative/control-tick outcomes using real BattleSimulation termination.',
  },
  {
    kind: 'hidden_knowledge',
    rule: 'Zero access to unspotted enemy formation IDs, exact hidden counts, or private council state.',
    enforcement: 'Verified via fairGeneralView(sim, side) fog-of-war audit at decisionTick plus own-side-only target check.',
  },
  {
    kind: 'scripted_moves',
    rule: 'No hardcoded opponent-oracle responses or engine hook overrides.',
    enforcement: 'Every candidate and alternative consists strictly of ordinary legal DIRECTIVES queued through sim.mission.queue().',
  },
] as const;
