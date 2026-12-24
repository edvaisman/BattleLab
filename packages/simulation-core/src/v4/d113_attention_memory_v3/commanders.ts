import { D97_ATTENTION_V2_BUNDLE } from './attentionV2Weights.js';
import { D113_ATTENTION_V3_BUNDLE } from './attentionV3Weights.js';
import { D93_DISTILLED_V3_BUNDLE } from './distilledV3Weights.js';
import {
  createInitialMemory,
  extractAttentionFeatures,
  extractStudentFeatures,
  summarizeBeliefs,
} from './features.js';
import { countWeights, forwardMlp, softmaxPickAction, targetForAction } from './models.js';
import { D84_TRAINED_WEIGHTS } from './trainedWeights.js';
import type {
  D113CommanderId,
  D113CommanderProfile,
  D84Action,
  D84CommanderDecision,
  D84CommanderMemory,
  D84LawfulObservation,
  D84NeuralMlpWeights,
} from './types.js';

export { createInitialMemory };

export const D113_COMMANDER_IDS: readonly D113CommanderId[] = [
  'attention_memory_v3',
  'attention_memory_v2',
  'attention_memory_trained',
  'distilled_45k_v3',
  'rules_baseline',
];

export function decideRulesBaseline(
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

export function createAttentionMemoryProfile(
  id: D113CommanderId,
  label: string,
  lineage: string,
  rationaleTag: string,
  weights: D84NeuralMlpWeights,
): D113CommanderProfile {
  return {
    id,
    label,
    lineage,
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
        rationaleTag,
      };
    },
  };
}

export function createDistilledV3Profile(weights: D84NeuralMlpWeights): D113CommanderProfile {
  return {
    id: 'distilled_45k_v3',
    label: 'Distilled 45k v3 (D93 Ridge-Balanced)',
    lineage: 'D93 ridge-balanced dev-live-calibrated GRU-lite MLP (16->10->8)',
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
        rationaleTag: 'distilled_45k_v3_ridge_balanced_mlp',
      };
    },
  };
}

export const D113_COMMANDERS: Record<D113CommanderId, D113CommanderProfile> = {
  attention_memory_v3: createAttentionMemoryProfile(
    'attention_memory_v3',
    'Attention Memory v3 (D113 Long-Horizon Self-Play ES)',
    'D113 dev-only long-horizon live BattleSimulation ES-refined attention-window MLP (24->14->8)',
    'attention_memory_v3_selfplay_es_mlp',
    D113_ATTENTION_V3_BUNDLE.weights,
  ),
  attention_memory_v2: createAttentionMemoryProfile(
    'attention_memory_v2',
    'Attention Memory v2 (D97 Self-Play ES)',
    'D97 dev-only live BattleSimulation ES-refined attention-window MLP (24->14->8)',
    'attention_memory_v2_selfplay_es_mlp',
    D97_ATTENTION_V2_BUNDLE.weights,
  ),
  attention_memory_trained: createAttentionMemoryProfile(
    'attention_memory_trained',
    'Attention Memory Trained (D84)',
    'D84 dev-trained attention-window MLP (24->14->8)',
    'attention_memory_trained_mlp',
    D84_TRAINED_WEIGHTS.attention_memory_trained,
  ),
  distilled_45k_v3: createDistilledV3Profile(D93_DISTILLED_V3_BUNDLE.weights),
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

export function getD113CommanderProfile(id: D113CommanderId): D113CommanderProfile {
  return D113_COMMANDERS[id];
}
