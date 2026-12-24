import {
  createInitialMemory,
  extractAttentionFeatures,
  extractStudentFeatures,
  extractTeacherFeatures,
  summarizeBeliefs,
} from './features';
import { countWeights, forwardMlp, softmaxPickAction, targetForAction } from './models';
import { D84_TRAINED_WEIGHTS } from './trainedWeights';
import type {
  D84Action,
  D84CommanderDecision,
  D84CommanderId,
  D84CommanderMemory,
  D84CommanderProfile,
  D84LawfulObservation,
  D84NeuralMlpWeights,
} from './types';

export { createInitialMemory };

export const D84_COMMANDER_IDS: readonly D84CommanderId[] = [
  'rules_baseline',
  'lawful_flanker',
  'lawful_cautious',
  'teacher_250k_trained',
  'distilled_45k_trained',
  'attention_memory_trained',
];

export const D84_TRAINED_COMMANDER_IDS: readonly D84CommanderId[] = [
  'teacher_250k_trained',
  'distilled_45k_trained',
  'attention_memory_trained',
];

function decideRulesBaseline(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  _rng: () => number,
): D84CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estEnemyTotal = Math.max(1, b.left + b.center + b.right);
  const ratio = ownTotal / estEnemyTotal;

  let action: D84Action;
  if (obs.own.supply < 0.38 || obs.own.morale < 0.42) {
    action = 'screen_and_reserve';
  } else if (ratio > 1.15 && obs.theater !== 'river_crossing') {
    action = 'push_center';
  } else if (obs.theater === 'supply_lines' && obs.own.alive[b.weakestFlank] > 180) {
    action = 'interdict_supply';
  } else if (obs.objectiveDelta < -0.05 && ratio >= 0.92) {
    action = b.weakestFlank === 'left' ? 'flank_left' : 'flank_right';
  } else {
    action = 'hold_center';
  }

  memory.lastAction = action;
  return {
    action,
    targetSector: targetForAction(action, b.weakestFlank, b.strongestThreat),
    commitment: ratio > 1.1 ? 0.72 : 0.56,
    rationaleTag: 'rules_threshold',
  };
}

function decideLawfulFlanker(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): D84CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const isSupply = obs.theater === 'supply_lines' ? 1 : 0;
  const isRiver = obs.theater === 'river_crossing' ? 1 : 0;
  const scores = [
    0.05,
    0.18 - 0.25 * isRiver,
    b.weakestFlank === 'left' ? 1.05 + 0.2 * isSupply : 0.35,
    b.weakestFlank === 'right' ? 1.05 + 0.2 * isSupply : 0.35,
    0.68 + 0.25 * isRiver - 0.35 * memory.feintStreak,
    obs.own.supply < 0.30 ? 0.95 : -0.20,
    0.98 * isSupply + 0.48,
    obs.own.totalAlive > 760 ? 0.62 : 0.20,
  ];
  const picked = softmaxPickAction(scores, 0.20, rng);
  if (picked.action === 'feint_and_probe') memory.feintStreak += 1;
  else memory.feintStreak = Math.max(0, memory.feintStreak - 1);
  memory.lastAction = picked.action;
  return {
    action: picked.action,
    targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
    commitment: 0.78,
    rationaleTag: 'lawful_flanker_d51',
  };
}

function decideLawfulCautious(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  rng: () => number,
): D84CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estTotal = Math.max(1, b.left + b.center + b.right);
  const ratio = ownTotal / estTotal;
  const scores = [
    0.95 + (obs.theater === 'river_crossing' ? 0.30 : 0.15) - 0.25 * (obs.objectiveDelta < -0.1 ? 1 : 0),
    ratio > 1.25 ? 0.75 : -0.10,
    0.20 + (b.weakestFlank === 'left' && ratio > 1.05 ? 0.45 : 0),
    0.20 + (b.weakestFlank === 'right' && ratio > 1.05 ? 0.45 : 0),
    0.45 + (b.staleness > 80 ? 0.35 : 0),
    0.85 + (obs.own.supply < 0.55 ? 0.50 : 0) + (obs.own.morale < 0.62 ? 0.40 : 0),
    obs.theater === 'supply_lines' ? 0.62 : 0.10,
    ratio > 1.18 && obs.own.supply > 0.62 ? 0.78 : -0.15,
  ];
  const picked = softmaxPickAction(scores, 0.18, rng);
  memory.lastAction = picked.action;
  return {
    action: picked.action,
    targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
    commitment: ratio > 1.15 ? 0.62 : 0.44,
    rationaleTag: 'lawful_cautious_d51',
  };
}

