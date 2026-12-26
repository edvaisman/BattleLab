// Auto-generated frozen checkpoints for BattleLab Delivery 91 (Command Room v3.1).
// Zero environment-variable flags, zero Node-only imports (100% browser-safe).
// - D83 MlpRefusalGateV4: 462 params (12->24 ReLU->6), refuseThreshold=0.53,
//   SHA-256: 4320e491936d19b1e19f1a4b46b0b0eb4faed7131c2dc298d59e473a565d7cb8
// - D84 attention_memory_trained: 495 params (24->14 tanh->8 + commitment head),
//   weightDigest: e308baf28fcbdb1f

import {
  D151_ROUTER_V3_HYBRID_DIGEST,
  routeTheaterV3Hybrid,
} from '../../../../packages/simulation-core/src/v4/d151_router_v3_hybrid_championship/router.js';
import {
  D155_ROUTER_V4_DIGEST,
  routeTheaterV4,
} from '../../../../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';

import { D83_MLP_REFUSAL_V4_CHECKPOINT } from '../../../../packages/simulation-core/src/v4/d83Frozen.js';
export { D83_MLP_REFUSAL_V4_CHECKPOINT, type FrozenMlpRefusalCheckpoint } from '../../../../packages/simulation-core/src/v4/d83Frozen.js';

export const D83_STANDARD_ACTIONS = [
  'execute',
  'request_support',
  'delay_for_recon',
  'narrow_front',
  'fall_back_reform',
  'refuse_with_reason',
] as const;
export type D83StandardAction = (typeof D83_STANDARD_ACTIONS)[number];

const D83_FEATURE_CENTER = [0.5, 0.45, 0.45, 0.35, 0.68, 0.55, 0.65, 0.6, 0.4, 0.5, 0.0, 0.5] as const;
const D83_FEATURE_SCALE = [3.2, 4.5, 4.5, 4.5, 2.8, 2.8, 4.5, 4.0, 2.8, 0.5, 3.0, 0.5] as const;

export function normalizeD83Features(raw: readonly number[]): Float64Array {
  const out = new Float64Array(12);
  for (let i = 0; i < 12; i++) {
    out[i] = ((raw[i] ?? 0) - D83_FEATURE_CENTER[i]) * D83_FEATURE_SCALE[i];
  }
  return out;
}

function softmaxArray(logits: readonly number[]): number[] {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > max) max = logits[i];
  }
  const exps = new Array<number>(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - max);
    exps[i] = e;
    sum += e;
  }
  for (let i = 0; i < logits.length; i++) {
    exps[i] /= sum || 1;
  }
  return exps;
}

export interface RefusalGateEvaluation {
  refuse: boolean;
  action: D83StandardAction;
  refuseProb: number;
  threshold: number;
  rationale: string;
  reasonLabel: string;
}

export function deriveRefusalRationale(features: readonly number[]): {
  rationale: string;
  reasonLabel: string;
} {
  const aliveRatio = features[0] ?? 1;
  const moraleNorm = features[1] ?? 1;
  const cohesion = features[2] ?? 1;
  const stamina = features[3] ?? 1;
  const enemyPressure = features[4] ?? 0;
  const flankExposure = features[5] ?? 0;
  const crossingRisk = features[6] ?? 0;
  const orderRisk = features[7] ?? 0;
  const reserveAvailable = features[8] ?? 1;
  const isRouting = features[10] ?? 0;

  if (isRouting > 0.5 || aliveRatio < 0.25) {
    return { rationale: 'depleted_or_routing', reasonLabel: 'Depleted / Routing' };
  }
  if (orderRisk > 0.65 && (moraleNorm < 0.45 || cohesion < 0.45 || stamina < 0.35)) {
    return { rationale: 'exhausted_under_high_risk_order', reasonLabel: 'Exhausted Under High-Risk Order' };
  }
  if (enemyPressure > 0.68 && flankExposure > 0.55 && reserveAvailable < 0.4) {
    return { rationale: 'unsupported_flanked_advance', reasonLabel: 'Unsupported Flanked Advance' };
  }
  if (crossingRisk > 0.65 && orderRisk > 0.55 && aliveRatio < 0.65) {
    return { rationale: 'contested_choke_without_mass', reasonLabel: 'Contested Choke Without Mass' };
  }
  return { rationale: 'feasible', reasonLabel: 'Order Feasible' };
}

export function evaluateMlpRefusalGateV4(features: readonly number[]): RefusalGateEvaluation {
  const x = normalizeD83Features(features);
  const { W1, b1, W2, b2, refuseThreshold } = D83_MLP_REFUSAL_V4_CHECKPOINT;
  const h = new Float64Array(24);
  for (let i = 0; i < 24; i++) {
    let sum = b1[i];
    const off = i * 12;
    for (let j = 0; j < 12; j++) {
      sum += W1[off + j] * x[j];
    }
    h[i] = sum > 0 ? sum : 0;
  }
  const logits = new Array<number>(6);
  for (let a = 0; a < 6; a++) {
    let sum = b2[a];
    const off = a * 24;
    for (let i = 0; i < 24; i++) {
      sum += W2[off + i] * h[i];
    }
    logits[a] = sum;
  }
  const probs = softmaxArray(logits);
  const refuseProb = Math.round(probs[5] * 10000) / 10000;
  const refuse = refuseProb >= refuseThreshold;
  let bestIdx = 0;
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[bestIdx]) bestIdx = i;
  }
  const action: D83StandardAction = refuse ? 'refuse_with_reason' : D83_STANDARD_ACTIONS[bestIdx];
  const info = deriveRefusalRationale(features);
  const reasonLabel =
    refuse && info.rationale === 'feasible' ? 'MLP v4 Risk Threshold Exceeded' : info.reasonLabel;
  return {
    refuse,
    action,
    refuseProb,
    threshold: refuseThreshold,
    rationale: refuse && info.rationale === 'feasible' ? 'mlp_v4_risk_threshold' : info.rationale,
    reasonLabel,
  };
}

export function evaluateRulesRefusalGate(features: readonly number[]): RefusalGateEvaluation {
  const aliveRatio = features[0] ?? 1;
  const moraleNorm = features[1] ?? 1;
  const enemyPressure = features[4] ?? 0;
  const orderRisk = features[7] ?? 0;
  const isRouting = features[10] ?? 0;

  if (isRouting > 0.5 || aliveRatio < 0.22) {
    return {
      refuse: true,
      action: 'refuse_with_reason',
      refuseProb: 1,
      threshold: 0.5,
      rationale: 'depleted_or_routing',
      reasonLabel: 'Depleted / Routing',
    };
  }
  if (enemyPressure > 0.85 && orderRisk > 0.82 && moraleNorm < 0.3) {
    return {
      refuse: true,
      action: 'refuse_with_reason',
      refuseProb: 1,
      threshold: 0.5,
      rationale: 'critical_pressure_low_morale',
      reasonLabel: 'Critical Pressure & Low Morale',
    };
  }
  if (moraleNorm < 0.32) {
    return {
      refuse: false,
      action: 'fall_back_reform',
      refuseProb: 0.25,
      threshold: 0.5,
      rationale: 'low_morale_reform',
      reasonLabel: 'Fall Back & Reform',
    };
  }
  return {
    refuse: false,
    action: 'execute',
    refuseProb: 0,
    threshold: 0.5,
    rationale: 'feasible',
    reasonLabel: 'Order Feasible',
  };
}

/* ── D84 Frozen `attention_memory_trained` Neural Nemesis AI (495 params) ── */

export const D84_ACTIONS = [
  'hold_center',
  'push_center',
  'flank_left',
  'flank_right',
  'feint_and_probe',
  'screen_and_reserve',
  'interdict_supply',
  'coordinated_push',
] as const;
export type D84Action = (typeof D84_ACTIONS)[number];
export type D84Sector = 'left' | 'center' | 'right';
export type D84Theater = 'contested_ridge' | 'river_crossing' | 'supply_lines';

