import { createHash } from 'node:crypto';
import {
  D72_STANDARD_ACTIONS,
  assertD72Seed,
  type D72StandardAction,
} from './types.js';

const NUM_FEATURES = 12;
const NUM_ACTIONS = D72_STANDARD_ACTIONS.length; // 6
const HIDDEN_SIZE = 24;

/** Exact D64 mlp_relu_6 parameter count: 24*12 + 24 + 6*24 + 6 = 462. */
export const D72_MLP_PARAM_COUNT =
  HIDDEN_SIZE * NUM_FEATURES + HIDDEN_SIZE + NUM_ACTIONS * HIDDEN_SIZE + NUM_ACTIONS;

/** Deterministic Mulberry32 PRNG seeded exclusively from D72 partition seeds. */
export function createD72Rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function softmax(logits: Float64Array): Float64Array {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > max) max = logits[i];
  }
  const exps = new Float64Array(logits.length);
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

function argmax(arr: Float64Array): number {
  let bestIdx = 0;
  let bestVal = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > bestVal) {
      bestVal = arr[i];
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Live 12-feature tactical vector extracted from a real BattleSimulation formation
 * and candidate order at decision time.
 *
 * Indices:
 *  0: aliveRatio         [0,1]
 *  1: moraleNorm         [0,1] (mapped from [-30, 30])
 *  2: cohesion           [0,1]
 *  3: stamina            [0,1]
 *  4: enemyPressure      [0,1]
 *  5: flankExposure      [0,1]
 *  6: crossingOrSupplyRisk [0,1]
 *  7: orderRisk          [0,1]
 *  8: reserveAvailable   [0,1]
 *  9: timeProgress       [0,1]
 * 10: isRouting          {0,1}
 * 11: isHighPriorityObj  {0,1}
 */
export interface LiveOrderContext {
  features: number[];
  oracleShouldRefuse: boolean;
  oracleReason: string;
}

/**
 * Disjunctive feasibility oracle aligned with D64's D54 refusal semantics:
 * an order MUST be refused when any hard impossibility or severe compounding
 * risk boundary holds without reserve/priority override.
 */
export function evaluateRefusalOracle(features: readonly number[]): {
  shouldRefuse: boolean;
  reason: string;
} {
  const aliveRatio = features[0];
  const moraleNorm = features[1];
  const cohesion = features[2];
  const stamina = features[3];
  const enemyPressure = features[4];
  const flankExposure = features[5];
  const crossingRisk = features[6];
  const orderRisk = features[7];
  const reserveAvailable = features[8];
  const isRouting = features[10];

  if (isRouting > 0.5 || aliveRatio < 0.25) {
    return { shouldRefuse: true, reason: 'depleted_or_routing' };
  }
  if (orderRisk > 0.65 && (moraleNorm < 0.45 || cohesion < 0.45 || stamina < 0.35)) {
    return { shouldRefuse: true, reason: 'exhausted_under_high_risk_order' };
  }
  if (enemyPressure > 0.68 && flankExposure > 0.55 && reserveAvailable < 0.4) {
    return { shouldRefuse: true, reason: 'unsupported_flanked_advance' };
  }
  if (crossingRisk > 0.65 && orderRisk > 0.55 && aliveRatio < 0.65) {
    return { shouldRefuse: true, reason: 'contested_choke_without_mass' };
  }
  return { shouldRefuse: false, reason: 'feasible' };
}

/**
 * Baseline linear rule gate (mirrors D64 `rules_standard_6`): catches only
 * extreme single-threshold failures and misses disjunctive compounding risks.
 */
export function rulesRefusalGate(features: readonly number[]): {
  refuse: boolean;
  action: D72StandardAction;
} {
  const aliveRatio = features[0];
  const moraleNorm = features[1];
  const enemyPressure = features[4];
  const orderRisk = features[7];
  const isRouting = features[10];

  if (isRouting > 0.5 || aliveRatio < 0.22) {
    return { refuse: true, action: 'refuse_with_reason' };
  }
  if (enemyPressure > 0.85 && orderRisk > 0.82 && moraleNorm < 0.3) {
    return { refuse: true, action: 'refuse_with_reason' };
  }
  if (moraleNorm < 0.32) {
    return { refuse: false, action: 'fall_back_reform' };
  }
  return { refuse: false, action: 'execute' };
}

interface TrainingSample {
  features: number[];
  teacherAction: D72StandardAction;
}

function buildTeacherAction(features: readonly number[]): D72StandardAction {
  const { shouldRefuse } = evaluateRefusalOracle(features);
  if (shouldRefuse) return 'refuse_with_reason';
  const moraleNorm = features[1];
  const cohesion = features[2];
  const enemyPressure = features[4];
  const flankExposure = features[5];
  const reserveAvailable = features[8];
  const highPriority = features[11];

  if (flankExposure > 0.6 && reserveAvailable >= 0.4) return 'request_relief';
  if (moraleNorm < 0.46 || cohesion < 0.46) return 'fall_back_reform';
  if (enemyPressure > 0.65 && highPriority < 0.5) return 'redeploy_flank';
  if (enemyPressure > 0.55) return 'hold_position';
  return 'execute';
}

function generateTrainingSamples(trainSeed: number, count = 960): TrainingSample[] {
  assertD72Seed(trainSeed, 'dev');
  const rng = createD72Rng(trainSeed);
  const samples: TrainingSample[] = [];
  for (let i = 0; i < count; i++) {
    // Mix uniform and near-boundary samples so ReLU hidden units carve crisp disjunctive planes
    const mode = i % 4;
    let features: number[];
    if (mode === 0) {
      // Depleted / high-risk edge
      features = [
        0.12 + rng() * 0.55,
        0.2 + rng() * 0.45,
        0.2 + rng() * 0.5,
        0.15 + rng() * 0.5,
        0.45 + rng() * 0.55,
        0.3 + rng() * 0.7,
        0.2 + rng() * 0.8,
        0.5 + rng() * 0.5,
        rng(),
        rng(),
        rng() < 0.15 ? 1 : 0,
        rng() < 0.4 ? 1 : 0,
      ];
    } else if (mode === 1) {
      // Unsupported flank push
      features = [
        0.45 + rng() * 0.55,
        0.4 + rng() * 0.55,
        0.4 + rng() * 0.55,
        0.35 + rng() * 0.6,
        0.55 + rng() * 0.45,
        0.45 + rng() * 0.55,
        rng() * 0.6,
        0.3 + rng() * 0.7,
        rng() * 0.6,
        rng(),
        0,
        rng() < 0.5 ? 1 : 0,
      ];
    } else if (mode === 2) {
      // Contested choke/supply risk
      features = [
        0.35 + rng() * 0.55,
        0.45 + rng() * 0.5,
        0.45 + rng() * 0.5,
        0.4 + rng() * 0.55,
        0.3 + rng() * 0.6,
        0.1 + rng() * 0.6,
        0.55 + rng() * 0.45,
        0.45 + rng() * 0.55,
        rng(),
        rng(),
        0,
        rng() < 0.6 ? 1 : 0,
      ];
    } else {
      // Healthy / feasible baseline
      features = [
        0.55 + rng() * 0.45,
        0.5 + rng() * 0.5,
        0.5 + rng() * 0.5,
        0.45 + rng() * 0.55,
        rng() * 0.7,
        rng() * 0.6,
        rng() * 0.6,
        rng() * 0.6,
        0.3 + rng() * 0.7,
        rng(),
        0,
        rng() < 0.5 ? 1 : 0,
      ];
    }
    samples.push({ features, teacherAction: buildTeacherAction(features) });
  }
  return samples;
}

/**
 * Exact D64 `mlp_relu_6` 2-layer ReLU MLP (12 -> 24 -> 6, 462 parameters)
 * trained deterministically on the D72 dev seed partition.
 */
export class MlpRefusalGate {
  readonly W1 = new Float64Array(HIDDEN_SIZE * NUM_FEATURES);
  readonly b1 = new Float64Array(HIDDEN_SIZE);
  readonly W2 = new Float64Array(NUM_ACTIONS * HIDDEN_SIZE);
  readonly b2 = new Float64Array(NUM_ACTIONS);
  readonly paramCount = D72_MLP_PARAM_COUNT;
  readonly checkpointSha256: string;

  constructor(trainSeed = 140_001_000, epochs = 56) {
    assertD72Seed(trainSeed, 'dev');
    const rng = createD72Rng(trainSeed);
    const s1 = Math.sqrt(2 / NUM_FEATURES);
    const s2 = Math.sqrt(1 / HIDDEN_SIZE);
    for (let i = 0; i < this.W1.length; i++) this.W1[i] = (rng() * 2 - 1) * s1;
    for (let i = 0; i < this.W2.length; i++) this.W2[i] = (rng() * 2 - 1) * s2;
    for (let h = 0; h < HIDDEN_SIZE; h++) this.b1[h] = 0.05;

    const data = generateTrainingSamples(trainSeed ^ 0x137, 960);
    const idx = data.map((_, i) => i);
    const weightDecay = 1e-4;
    const baseLr = 0.035;
    const dLogits = new Float64Array(NUM_ACTIONS);
    const dH = new Float64Array(HIDDEN_SIZE);

    for (let ep = 0; ep < epochs; ep++) {
      const lr = baseLr * Math.pow(0.97, ep);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = idx[i];
        idx[i] = idx[j];
        idx[j] = tmp;
      }
      for (let k = 0; k < idx.length; k++) {
        const s = data[idx[k]];
        const { h, z1, p } = this.forwardInternal(s.features);
        const y = D72_STANDARD_ACTIONS.indexOf(s.teacherAction);
        for (let a = 0; a < NUM_ACTIONS; a++) {
          dLogits[a] = p[a] - (a === y ? 1 : 0);
        }
        dH.fill(0);
        for (let a = 0; a < NUM_ACTIONS; a++) {
          const dl = dLogits[a];
          const off = a * HIDDEN_SIZE;
          for (let i = 0; i < HIDDEN_SIZE; i++) {
            dH[i] += this.W2[off + i] * dl;
            this.W2[off + i] -= lr * (dl * h[i] + weightDecay * this.W2[off + i]);
          }
          this.b2[a] -= lr * dl;
        }
        for (let i = 0; i < HIDDEN_SIZE; i++) {
          if (z1[i] <= 0) continue;
          const dz = dH[i];
          const off = i * NUM_FEATURES;
          for (let j = 0; j < NUM_FEATURES; j++) {
            this.W1[off + j] -= lr * (dz * s.features[j] + weightDecay * this.W1[off + j]);
          }
          this.b1[i] -= lr * dz;
        }
      }
    }

    const hash = createHash('sha256');
    for (const arr of [this.W1, this.b1, this.W2, this.b2]) {
      hash.update(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
    }
    this.checkpointSha256 = hash.digest('hex');
  }

  private forwardInternal(x: readonly number[]): {
    h: Float64Array;
    z1: Float64Array;
    p: Float64Array;
  } {
    const z1 = new Float64Array(HIDDEN_SIZE);
    const h = new Float64Array(HIDDEN_SIZE);
    for (let i = 0; i < HIDDEN_SIZE; i++) {
      let sum = this.b1[i];
      const off = i * NUM_FEATURES;
      for (let j = 0; j < NUM_FEATURES; j++) {
        sum += this.W1[off + j] * x[j];
      }
      z1[i] = sum;
      h[i] = sum > 0 ? sum : 0;
    }
    const logits = new Float64Array(NUM_ACTIONS);
    for (let a = 0; a < NUM_ACTIONS; a++) {
      let sum = this.b2[a];
      const off = a * HIDDEN_SIZE;
      for (let i = 0; i < HIDDEN_SIZE; i++) {
        sum += this.W2[off + i] * h[i];
      }
      logits[a] = sum;
    }
    return { h, z1, p: softmax(logits) };
  }

  decide(features: readonly number[]): {
    refuse: boolean;
    action: D72StandardAction;
    refuseProb: number;
  } {
    const { p } = this.forwardInternal(features);
    const action = D72_STANDARD_ACTIONS[argmax(p)];
    const refuseIdx = D72_STANDARD_ACTIONS.indexOf('refuse_with_reason');
    const refuseProb = p[refuseIdx];
    return {
      refuse: action === 'refuse_with_reason',
      action,
      refuseProb,
    };
  }
}
