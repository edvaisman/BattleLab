import {
  createInitialMemory,
  extractAttentionFeatures,
  extractStudentFeatures,
  extractTeacherFeatures,
  summarizeBeliefs,
} from './features.js';
import { countWeights, forwardMlp, softmaxPickAction, targetForAction } from './models.js';
import { D84_TRAINED_WEIGHTS } from './trainedWeights.js';
import type {
  D84Action,
  D84CommanderDecision,
  D84CommanderMemory,
  D84LawfulObservation,
  D84NeuralMlpWeights,
  D88CommanderId,
  D88CommanderProfile,
} from './types.js';

export { createInitialMemory };

export const D88_COMMANDER_IDS: readonly D88CommanderId[] = [
  'attention_memory_trained',
  'teacher_250k_trained',
  'distilled_45k_trained',
  'rules_baseline',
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

export function createTeacherProfile(weights: D84NeuralMlpWeights): D88CommanderProfile {
  return {
    id: 'teacher_250k_trained',
    label: 'Teacher 250k Trained (D84)',
    lineage: 'D84 dev-trained MLP (20->20->8)',
    paramCount: countWeights(weights),
    budgetMsPerDecision: 0.5,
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

export function createDistilledStudentProfile(weights: D84NeuralMlpWeights): D88CommanderProfile {
  return {
    id: 'distilled_45k_trained',
    label: 'Distilled 45k Trained (D84)',
    lineage: 'D84 dev-distilled GRU-lite MLP (16->10->8)',
    paramCount: countWeights(weights),
    budgetMsPerDecision: 0.5,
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

export function createAttentionMemoryProfile(weights: D84NeuralMlpWeights): D88CommanderProfile {
  return {
    id: 'attention_memory_trained',
    label: 'Attention Memory Trained (D84)',
    lineage: 'D84 dev-trained attention-window MLP (24->14->8)',
    paramCount: countWeights(weights),
    budgetMsPerDecision: 0.5,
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

export const D88_COMMANDERS: Record<D88CommanderId, D88CommanderProfile> = {
  attention_memory_trained: createAttentionMemoryProfile(
    D84_TRAINED_WEIGHTS.attention_memory_trained,
  ),
  teacher_250k_trained: createTeacherProfile(D84_TRAINED_WEIGHTS.teacher_250k_trained),
  distilled_45k_trained: createDistilledStudentProfile(
    D84_TRAINED_WEIGHTS.distilled_45k_trained,
  ),
  rules_baseline: {
    id: 'rules_baseline',
    label: 'Rules Baseline (D54)',
    lineage: 'D54 rules_standard_6',
    paramCount: 0,
    budgetMsPerDecision: 0.5,
    isNeuralTrained: false,
    decide: decideRulesBaseline,
  },
};

export function getD88CommanderProfile(id: D88CommanderId): D88CommanderProfile {
  return D88_COMMANDERS[id];
}