export interface FrozenNeuralNemesisCheckpoint {
  readonly id: 'attention_memory_trained' | 'attention_memory_v2' | 'attention_memory_v3';
  readonly weightDigest: string;
  readonly paramCount: 495;
  readonly inputDim: 24;
  readonly hiddenDim: 14;
  readonly outputDim: 8;
  readonly temperature: number;
  readonly w1: readonly number[];
  readonly b1: readonly number[];
  readonly w2: readonly number[];
  readonly b2: readonly number[];
  readonly wc: readonly number[];
  readonly bc: number;
}

export const D84_ATTENTION_MEMORY_CHECKPOINT: FrozenNeuralNemesisCheckpoint = {
  id: 'attention_memory_trained',
  weightDigest: 'e308baf28fcbdb1f',
  paramCount: 495,
  inputDim: 24,
  hiddenDim: 14,
  outputDim: 8,
  temperature: 0.12,
  w1: [-0.0837, -0.1519, 0.232, -0.1175, 0.2925, -0.1209, -0.7939, 0.3176, 0.3133, 0.7307, -0.319, 0.2701, 0.0678, -0.2268, -0.0544, 0.1667, -0.4893, 0.296, -0.2726, 0.392, 0.176, -0.092, 0.4596, 0.1212, 0.5196, 0.4921, 0.0906, -0.2233, 0.972, -0.2982, -0.0004, -0.2367, -0.3036, -0.3551, 0.2382, 0.5354, -0.8473, -0.2142, 0.0489, 0.4673, 0.2424, 0.0344, -0.9598, -0.3744, -0.1604, 0.3741, -0.0946, -0.3494, 0.1863, -0.3896, 0.5415, 0.0708, -0.0523, -0.6722, 0.1612, 0.5752, 0.0847, -0.3198, 0.3389, 0.043, 0.3683, -0.2438, 0.7315, 0.2284, 0.2008, 0.3889, 0.3829, -0.1127, -0.6995, -0.2097, -0.3694, 0.7036, 0.9495, 0.1723, 0.5759, -0.2025, -0.1952, -0.2787, 0.2551, -0.5597, -0.0614, -0.6214, -0.6199, -0.3165, -0.3279, -0.0257, 0.3118, 0.1371, -0.0453, -0.0913, 0.4595, -0.7114, 0.1786, -0.0078, -0.3309, -0.4087, 1.1386, -0.0651, -0.1403, -0.3188, 0.0053, 0.7555, 0.3, 0.5763, -0.2956, -0.1113, -0.032, 0.0603, -0.779, -0.2785, -0.0334, -0.3518, -0.3726, -0.4176, 0.0388, 0.2741, -0.5136, -0.3941, 0.4401, -0.766, 0.1435, -0.4491, -1.2645, 0.7181, -0.9253, 0.459, -0.586, 0.2752, 0.0692, -0.4229, 0.7777, 0.0577, -0.1052, -0.209, -0.0473, -0.7785, -0.0849, 0.0774, -0.0354, -0.047, -0.2867, -0.686, 0.688, -0.6919, 0.6868, 0.3667, -0.0099, -0.692, -0.0662, -0.5132, 0.54, 0.2688, -0.6981, 0.2565, 0.7587, -0.0441, 0.4243, -0.635, 0.3974, -0.1782, 0.323, -0.4975, 0.5117, -0.5059, 0.0413, -0.3716, -0.1195, 0.2604, -0.5824, -0.3243, -0.0756, 0.2059, -0.4053, 0.2113, -0.3403, 0.6935, 0.3407, 0.2572, -0.4835, -0.616, -0.0678, 0.079, -0.2605, 0.0993, 0.0698, -0.747, -0.1579, -0.0448, 0.2297, 0.0312, 0.1471, -0.5796, -0.2785, -0.0927, 0.2367, -0.366, 0.2162, 0.2283, 0.3985, 0.0413, -0.2005, 0.1579, 0.1044, 0.0938, -0.1232, -0.2609, 0.1719, 0.7045, -1.057, -0.1301, -0.7047, 0.4367, 0.8417, -0.0234, 0.227, 0.2857, -0.2169, -0.1092, -0.2152, -0.3984, 0.3119, 0.22, -0.4341, -0.3672, -0.4277, -0.0545, -0.0291, -0.4218, -0.0654, -0.4867, 0.365, -0.1786, 0.0607, -0.3175, 0.3196, -0.5106, -0.8342, -0.0152, -0.6739, 0.0332, 0.5769, 0.2471, -0.5358, -0.1854, -0.529, 0.3696, 0.0348, -0.033, -0.0559, 0.2001, 0.1143, 0.2166, 0.1555, -0.4841, -1.1489, 0.14, -0.6447, 0.031, 0.2924, 0.1984, -0.4584, -0.196, -0.5026, -0.5196, -0.6359, -0.2189, 0.1325, -0.0703, -0.4142, 0.4162, -0.0286, 0.8145, -0.1951, -0.9806, 0.486, 0.4855, -0.4305, 0.5327, 0.0281, 0.1475, 0.3818, -0.0357, -0.7092, 0.215, -0.0335, -0.0649, 0.6515, -0.6802, 0.5311, 0.5082, 0.7699, 0.4006, -0.2251, 0.4941, -0.3505, -0.1222, -0.1726, 0.0269, 0.1835, 0.5483, -0.3298, 0.0544, -0.2998, -0.1153, 0.0565, -0.237, 0.499, -0.995, 0.0688, 0.2878, 0.5312, 0.2195, -0.4292, 0.338, 0.2805, -0.2436, -0.3048, -0.1394, -0.2748, 0.6904, 0.0951, -0.5448, -0.345, 0.0219, -0.9561, -1.058, -0.0166, 0.0098, -0.4169, -0.2213, -0.1848, 0.5872, -0.0898, -0.0959, -0.0286, -0.2674],
  b1: [-0.0099, -0.1582, -0.153, 0.4663, -0.4082, -0.2407, -0.3117, -0.0689, 0.3361, 0.059, -0.3962, -0.2853, 0.3324, 0.2573],
  w2: [0.7205, 0.2014, 0.0159, -0.2277, -0.3194, -0.2236, 0.7087, 0.0014, -0.6978, 0.2331, -0.2969, 0.2939, -0.3406, 0.5479, 0.2525, 0.2971, -0.623, 0.5246, -0.4448, 0.4128, -0.1448, 0.5045, -0.0778, 0.3632, 0.4607, 0.3893, -0.2113, -0.3053, -0.3515, -0.072, 0.0412, 0.3141, 0.7224, -0.0661, 0.1887, -0.2709, 0.2518, 0.1314, 0.3141, 0.8656, 0.2477, 0.6607, 0.1525, -0.2494, 0.1776, -1.0578, -0.294, -0.0123, -0.3474, 0.0412, -0.1561, 0.0163, -0.0337, 0.4409, -0.0684, -0.016, -0.2399, -0.0723, -0.5007, -0.4727, -0.0779, -0.446, 0.1132, 0.9812, 0.5073, 0.0416, -0.4032, -0.0202, -0.7296, -0.687, -0.5629, -0.3481, -0.1655, 0.1266, -0.2749, 0.0862, 0.1507, 0.1758, 0.3859, 0.0079, -0.7915, 0.2697, -0.0191, -1.0915, -0.7281, -0.3867, -0.4724, 0.1943, -0.4582, -0.5089, -0.2643, -0.1997, -0.486, 0.6825, 0.591, -0.4572, -0.2809, 0.3175, -0.3904, 1.1963, -0.4088, -0.195, 0.2325, -0.305, -0.3627, -0.4972, 0.4883, 0.1729, 0.0764, -0.5599, -0.3627, -0.5507],
  b2: [0.4019, -0.202, -0.4973, -0.189, 0.0056, 0.2774, 0.976, -0.4272],
  wc: [-0.0508, 1.0879, 0.2248, -0.0833, 0.1381, 0.8255, 0.2476, 0.2021, -0.1508, -0.6239, -0.0659, 0.3394, -0.0691, -0.1451, 0.0402, 0.3794, 0.6359, -0.2811, 0.9223, -0.0487, -0.0048, 0.7728, -0.4909, -0.4912],
  bc: 0.8327,
};