export function createTeacherProfile(weights: D84NeuralMlpWeights): D84CommanderProfile {
  return {
    id: 'teacher_250k_trained',
    label: 'Teacher 250k Trained (D84)',
    lineage: 'D84 dev-trained MLP (20->20->8)',
    paramCount: countWeights(weights),
    budgetMsPerDecision: 8.0,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      const b = summarizeBeliefs(obs, memory);
      const features = extractTeacherFeatures(obs, memory, b);
      const { logits, commitment } = forwardMlp(weights, features);
      const picked = softmaxPickAction(logits, weights.temperature, rng);
      memory.lastAction = picked.action;
      return {
        action: picked.action,
        targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
        commitment,
        rationaleTag: 'teacher_250k_trained_mlp',
      };
    },
  };
}

export function createDistilledStudentProfile(weights: D84NeuralMlpWeights): D84CommanderProfile {
  return {
    id: 'distilled_45k_trained',
    label: 'Distilled 45k Trained (D84)',
    lineage: 'D84 dev-distilled GRU-lite MLP (16->10->8)',
    paramCount: countWeights(weights),
    budgetMsPerDecision: 3.0,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      const b = summarizeBeliefs(obs, memory);
      const features = extractStudentFeatures(obs, memory, b);
      const { logits, commitment } = forwardMlp(weights, features);
      const picked = softmaxPickAction(logits, weights.temperature, rng);
      memory.lastAction = picked.action;
      return {
        action: picked.action,
        targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
        commitment,
        rationaleTag: 'distilled_45k_trained_gru_mlp',
      };
    },
  };
}

export function createAttentionMemoryProfile(weights: D84NeuralMlpWeights): D84CommanderProfile {
  return {
    id: 'attention_memory_trained',
    label: 'Attention Memory Trained (D84)',
    lineage: 'D84 dev-trained attention-window MLP (24->14->8)',
    paramCount: countWeights(weights),
    budgetMsPerDecision: 6.0,
    isNeuralTrained: true,
    decide(obs, memory, rng) {
      const b = summarizeBeliefs(obs, memory);
      const { features, attWeakFlank } = extractAttentionFeatures(obs, memory, b);
      const { logits, commitment } = forwardMlp(weights, features);
      const picked = softmaxPickAction(logits, weights.temperature, rng);
      memory.lastAction = picked.action;
      return {
        action: picked.action,
        targetSector: targetForAction(picked.action, attWeakFlank, b.strongestThreat),
        commitment,
        rationaleTag: 'attention_memory_trained_mlp',
      };
    },
  };
}

export const D84_COMMANDERS: Record<D84CommanderId, D84CommanderProfile> = {
  rules_baseline: {
    id: 'rules_baseline',
    label: 'Rules Baseline (D54)',
    lineage: 'D54 rules_standard_6',
    paramCount: 0,
    budgetMsPerDecision: 2.0,
    isNeuralTrained: false,
    decide: decideRulesBaseline,
  },
  lawful_flanker: {
    id: 'lawful_flanker',
    label: 'Lawful Flanker (D51)',
    lineage: 'D51 fox_deceiver/bold_opportunist',
    paramCount: 0,
    budgetMsPerDecision: 2.5,
    isNeuralTrained: false,
    decide: decideLawfulFlanker,
  },
  lawful_cautious: {
    id: 'lawful_cautious',
    label: 'Lawful Cautious (D51)',
    lineage: 'D51 cautious_warden',
    paramCount: 0,
    budgetMsPerDecision: 2.5,
    isNeuralTrained: false,
    decide: decideLawfulCautious,
  },
  teacher_250k_trained: createTeacherProfile(D84_TRAINED_WEIGHTS.teacher_250k_trained),
  distilled_45k_trained: createDistilledStudentProfile(D84_TRAINED_WEIGHTS.distilled_45k_trained),
  attention_memory_trained: createAttentionMemoryProfile(D84_TRAINED_WEIGHTS.attention_memory_trained),
};

export function getCommanderProfile(id: D84CommanderId): D84CommanderProfile {
  return D84_COMMANDERS[id];
}
