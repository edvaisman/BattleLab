import {
  OPPONENT_PROFILE_IDS,
  type OpponentProfileConfig,
  type OpponentProfileId,
} from './types.js';

/**
 * Five distinct opponent profiles driven by the EXACT same lawful decision rules.
 * Recognizable purely by their measured choice distributions under identical inputs.
 */
export const OPPONENT_PROFILES: Record<OpponentProfileId, OpponentProfileConfig> = {
  cautious_warden: {
    id: 'cautious_warden',
    label: 'Cautious Warden',
    actionBias: {
      scout: 0.25,
      feint: -0.35,
      probe: -0.15,
      screen: 0.65,
      reserve: 0.50,
      coordinated_attack: -0.45,
      withdraw: 0.60,
    },
    observationHalfLifeTicks: 50,
    attackConfidenceThreshold: 0.72,
    withdrawAttritionThreshold: 0.28,
    maxFreshAgeTicks: 30,
    memoryWeight: 0.85,
    deceptionSkepticism: 1.25,
    contradictionPenalty: 1.35,
    tieBreakNoise: 0,
  },
  bold_opportunist: {
    id: 'bold_opportunist',
    label: 'Bold Opportunist',
    actionBias: {
      scout: -0.30,
      feint: 0.15,
      probe: 0.45,
      screen: -0.20,
      reserve: -0.40,
      coordinated_attack: 0.75,
      withdraw: -0.55,
    },
    observationHalfLifeTicks: 70,
    attackConfidenceThreshold: 0.34,
    withdrawAttritionThreshold: 0.62,
    maxFreshAgeTicks: 55,
    memoryWeight: 0.60,
    deceptionSkepticism: 0.50,
    contradictionPenalty: 0.45,
    tieBreakNoise: 0,
  },
  fox_deceiver: {
    id: 'fox_deceiver',
    label: 'Fox Deceiver',
    actionBias: {
      scout: 0.05,
      feint: 0.85,
      probe: 0.45,
      screen: 0.05,
      reserve: 0.10,
      coordinated_attack: 0.10,
      withdraw: 0.05,
    },
    observationHalfLifeTicks: 40,
    attackConfidenceThreshold: 0.52,
    withdrawAttritionThreshold: 0.42,
    maxFreshAgeTicks: 35,
    memoryWeight: 1.30,
    deceptionSkepticism: 1.45,
    contradictionPenalty: 0.90,
    tieBreakNoise: 0,
  },
  methodical_scout: {
    id: 'methodical_scout',
    label: 'Methodical Scout',
    actionBias: {
      scout: 0.85,
      feint: -0.20,
      probe: 0.20,
      screen: 0.15,
      reserve: 0.45,
      coordinated_attack: -0.20,
      withdraw: 0.10,
    },
    observationHalfLifeTicks: 28,
    attackConfidenceThreshold: 0.76,
    withdrawAttritionThreshold: 0.38,
    maxFreshAgeTicks: 22,
    memoryWeight: 0.95,
    deceptionSkepticism: 1.15,
    contradictionPenalty: 1.55,
    tieBreakNoise: 0,
  },
  counterpunch_tactician: {
    id: 'counterpunch_tactician',
    label: 'Counterpunch Tactician',
    actionBias: {
      scout: 0.10,
      feint: 0.15,
      probe: 0.15,
      screen: 0.45,
      reserve: 0.65,
      coordinated_attack: 0.30,
      withdraw: 0.05,
    },
    observationHalfLifeTicks: 45,
    attackConfidenceThreshold: 0.56,
    withdrawAttritionThreshold: 0.44,
    maxFreshAgeTicks: 36,
    memoryWeight: 1.65,
    deceptionSkepticism: 1.50,
    contradictionPenalty: 1.10,
    tieBreakNoise: 0,
  },
};

export function getOpponentProfile(id: OpponentProfileId): OpponentProfileConfig {
  return OPPONENT_PROFILES[id];
}

export function listOpponentProfiles(): readonly OpponentProfileConfig[] {
  return OPPONENT_PROFILE_IDS.map((id) => OPPONENT_PROFILES[id]);
}