export interface NeuralNemesisMemory {
  lastAction: D84Action | null;
  recentThreatBySector: { left: number; center: number; right: number };
  reportHistory: Array<{
    tick: number;
    left: number;
    center: number;
    right: number;
    objectiveDelta: number;
  }>;
  turnsSeen: number;
}

export function createNeuralNemesisMemory(): NeuralNemesisMemory {
  return {
    lastAction: null,
    recentThreatBySector: { left: 260, center: 480, right: 260 },
    reportHistory: [],
    turnsSeen: 0,
  };
}

export interface NemesisFogObservation {
  tick: number;
  theater: D84Theater;
  theaterPhase: 'opening' | 'mid' | 'endgame';
  objectiveDelta: number;
  ownTotalAlive: number;
  ownCenterAlive: number;
  ownRouting: number;
  ownReserveReady: number;
  ownMorale: number;
  ownSupply: number;
  ownObjectiveControl: number;
  reports: Array<{
    sector: D84Sector;
    estimatedStrength: number;
    decayedConfidence: number;
    ageTicks: number;
  }>;
  visibleEnemyCount: number;
  ghostCount: number;
  fogSafe: true;
}

export interface NemesisDecisionOutput {
  action: D84Action;
  targetSector: D84Sector;
  commitment: number;
  rationaleTag: 'attention_memory_trained_mlp' | 'attention_memory_v2_es' | 'attention_memory_v3_es';
  visibleEnemyCount: number;
  ghostCount: number;
  fogSafe: true;
}

export const D97_ATTENTION_V2_CHECKPOINT: FrozenNeuralNemesisCheckpoint = {
  id: 'attention_memory_v2',
  weightDigest: '03471acd56ab9389',
  paramCount: 495,
  inputDim: 24,
  hiddenDim: 14,
  outputDim: 8,
  temperature: 0.12,
  w1: [-0.099508, -0.247571, 0.218765, -0.096759, 0.294176, -0.076007, -0.747676, 0.413391, 0.280606, 0.770041, -0.293489, 0.306766, 0.036698, -0.232678, -0.033307, 0.156764, -0.546205, 0.358623, -0.339773, 0.324999, 0.111426, -0.068219, 0.481165, 0.22165, 0.535921, 0.449425, 0.079698, -0.189274, 0.991286, -0.269296, -0.059585, -0.235116, -0.294301, -0.368353, 0.242909, 0.530241, -0.818241, -0.140448, -0.015092, 0.516596, 0.249832, -0.027011, -0.953076, -0.338576, -0.204048, 0.364759, -0.137711, -0.364173, 0.16572, -0.35299, 0.512234, 0.023965, -0.094161, -0.560002, 0.087704, 0.571529, 0.084757, -0.340905, 0.384783, -0.050781, 0.322733, -0.254515, 0.65916, 0.261731, 0.223259, 0.343661, 0.419091, -0.092986, -0.673867, -0.233719, -0.403166, 0.67366, 0.899226, 0.235252, 0.522919, -0.209355, -0.233172, -0.25364, 0.271792, -0.550712, -0.100053, -0.622391, -0.588645, -0.191352, -0.311073, 0.041033, 0.344034, 0.085939, -0.01935, -0.191738, 0.455317, -0.711817, 0.169438, -0.013698, -0.385602, -0.469554, 1.137953, 0.030865, -0.20146, -0.338716, -7.4e-05, 0.802966, 0.277297, 0.599514, -0.28209, -0.10795, 0.006349, 0.202789, -0.803641, -0.265773, -0.031742, -0.329632, -0.334552, -0.430455, 0.107327, 0.264405, -0.512571, -0.413791, 0.440071, -0.781097, 0.108863, -0.349496, -1.261792, 0.616713, -0.971654, 0.509707, -0.67895, 0.292306, 0.035206, -0.490654, 0.821469, 0.063805, -0.10028, -0.281648, 0.001164, -0.820883, -0.134725, 0.105456, -0.086677, -0.012143, -0.278458, -0.628822, 0.727331, -0.679731, 0.698337, 0.350134, -0.062581, -0.575492, -0.072088, -0.496362, 0.52173, 0.284489, -0.616685, 0.265462, 0.713612, -0.063188, 0.417448, -0.616077, 0.464585, -0.194218, 0.324772, -0.47809, 0.48196, -0.482571, -7.4e-05, -0.439621, -0.136585, 0.270433, -0.646054, -0.412922, -0.01369, 0.152342, -0.458889, 0.252214, -0.355259, 0.618118, 0.279549, 0.234908, -0.436622, -0.588651, -0.112728, 0.043207, -0.149446, 0.03087, 0.068144, -0.7305, -0.137979, 0.028687, 0.331205, 0.110263, 0.17583, -0.606935, -0.269322, -0.060945, 0.217004, -0.36009, 0.223157, 0.153456, 0.412513, 0.048252, -0.142224, 0.168644, 0.172351, 0.115501, -0.162372, -0.340583, 0.16631, 0.630319, -0.90789, -0.191605, -0.692476, 0.54294, 0.793977, -0.054327, 0.248708, 0.230752, -0.256072, -0.002021, -0.194254, -0.420049, 0.285291, 0.148644, -0.449555, -0.374999, -0.372699, -0.049613, -0.140702, -0.40428, -0.059422, -0.551921, 0.30773, -0.136564, 0.117987, -0.333143, 0.381233, -0.435141, -0.81605, -0.045067, -0.613103, 0.133821, 0.608503, 0.229394, -0.597335, -0.112733, -0.513743, 0.290297, 0.053252, -0.040037, -0.006908, 0.246777, 0.031693, 0.176601, 0.193459, -0.368335, -1.128218, 0.146064, -0.575426, 0.073872, 0.301162, 0.188574, -0.463475, -0.154054, -0.465149, -0.609412, -0.705029, -0.295755, 0.139974, -0.060788, -0.399652, 0.500929, -0.104519, 0.805288, -0.21887, -1.028197, 0.477949, 0.522161, -0.374526, 0.592193, -0.02051, 0.148858, 0.393391, -0.102284, -0.704248, 0.317554, -0.034113, -0.076352, 0.567525, -0.678502, 0.429166, 0.522332, 0.789621, 0.280112, -0.183434, 0.519303, -0.31408, -0.061032, -0.169152, -0.046962, 0.185756, 0.515195, -0.323977, 0.097289, -0.336049, -0.145803, 0.037954, -0.229973, 0.511837, -1.017889, 0.162614, 0.191867, 0.580977, 0.231667, -0.428653, 0.291606, 0.341444, -0.302137, -0.291055, -0.090166, -0.24606, 0.711162, 0.09764, -0.402041, -0.191658, 0.071713, -0.975138, -1.024772, -0.042556, -0.011228, -0.391657, -0.184085, -0.113124, 0.581795, -0.042274, -0.065271, -0.094036, -0.258951],
  b1: [-0.051263, -0.157379, -0.202353, 0.481205, -0.368963, -0.272131, -0.386853, -0.074857, 0.387518, 0.090651, -0.429926, -0.389172, 0.317678, 0.30927],
  w2: [0.674057, 0.174379, 0.002884, -0.178685, -0.272534, -0.208141, 0.732442, -0.01528, -0.603086, 0.212761, -0.33263, 0.204156, -0.328321, 0.592871, 0.24375, 0.365263, -0.667545, 0.517327, -0.477875, 0.37174, -0.07571, 0.436003, -0.118075, 0.300935, 0.478194, 0.402572, -0.255903, -0.301718, -0.363655, -0.103105, 0.065646, 0.317533, 0.79474, -0.140565, 0.135272, -0.170637, 0.17332, 0.043756, 0.278002, 0.880155, 0.3373, 0.68887, 0.152206, -0.330577, 0.279028, -1.053003, -0.277416, -0.010953, -0.397199, 0.038637, -0.218676, 0.046572, -0.083383, 0.35264, -0.106555, -0.004343, -0.182295, -0.020274, -0.43929, -0.466945, -0.065271, -0.450668, 0.084895, 0.974499, 0.466247, -0.067578, -0.406589, -0.020842, -0.648645, -0.762541, -0.560399, -0.370696, -0.235839, 0.178148, -0.21755, 0.066546, 0.073536, 0.186141, 0.354582, 0.059708, -0.813626, 0.306064, 0.051561, -1.087597, -0.769407, -0.393095, -0.379734, 0.240721, -0.490569, -0.518115, -0.225724, -0.220389, -0.540655, 0.557455, 0.606271, -0.537899, -0.15664, 0.323201, -0.475479, 1.2211, -0.414136, -0.229005, 0.220914, -0.333883, -0.418225, -0.538609, 0.512028, 0.184685, 0.162041, -0.48695, -0.393628, -0.547459],
  b2: [0.421317, -0.252028, -0.583194, -0.182826, -0.038498, 0.242701, 1.024034, -0.502806],
  wc: [-0.103682, 1.161206, 0.239528, -0.223271, 0.087945, 0.758389, 0.221784, 0.212541, -0.162926, -0.645357, -0.097574, 0.411791, -0.020108, -0.069317, 0.039683, 0.32429, 0.577706, -0.252951, 0.902132, 0.009545, 0.010797, 0.699355, -0.499071, -0.482798],
  bc: 0.763639,
};

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function runAttentionMemoryForward(
  obs: NemesisFogObservation,
  memory: NeuralNemesisMemory,
  checkpoint: FrozenNeuralNemesisCheckpoint,
  rationaleTag: NemesisDecisionOutput['rationaleTag'],
): NemesisDecisionOutput {
  let left = memory.recentThreatBySector.left;
  let center = memory.recentThreatBySector.center;
  let right = memory.recentThreatBySector.right;
  let confSum = 0;
  let staleSum = 0;

  for (const r of obs.reports) {
    const blend = 0.25 + 0.65 * r.decayedConfidence;
    if (r.sector === 'left') left = left * (1 - blend) + r.estimatedStrength * blend;
    if (r.sector === 'center') center = center * (1 - blend) + r.estimatedStrength * blend;
    if (r.sector === 'right') right = right * (1 - blend) + r.estimatedStrength * blend;
    confSum += r.decayedConfidence;
    staleSum += r.ageTicks;
  }

  const count = Math.max(1, obs.reports.length);
  memory.recentThreatBySector.left = left;
  memory.recentThreatBySector.center = center;
  memory.recentThreatBySector.right = right;
  memory.reportHistory.push({
    tick: obs.tick,
    left,
    center,
    right,
    objectiveDelta: obs.objectiveDelta,
  });
  if (memory.reportHistory.length > 6) {
    memory.reportHistory.shift();
  }
  memory.turnsSeen += 1;

  const avgConf = confSum / count;
  const staleness = staleSum / count;
  let strongestThreat: D84Sector = 'center';
  if (left > center && left >= right) strongestThreat = 'left';
  else if (right > center && right > left) strongestThreat = 'right';

  // Attention-weighted rolling history (matches D84 extractAttentionFeatures)
  const hist = memory.reportHistory;
  const n = hist.length;
  let wSum = 0;
  let attLeft = 0;
  let attCenter = 0;
  let attRight = 0;
  let objTrend = 0;
  for (let i = 0; i < n; i += 1) {
    const recency = (i + 1) / Math.max(1, n);
    const weight = Math.exp(1.2 * recency + 0.6 * Math.abs(hist[i].objectiveDelta));
    wSum += weight;
    attLeft += hist[i].left * weight;
    attCenter += hist[i].center * weight;
    attRight += hist[i].right * weight;
    if (i > 0) objTrend += (hist[i].objectiveDelta - hist[i - 1].objectiveDelta) * recency;
  }
  attLeft /= Math.max(1, wSum);
  attCenter /= Math.max(1, wSum);
  attRight /= Math.max(1, wSum);

  const attWeakFlank: 'left' | 'right' = attLeft <= attRight ? 'left' : 'right';
  const ownTotal = Math.max(1, obs.ownTotalAlive);
  const attTotal = Math.max(1, attLeft + attCenter + attRight);
  const features = [
    1.0,
    clamp((ownTotal - attTotal) / 480, -1.5, 1.5),
    clamp((attRight - attLeft) / 300, -1, 1),
    clamp((obs.ownCenterAlive - attCenter) / 300, -1, 1),
    obs.ownSupply,
    obs.ownMorale,
    obs.ownObjectiveControl,
    clamp(obs.objectiveDelta, -1, 1),
    clamp(obs.ownRouting / 300, 0, 1),
    clamp(obs.ownReserveReady / 260, 0, 1),
    obs.theater === 'contested_ridge' ? 1 : 0,
    obs.theater === 'river_crossing' ? 1 : 0,
    obs.theater === 'supply_lines' ? 1 : 0,
    obs.theaterPhase === 'opening' ? 1 : 0,
    obs.theaterPhase === 'mid' ? 1 : 0,
    obs.theaterPhase === 'endgame' ? 1 : 0,
    attWeakFlank === 'left' ? 1 : 0,
    avgConf,
    clamp(staleness / 140, 0, 1),
    clamp(objTrend, -1, 1),
    memory.lastAction === 'hold_center' ? 1 : 0,
    memory.lastAction === 'screen_and_reserve' ? 1 : 0,
    memory.lastAction === 'interdict_supply' ? 1 : 0,
    memory.lastAction === 'feint_and_probe' ? 1 : 0,
  ];

  const { inputDim, hiddenDim, outputDim, w1, b1, w2, b2, wc, bc } = checkpoint;
  const hidden = new Array<number>(hiddenDim);
  for (let h = 0; h < hiddenDim; h += 1) {
    let acc = b1[h];
    const rowOff = h * inputDim;
    for (let i = 0; i < inputDim; i += 1) {
      acc += w1[rowOff + i] * features[i];
    }
    hidden[h] = Math.tanh(acc);
  }
  const logits = new Array<number>(outputDim);
  for (let o = 0; o < outputDim; o += 1) {
    let acc = b2[o];
    const rowOff = o * hiddenDim;
    for (let h = 0; h < hiddenDim; h += 1) {
      acc += w2[rowOff + h] * hidden[h];
    }
    logits[o] = acc;
  }
  let commitRaw = bc;
  for (let i = 0; i < inputDim; i += 1) {
    commitRaw += wc[i] * features[i];
  }
  const sig = 1 / (1 + Math.exp(-clamp(commitRaw, -8, 8)));
  const commitment = Math.round(clamp(0.44 + 0.48 * sig, 0.44, 0.92) * 1000) / 1000;

  let bestIdx = 0;
  for (let i = 1; i < logits.length; i += 1) {
    if (logits[i] > logits[bestIdx]) bestIdx = i;
  }
  const action = D84_ACTIONS[bestIdx];
  memory.lastAction = action;

  let targetSector: D84Sector = 'center';
  if (action === 'flank_left') targetSector = 'left';
  else if (action === 'flank_right') targetSector = 'right';
  else if (action === 'interdict_supply' || action === 'feint_and_probe') targetSector = attWeakFlank;
  else if (action === 'screen_and_reserve') targetSector = strongestThreat;

  return {
    action,
    targetSector,
    commitment,
    rationaleTag,
    visibleEnemyCount: obs.visibleEnemyCount,
    ghostCount: obs.ghostCount,
    fogSafe: true,
  };
}

export function decideNeuralNemesis(
  obs: NemesisFogObservation,
  memory: NeuralNemesisMemory,
): NemesisDecisionOutput {
  return runAttentionMemoryForward(
    obs,
    memory,
    D84_ATTENTION_MEMORY_CHECKPOINT,
    'attention_memory_trained_mlp',
  );
}

export function decideAttentionV2(
  obs: NemesisFogObservation,
  memory: NeuralNemesisMemory,
): NemesisDecisionOutput {
  return runAttentionMemoryForward(
    obs,
    memory,
    D97_ATTENTION_V2_CHECKPOINT,
    'attention_memory_v2_es',
  );
}

export function decideAttentionV3(
  obs: NemesisFogObservation,
  memory: NeuralNemesisMemory,
): NemesisDecisionOutput {
  return runAttentionMemoryForward(
    obs,
    memory,
    D113_ATTENTION_V3_CHECKPOINT,
    'attention_memory_v3_es',
  );
}

export const D113_ATTENTION_V3_CHECKPOINT: FrozenNeuralNemesisCheckpoint = {
  id: 'attention_memory_v3',
  weightDigest: '92ebc3f5edb62f6b',
  paramCount: 495,
  inputDim: 24,
  hiddenDim: 14,
  outputDim: 8,
  temperature: 0.12,
  w1: [-0.038788, -0.270471, 0.276021, -0.121956, 0.396726, -0.095368, -0.895248, 0.384776, 0.249441, 0.746475, -0.328828, 0.304524, 0.234225, -0.169898, -0.035136, 0.133257, -0.615471, 0.386394, -0.284415, 0.389706, 0.081718, -0.046437, 0.492898, 0.254705, 0.463692, 0.471241, 0.005385, -0.184772, 0.951441, -0.245478, -0.124056, -0.156242, -0.327582, -0.304267, 0.251861, 0.585502, -0.784809, -0.09567, 0.026945, 0.460799, 0.259041, 0.031589, -0.987788, -0.29694, -0.119442, 0.364039, -0.150287, -0.335716, 0.090414, -0.351455, 0.519062, 0.020874, -0.169499, -0.5603, 0.0754, 0.523552, 0.056755, -0.446071, 0.355727, -0.107149, 0.256807, -0.251584, 0.662471, 0.258059, 0.300312, 0.335823, 0.374534, -0.100635, -0.720549, -0.220562, -0.430031, 0.613615, 0.853688, 0.134482, 0.340547, -0.129407, -0.190739, -0.198508, 0.279739, -0.536301, -0.216198, -0.666887, -0.644607, -0.246476, -0.415125, 0.024818, 0.327233, -0.002193, 0.009062, -0.2236, 0.439924, -0.726749, 0.241747, 0.020425, -0.336533, -0.529605, 1.105965, -0.015581, -0.086843, -0.376645, -0.005908, 0.822382, 0.165143, 0.598332, -0.293258, -0.067311, -0.053752, 0.230154, -0.897757, -0.28838, -0.072825, -0.365314, -0.356119, -0.525047, 0.128294, 0.261021, -0.483369, -0.387263, 0.381251, -0.732368, 0.123224, -0.320404, -1.355909, 0.630981, -1.086641, 0.468445, -0.630967, 0.224084, -0.059364, -0.513157, 0.824091, 0.142241, -0.037216, -0.231132, 0.014674, -0.787305, -0.064096, 0.127466, -0.135822, 0.028408, -0.338284, -0.607846, 0.696586, -0.691107, 0.622709, 0.334105, 0.035901, -0.636346, 0.008206, -0.379111, 0.48159, 0.340593, -0.687808, 0.277442, 0.739332, 0.006375, 0.419918, -0.549805, 0.427169, -0.182919, 0.365759, -0.479769, 0.507056, -0.466319, 0.012714, -0.414429, -0.14965, 0.351184, -0.654528, -0.301788, -0.026833, 0.065037, -0.458227, 0.262176, -0.336996, 0.622585, 0.399584, 0.186239, -0.406157, -0.505402, -0.07481, 0.020551, -0.124607, 0.019153, -0.019581, -0.710686, -0.085726, -0.038116, 0.365318, 0.068543, 0.176936, -0.620026, -0.253515, -0.142325, 0.242678, -0.442328, 0.160462, 0.138702, 0.507853, 0.059503, -0.219651, 0.257215, 0.154225, 0.117486, -0.126284, -0.397222, 0.12248, 0.552016, -1.008931, -0.214541, -0.670979, 0.532878, 0.73156, -0.041032, 0.268242, 0.299954, -0.173156, -0.004594, -0.256811, -0.352386, 0.248172, 0.037373, -0.542853, -0.460349, -0.451509, -0.036265, -0.06613, -0.403196, -0.158071, -0.549242, 0.326495, -0.107244, 0.092757, -0.375907, 0.318714, -0.345703, -0.774329, 0.002751, -0.684268, 0.026977, 0.764737, 0.194309, -0.558219, -0.146095, -0.529228, 0.359493, 0.012959, -0.09122, -0.052286, 0.215234, 0.03517, 0.06586, 0.246062, -0.409889, -1.174588, 0.108499, -0.58635, 0.10593, 0.245806, 0.163535, -0.539012, -0.153149, -0.459372, -0.605798, -0.65879, -0.35592, 0.183501, -0.119688, -0.309583, 0.465336, -0.170612, 0.793672, -0.196611, -1.051659, 0.493458, 0.478696, -0.372933, 0.548552, -0.046237, 0.087184, 0.334388, -0.014108, -0.712573, 0.231577, 0.035346, -0.037694, 0.574755, -0.722369, 0.385814, 0.515857, 0.797986, 0.316714, -0.087579, 0.466792, -0.298588, -0.071133, -0.238868, -0.073977, 0.074332, 0.509958, -0.29473, 0.154012, -0.32482, -0.204067, 0.010771, -0.212952, 0.497382, -1.066292, 0.130037, 0.079688, 0.611143, 0.222414, -0.462598, 0.388148, 0.352344, -0.252844, -0.270127, -0.046403, -0.24992, 0.638953, 0.19248, -0.449304, -0.163421, 0.094241, -1.069856, -1.088088, -0.109098, 0.04831, -0.474606, -0.257466, -0.099924, 0.622726, -0.068708, 0.026398, -0.084105, -0.162255],
  b1: [-0.022372, -0.246074, -0.307664, 0.543542, -0.33642, -0.327982, -0.405091, -0.068248, 0.326454, 0.190296, -0.365298, -0.39886, 0.301012, 0.329128],
  w2: [0.766762, 0.124012, 0.027099, -0.160703, -0.27205, -0.232527, 0.732691, -0.043272, -0.544528, 0.134559, -0.357412, 0.241302, -0.352639, 0.64788, 0.19514, 0.391629, -0.647191, 0.489432, -0.425791, 0.389761, -0.154824, 0.508609, -0.133773, 0.349068, 0.527109, 0.51885, -0.194387, -0.375579, -0.416073, -0.195375, 0.030822, 0.290491, 0.889745, -0.17837, 0.111331, -0.160083, 0.179788, 0.106716, 0.269642, 0.870495, 0.290506, 0.762856, 0.183387, -0.260925, 0.252718, -1.072003, -0.248194, -0.076952, -0.370305, 0.020557, -0.240144, 0.035255, -0.061253, 0.34668, -0.181689, -0.100685, -0.094212, -0.066328, -0.399137, -0.442585, -0.022813, -0.481952, 0.039344, 1.007981, 0.469335, -0.015942, -0.433323, -0.060607, -0.685855, -0.727498, -0.554714, -0.382176, -0.327458, 0.22146, -0.25514, 0.062878, 0.159389, 0.211168, 0.319743, 0.038809, -0.823631, 0.31943, 0.059825, -1.08077, -0.764015, -0.287408, -0.427133, 0.184978, -0.482146, -0.552278, -0.255895, -0.203241, -0.664556, 0.479549, 0.540006, -0.479261, -0.196085, 0.251429, -0.516843, 1.246106, -0.435747, -0.296154, 0.218122, -0.364325, -0.338129, -0.537005, 0.575058, 0.043516, 0.196983, -0.518092, -0.311503, -0.498984],
  b2: [0.499255, -0.193322, -0.657761, -0.192361, -0.023498, 0.215927, 1.119417, -0.541065],
  wc: [-0.148064, 1.210654, 0.271228, -0.168377, 0.03088, 0.813734, 0.267585, 0.176584, -0.176041, -0.588867, -0.096087, 0.524574, 0.062497, -0.019897, 0.046639, 0.372938, 0.552187, -0.299448, 0.838302, 0.01699, 0.075728, 0.688142, -0.506016, -0.579515],
  bc: 0.710972,
};

/* ── D93 Frozen `distilled_45k_v3` Compact Student AI (275 params) ─────────── */

export interface FrozenDistilledV3Checkpoint {
  readonly id: 'distilled_45k_v3';
  readonly weightDigest: string;
  readonly paramCount: 275;
  readonly inputDim: 16;
  readonly hiddenDim: 10;
  readonly outputDim: 8;
  readonly temperature: number;
  readonly w1: readonly number[];
  readonly b1: readonly number[];
  readonly w2: readonly number[];
  readonly b2: readonly number[];
  readonly wc: readonly number[];
  readonly bc: number;
}

export const D93_DISTILLED_V3_CHECKPOINT: FrozenDistilledV3Checkpoint = {
  id: 'distilled_45k_v3',
  weightDigest: 'a702d73db6a57f5f',
  paramCount: 275,
  inputDim: 16,
    hiddenDim: 10,
    outputDim: 8,
    w1: [
    -1.104033, 1.139973, 1.487814, -0.080626, 1.339798, 0.858354, -0.428375, -0.129941,
    0.454499, 0.403241, 0.145727, -0.661092, 0.803158, 2.362954, -0.098022, -1.402938,
    -0.197787, 0.437083, -0.188863, -0.183172, -0.614859, 0.918186, -0.809889, -0.272955,
    0.147826, 0.699309, -1.103493, 0.492505, 0.224997, -0.099904, 0.596652, 0.377827,
    -0.207530, 0.186352, -0.596012, -0.250329, -0.611689, 0.132154, -0.176208, -0.425247,
    0.193141, -0.347056, -0.013633, 0.140814, -0.336188, -1.570154, 1.179277, -0.449896,
    -0.418126, -0.020313, 0.315912, -0.540745, -0.042936, -0.195267, 0.612166, -0.210094,
    1.091626, -0.599788, 0.404621, 0.843853, 0.066173, -0.215800, -0.115446, -0.571613,
    -0.130649, 0.306211, -0.227415, 0.042718, 0.003889, -0.836730, -0.047347, 0.493463,
    1.201986, 0.487040, 0.009979, -0.942983, -0.180785, 1.387196, 0.266522, 0.736232,
    -0.033310, -0.147969, 0.768445, -0.460774, 0.847446, -0.355108, 0.352838, -0.293176,
    -0.094322, 0.531450, -0.747909, -0.657662, -0.909761, 1.975441, 1.290569, 0.354270,
    -0.050702, -0.133078, 0.018674, 0.015754, -1.676247, -0.022778, -0.497333, 0.368651,
    0.359192, -0.557512, 0.859613, -0.043263, -0.279046, 0.149341, -0.402000, -0.082510,
    -0.229806, -0.251868, 1.102337, -0.006747, 0.406147, 0.212886, -1.197342, 0.582625,
    -0.062555, -0.238328, 1.207047, 0.248978, 0.072389, 2.103477, -0.962748, -0.801006,
    -0.001464, 0.534141, -0.916195, -0.253135, 1.326139, 0.493617, -0.198989, -0.963791,
    0.137069, 0.841031, -1.147889, -0.095929, 0.155142, -0.298289, 0.531868, 1.032640,
    0.114112, 1.347298, 1.618735, -0.229324, -0.982985, 0.265599, 0.125623, -0.534017,
    -1.069850, 0.530669, 0.165560, 0.012318, 0.016414, 1.459642, -0.416018, -1.158411,
  ],
    b1: [
    -0.727728, -0.243713, -0.188637, -1.502064, -1.054380, -0.166904, 0.820941, -0.424164,
    -0.187666, 0.478215,
  ],
    w2: [
    -0.172750, -0.324870, -0.267040, 0.054022, 0.632572, 0.534607, -0.057801, -0.375454,
    -0.063846, -0.135983, -0.049181, -0.003733, 0.020380, 0.002670, -0.001207, -0.007233,
    0.016388, -0.015454, -0.040005, 0.017343, 1.093054, -0.848275, -0.127588, 0.532483,
    0.094076, 0.552001, -1.858654, -0.324851, 0.825483, 0.198256, -1.323353, 1.777792,
    1.639767, -0.033939, -1.135840, -0.786401, -0.196779, -1.504204, 1.226441, -1.656223,
    2.801442, 0.525477, -0.528259, 1.659907, 0.255740, 1.319572, 1.013845, 1.990143,
    -0.125370, 2.106124, -0.980810, 0.029709, -0.981345, -2.210180, 0.734169, -0.258507,
    0.554529, 0.406678, 0.310296, -0.390479, -0.087770, -0.978315, 0.024919, -0.357725,
    0.403477, -1.699325, 1.305460, 0.728385, -2.251612, -0.056734, -1.182547, 0.272484,
    0.161132, -0.390492, -0.645280, 0.936614, -0.054837, -1.394304, 0.129822, 0.175779,
  ],
    b2: [
    -2.448064, -6.534904, -0.865216, -0.381028, 0.818878, 0.779957, -0.184418, 0.479894,
  ],
    wc: [
    -0.002694, 0.080230, 0.013760, -0.002688, 0.292453, -0.078449, 0.095132, -0.021277,
    0.238841, -0.090858, 0.133959, 0.065557, 0.193535, 0.012402, 0.080017, -0.005416,
  ],
    bc: 2.537939,
    temperature: 0.25,
};

export interface DistilledV3Memory {
  lastAction: D84Action | null;
  recentThreatBySector: { left: number; center: number; right: number };
  gruHidden: [number, number, number, number, number, number];
  turnsSeen: number;
}

export function createDistilledV3Memory(): DistilledV3Memory {
  return {
    lastAction: null,
    recentThreatBySector: { left: 260, center: 480, right: 260 },
    gruHidden: [0, 0, 0, 0, 0, 0],
    turnsSeen: 0,
  };
}

export interface DistilledV3DecisionOutput {
  action: D84Action;
  targetSector: D84Sector;
  commitment: number;
  rationaleTag: 'distilled_45k_v3_student';
  visibleEnemyCount: number;
  ghostCount: number;
  fogSafe: true;
}

export function decideDistilledV3(
  obs: NemesisFogObservation,
  memory: DistilledV3Memory,
): DistilledV3DecisionOutput {
  let left = memory.recentThreatBySector.left;
  let center = memory.recentThreatBySector.center;
  let right = memory.recentThreatBySector.right;
  let confSum = 0;
  let staleSum = 0;

  for (const r of obs.reports) {
    const blend = 0.25 + 0.65 * r.decayedConfidence;
    if (r.sector === 'left') left = left * (1 - blend) + r.estimatedStrength * blend;
    if (r.sector === 'center') center = center * (1 - blend) + r.estimatedStrength * blend;
    if (r.sector === 'right') right = right * (1 - blend) + r.estimatedStrength * blend;
    confSum += r.decayedConfidence;
    staleSum += r.ageTicks;
  }

  const count = Math.max(1, obs.reports.length);
  memory.recentThreatBySector.left = left;
  memory.recentThreatBySector.center = center;
  memory.recentThreatBySector.right = right;
  memory.turnsSeen += 1;

  const avgConf = obs.reports.length > 0 ? confSum / count : 0.25;
  const staleness = obs.reports.length > 0 ? staleSum / count : 120;
  const weakestFlank: 'left' | 'right' = left <= right ? 'left' : 'right';
  let strongestThreat: D84Sector = 'center';
  if (left > center && left >= right) strongestThreat = 'left';
  else if (right > center && right > left) strongestThreat = 'right';

  const ownTotal = Math.max(1, obs.ownTotalAlive);
  const estTotal = Math.max(1, left + center + right);
  const forceAdv = clamp((ownTotal - estTotal) / 500, -1.5, 1.5);
  const supplyGap = obs.ownSupply - 0.55;
  const moraleGap = obs.ownMorale - 0.6;
  const staleNorm = clamp(staleness / 150, 0, 1);

  const prev = memory.gruHidden;
  memory.gruHidden = [
    0.5 * prev[0] + 0.5 * forceAdv,
    0.5 * prev[1] + 0.5 * clamp(obs.objectiveDelta, -1, 1),
    0.5 * prev[2] + 0.5 * supplyGap,
    0.5 * prev[3] + 0.5 * clamp((right - left) / 300, -1, 1),
    0.5 * prev[4] + 0.5 * staleNorm,
    0.5 * prev[5] + 0.5 * moraleGap,
  ];
  const hMem = memory.gruHidden;

  // Exact 16-dim D93 extractStudentFeatures layout
  const features = [
    1.0,
    forceAdv,
    obs.ownSupply,
    obs.ownMorale,
    clamp(obs.objectiveDelta, -1, 1),
    obs.theater === 'contested_ridge' ? 1 : 0,
    obs.theater === 'river_crossing' ? 1 : 0,
    obs.theater === 'supply_lines' ? 1 : 0,
    weakestFlank === 'left' ? 1 : 0,
    avgConf,
    staleNorm,
    hMem[0],
    hMem[1],
    hMem[2],
    hMem[4],
    hMem[5],
  ];

  const { inputDim, hiddenDim, outputDim, w1, b1, w2, b2, wc, bc } = D93_DISTILLED_V3_CHECKPOINT;
  const hidden = new Array<number>(hiddenDim);
  for (let h = 0; h < hiddenDim; h += 1) {
    let acc = b1[h];
    const rowOff = h * inputDim;
    for (let i = 0; i < inputDim; i += 1) {
      acc += w1[rowOff + i] * features[i];
    }
    hidden[h] = Math.tanh(acc);
  }
  const logits = new Array<number>(outputDim);
  for (let o = 0; o < outputDim; o += 1) {
    let acc = b2[o];
    const rowOff = o * hiddenDim;
    for (let h = 0; h < hiddenDim; h += 1) {
      acc += w2[rowOff + h] * hidden[h];
    }
    logits[o] = acc;
  }
  let commitRaw = bc;
  for (let i = 0; i < inputDim; i += 1) {
    commitRaw += wc[i] * features[i];
  }
  const sig = 1 / (1 + Math.exp(-clamp(commitRaw, -8, 8)));
  const commitment = Math.round(clamp(0.44 + 0.48 * sig, 0.44, 0.92) * 1000) / 1000;

  let bestIdx = 0;
  for (let i = 1; i < logits.length; i += 1) {
    if (logits[i] > logits[bestIdx]) bestIdx = i;
  }
  const action = D84_ACTIONS[bestIdx];
  memory.lastAction = action;

  let targetSector: D84Sector = 'center';
  if (action === 'flank_left') targetSector = 'left';
  else if (action === 'flank_right') targetSector = 'right';
  else if (action === 'interdict_supply' || action === 'feint_and_probe') targetSector = weakestFlank;
  else if (action === 'screen_and_reserve') targetSector = strongestThreat;

  return {
    action,
    targetSector,
    commitment,
    rationaleTag: 'distilled_45k_v3_student',
    visibleEnemyCount: obs.visibleEnemyCount,
    ghostCount: obs.ghostCount,
    fogSafe: true,
  };
}

// ---------------------------------------------------------------------------
// D125 — Theater-Aware Meta-Router v1 (auto-routes by theater, fog-safe)
//   contested_ridge -> v1 (neural_nemesis, 495p, digest e308baf28fcbdb1f)
//   river_crossing  -> v2 (attention_v2, 495p, digest 03471acd56ab9389)
//   supply_lines    -> rules_baseline (0p, deterministic scripted baseline)
// ---------------------------------------------------------------------------

export type MetaRouterResolvedDoctrine = 'neural_nemesis' | 'attention_v2' | 'rules_baseline';

export interface MetaRouterRouteSpec {
  readonly theater: D84Theater;
  readonly resolvedDoctrine: MetaRouterResolvedDoctrine;
  readonly shortTag: string;
  readonly label: string;
  readonly paramCount: 495 | 0;
  readonly weightDigest: string;
}

export const RULES_BASELINE_DIGEST = 'rules_baseline_0p';

export const META_ROUTER_V1_TABLE: Readonly<Record<D84Theater, MetaRouterRouteSpec>> = {
  contested_ridge: {
    theater: 'contested_ridge',
    resolvedDoctrine: 'neural_nemesis',
    shortTag: 'v1',
    label: 'Neural Nemesis v1 (495p)',
    paramCount: D84_ATTENTION_MEMORY_CHECKPOINT.paramCount,
    weightDigest: D84_ATTENTION_MEMORY_CHECKPOINT.weightDigest,
  },
  river_crossing: {
    theater: 'river_crossing',
    resolvedDoctrine: 'attention_v2',
    shortTag: 'v2',
    label: 'Attention v2 (495p)',
    paramCount: D97_ATTENTION_V2_CHECKPOINT.paramCount,
    weightDigest: D97_ATTENTION_V2_CHECKPOINT.weightDigest,
  },
  supply_lines: {
    theater: 'supply_lines',
    resolvedDoctrine: 'rules_baseline',
    shortTag: 'rules_baseline',
    label: 'Rules Baseline (0p)',
    paramCount: 0,
    weightDigest: RULES_BASELINE_DIGEST,
  },
};

export const DOCTRINE_WEIGHT_DIGESTS: Readonly<Record<string, string>> = {
  scripted: 'scripted_0p',
  rules_baseline: RULES_BASELINE_DIGEST,
  neural_nemesis: D84_ATTENTION_MEMORY_CHECKPOINT.weightDigest,
  distilled_v3: D93_DISTILLED_V3_CHECKPOINT.weightDigest,
  attention_v2: D97_ATTENTION_V2_CHECKPOINT.weightDigest,
  attention_memory_v3: D113_ATTENTION_V3_CHECKPOINT.weightDigest,
};

export function resolveTheaterMetaRouter(theater: D84Theater): MetaRouterRouteSpec {
  return META_ROUTER_V1_TABLE[theater];
}

// ---------------------------------------------------------------------------
// D133 — Theater-Aware Meta-Router v2 (strict 2-model router, zero rejected v1)
//   contested_ridge -> v3 (attention_memory_v3, 495p, digest 92ebc3f5edb62f6b)
//   river_crossing  -> v2 (attention_v2,        495p, digest 03471acd56ab9389)
//   supply_lines    -> v2 (attention_v2,        495p, digest 03471acd56ab9389)
// ---------------------------------------------------------------------------

export type MetaRouterV2ResolvedDoctrine = 'attention_memory_v3' | 'attention_v2';

export interface MetaRouterV2RouteSpec {
  readonly theater: D84Theater;
  readonly resolvedDoctrine: MetaRouterV2ResolvedDoctrine;
  readonly shortTag: 'v3' | 'v2';
  readonly label: string;
  readonly paramCount: 495;
  readonly weightDigest: string;
}

export const META_ROUTER_V2_TABLE: Readonly<Record<D84Theater, MetaRouterV2RouteSpec>> = {
  contested_ridge: {
    theater: 'contested_ridge',
    resolvedDoctrine: 'attention_memory_v3',
    shortTag: 'v3',
    label: 'Attention v3 (495p)',
    paramCount: D113_ATTENTION_V3_CHECKPOINT.paramCount,
    weightDigest: D113_ATTENTION_V3_CHECKPOINT.weightDigest,
  },
  river_crossing: {
    theater: 'river_crossing',
    resolvedDoctrine: 'attention_v2',
    shortTag: 'v2',
    label: 'Attention v2 (495p)',
    paramCount: D97_ATTENTION_V2_CHECKPOINT.paramCount,
    weightDigest: D97_ATTENTION_V2_CHECKPOINT.weightDigest,
  },
  supply_lines: {
    theater: 'supply_lines',
    resolvedDoctrine: 'attention_v2',
    shortTag: 'v2',
    label: 'Attention v2 (495p)',
    paramCount: D97_ATTENTION_V2_CHECKPOINT.paramCount,
    weightDigest: D97_ATTENTION_V2_CHECKPOINT.weightDigest,
  },
};

export function resolveTheaterMetaRouterV2(theater: D84Theater): MetaRouterV2RouteSpec {
  return META_ROUTER_V2_TABLE[theater];
}

// ---------------------------------------------------------------------------
// D153 — Theater Meta-Router v3 Hybrid (D151 PROMOTE Champion, digest c66dc9c7c25c368d)
//   Crossing -> rules_baseline     (0p,   digest rules_baseline_0p)
//   Ridge    -> attention_memory_v2 (495p, digest 03471acd56ab9389)
//   Supply   -> attention_memory_v2 (495p, digest 03471acd56ab9389)
// ---------------------------------------------------------------------------

export type MetaRouterV3HybridResolvedDoctrine = 'attention_v2' | 'rules_baseline';

export interface MetaRouterV3HybridRouteSpec {
  readonly theater: string;
  readonly d151SelectedCommander: 'attention_memory_v2' | 'rules_baseline';
  readonly resolvedDoctrine: MetaRouterV3HybridResolvedDoctrine;
  readonly shortTag: 'v2' | 'rules_baseline';
  readonly label: string;
  readonly paramCount: 495 | 0;
  readonly weightDigest: string;
  readonly routerDigest: string;
}

export function resolveTheaterMetaRouterV3Hybrid(theater: string): MetaRouterV3HybridRouteSpec {
  const res = routeTheaterV3Hybrid(theater);
  if (res.selectedCommander === 'attention_memory_v2') {
    return {
      theater,
      d151SelectedCommander: 'attention_memory_v2',
      resolvedDoctrine: 'attention_v2',
      shortTag: 'v2',
      label: 'Attention v2 (495p)',
      paramCount: D97_ATTENTION_V2_CHECKPOINT.paramCount,
      weightDigest: D97_ATTENTION_V2_CHECKPOINT.weightDigest,
      routerDigest: res.routerDigest,
    };
  }
  return {
    theater,
    d151SelectedCommander: 'rules_baseline',
    resolvedDoctrine: 'rules_baseline',
    shortTag: 'rules_baseline',
    label: 'Rules Baseline (0p)',
    paramCount: 0,
    weightDigest: RULES_BASELINE_DIGEST,
    routerDigest: res.routerDigest,
  };
}

export { D151_ROUTER_V3_HYBRID_DIGEST };

// ---------------------------------------------------------------------------
// D160 — Theater Meta-Router v4 (D155 #1 Overall Specialist, digest d62f8badd72b860a)
//   Crossing -> rules_baseline     (0p,   digest rules_baseline_0p)
//   Ridge    -> attention_memory_v2 (495p, digest 03471acd56ab9389)
//   Supply   -> rules_baseline     (0p,   digest rules_baseline_0p)
// ---------------------------------------------------------------------------

export type MetaRouterV4ResolvedDoctrine = 'attention_v2' | 'rules_baseline';

export interface MetaRouterV4RouteSpec {
  readonly theater: string;
  readonly d155SelectedCommander: 'attention_memory_v2' | 'rules_baseline';
  readonly resolvedDoctrine: MetaRouterV4ResolvedDoctrine;
  readonly shortTag: 'v2' | 'rules_baseline';
  readonly label: string;
  readonly paramCount: 495 | 0;
  readonly weightDigest: string;
  readonly routerDigest: string;
}

export function resolveTheaterMetaRouterV4(theater: string): MetaRouterV4RouteSpec {
  const res = routeTheaterV4(theater);
  if (res.selectedCommander === 'attention_memory_v2') {
    return {
      theater,
      d155SelectedCommander: 'attention_memory_v2',
      resolvedDoctrine: 'attention_v2',
      shortTag: 'v2',
      label: 'Attention v2 (495p)',
      paramCount: D97_ATTENTION_V2_CHECKPOINT.paramCount,
      weightDigest: D97_ATTENTION_V2_CHECKPOINT.weightDigest,
      routerDigest: res.routerDigest,
    };
  }
  return {
    theater,
    d155SelectedCommander: 'rules_baseline',
    resolvedDoctrine: 'rules_baseline',
    shortTag: 'rules_baseline',
    label: 'Rules Baseline (0p)',
    paramCount: 0,
    weightDigest: RULES_BASELINE_DIGEST,
    routerDigest: res.routerDigest,
  };
}

export { D155_ROUTER_V4_DIGEST };

export function getDoctrineWeightDigest(doctrine: string, theater: string = 'contested_ridge'): string {
  if (doctrine === 'theater_meta_router_v1') {
    return META_ROUTER_V1_TABLE[theater as D84Theater]?.weightDigest ?? META_ROUTER_V1_TABLE.contested_ridge.weightDigest;
  }
  if (doctrine === 'theater_meta_router_v2') {
    return META_ROUTER_V2_TABLE[theater as D84Theater]?.weightDigest ?? META_ROUTER_V2_TABLE.contested_ridge.weightDigest;
  }
  if (doctrine === 'theater_meta_router_v3_hybrid') {
    return resolveTheaterMetaRouterV3Hybrid(theater).weightDigest;
  }
  if (doctrine === 'theater_meta_router_v4') {
    return resolveTheaterMetaRouterV4(theater).weightDigest;
  }
  return DOCTRINE_WEIGHT_DIGESTS[doctrine] ?? 'unknown';
}

export function decideRulesBaseline(obs: NemesisFogObservation): {
  action: D84Action;
  targetSector: D84Sector;
  commitment: number;
  rationaleTag: 'rules_baseline_v1';
  visibleEnemyCount: number;
  ghostCount: number;
  fogSafe: true;
} {
  let left = 0;
  let center = 0;
  let right = 0;
  for (const r of obs.reports) {
    if (r.sector === 'left') left = r.estimatedStrength * r.decayedConfidence;
    if (r.sector === 'center') center = r.estimatedStrength * r.decayedConfidence;
    if (r.sector === 'right') right = r.estimatedStrength * r.decayedConfidence;
  }
  const weakestFlank: 'left' | 'right' = left <= right ? 'left' : 'right';
  const totalThreat = left + center + right;

  let action: D84Action = 'hold_center';
  let targetSector: D84Sector = 'center';
  let commitment = 0.58;

  if (obs.ownSupply < 0.45) {
    action = 'interdict_supply';
    targetSector = weakestFlank;
    commitment = 0.62;
  } else if (obs.ownMorale < 0.45 || obs.ownRouting > obs.ownTotalAlive * 0.25) {
    action = 'screen_and_reserve';
    targetSector = left > right ? 'left' : right > center ? 'right' : 'center';
    commitment = 0.5;
  } else if (totalThreat > obs.ownTotalAlive * 1.15) {
    action = 'hold_center';
    targetSector = 'center';
    commitment = 0.6;
  } else if (obs.theater === 'supply_lines') {
    action = obs.visibleEnemyCount > 0 ? 'feint_and_probe' : 'interdict_supply';
    targetSector = weakestFlank;
    commitment = 0.68;
  } else if (left > center * 1.3 && left > right * 1.3) {
    action = 'flank_right';
    targetSector = 'right';
    commitment = 0.72;
  } else if (right > center * 1.3 && right > left * 1.3) {
    action = 'flank_left';
    targetSector = 'left';
    commitment = 0.72;
  } else {
    action = 'push_center';
    targetSector = 'center';
    commitment = 0.7;
  }

  return {
    action,
    targetSector,
    commitment,
    rationaleTag: 'rules_baseline_v1',
    visibleEnemyCount: obs.visibleEnemyCount,
    ghostCount: obs.ghostCount,
    fogSafe: true,
  };
}

