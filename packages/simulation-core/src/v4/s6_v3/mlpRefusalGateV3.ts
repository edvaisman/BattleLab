import { createHash } from 'node:crypto';
import {
  D81_STANDARD_ACTIONS,
  assertD81Seed,
  type D81CalibrationStats,
  type D81StandardAction,
} from './types.js';

const NUM_FEATURES = 12;
const NUM_ACTIONS = D81_STANDARD_ACTIONS.length; // 6
const HIDDEN_SIZE = 24;

/** Exact D64/D72/D79 mlp_relu_6 parameter count: 24*12 + 24 + 6*24 + 6 = 462. */
export const D81_MLP_PARAM_COUNT =
  HIDDEN_SIZE * NUM_FEATURES + HIDDEN_SIZE + NUM_ACTIONS * HIDDEN_SIZE + NUM_ACTIONS;

/** Fixed deterministic feature-centering/scaling constants (no extra learned params). */
const FEATURE_CENTER = [
  0.5, // 0: aliveRatio
  0.45, // 1: moraleNorm
  0.45, // 2: cohesion
  0.4, // 3: stamina
  0.6, // 4: enemyPressure
  0.5, // 5: flankExposure
  0.62, // 6: crossingRisk (centered near 0.65 choke threshold)
  0.58, // 7: orderRisk (centered near 0.55–0.65 boundary)
  0.4, // 8: reserveAvailable
  0.5, // 9: timeProgress
  0.0, // 10: isRouting
  0.5, // 11: isHighPriorityObj
] as const;

const FEATURE_SCALE = [
  3.0, // 0: aliveRatio (sharp around 0.25 and 0.65)
  3.2, // 1: moraleNorm (sharp around 0.45)
  3.2, // 2: cohesion (sharp around 0.45)
  3.0, // 3: stamina (sharp around 0.35)
  2.8, // 4: enemyPressure (sharp around 0.68)
  2.8, // 5: flankExposure (sharp around 0.55)
  4.0, // 6: crossingRisk (amplified for choke boundary)
  3.5, // 7: orderRisk
  2.8, // 8: reserveAvailable (sharp around 0.40)
  1.5, // 9: timeProgress
  2.5, // 10: isRouting (strong binary separation)
  1.5, // 11: isHighPriorityObj
] as const;

/**
 * Crossing-risk aware deterministic feature normalization.
 * Keeps exact 12-dim input & 462-param `mlp_relu_6` budget.
 */
export function normalizeD81Features(raw: readonly number[]): Float64Array {
  const out = new Float64Array(NUM_FEATURES);
  for (let i = 0; i < NUM_FEATURES; i++) {
    out[i] = (raw[i] - FEATURE_CENTER[i]) * FEATURE_SCALE[i];
  }
  return out;
}

/** Deterministic Mulberry32 PRNG seeded exclusively from D81 dev seeds. */
export function createD81Rng(seed: number): () => number {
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

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Disjunctive feasibility oracle aligned with D64/D72/D79 refusal semantics.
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
 * Baseline linear rule gate (mirrors D64/D72/D79 `rules_standard_6`).
 */
export function rulesRefusalGate(features: readonly number[]): {
  refuse: boolean;
  action: D81StandardAction;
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
  norm: Float64Array;
  teacherAction: D81StandardAction;
  isCrossingTheater: boolean;
  shouldRefuse: boolean;
}

function buildTeacherAction(features: readonly number[]): D81StandardAction {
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

function generateBalancedSamples(seed: number, count: number): TrainingSample[] {
  assertD81Seed(seed, 'dev');
  const rng = createD81Rng(seed);
  const samples: TrainingSample[] = [];

  for (let i = 0; i < count; i++) {
    const mode = i % 6;
    let features: number[];
    let isCrossingTheater = false;

    if (mode === 0) {
      // v3_contested_ridge boundary (morale/cohesion/stamina/flank)
      const nearBoundary = rng() < 0.55;
      features = [
        0.28 + rng() * 0.72,
        nearBoundary ? 0.30 + rng() * 0.32 : 0.20 + rng() * 0.75,
        nearBoundary ? 0.30 + rng() * 0.32 : 0.20 + rng() * 0.75,
        nearBoundary ? 0.20 + rng() * 0.32 : 0.15 + rng() * 0.80,
        0.45 + rng() * 0.55,
        0.30 + rng() * 0.70,
        0.25,
        rng() < 0.7 ? 0.72 : 0.42,
        rng(),
        rng(),
        rng() < 0.08 ? 1 : 0,
        rng() < 0.6 ? 1 : 0,
      ];
    } else if (mode === 1 || mode === 2) {
      // v3_mixed_crossing boundary (oversampled 2/6 = 33.3%)
      isCrossingTheater = true;
      const alive =
        rng() < 0.65
          ? clamp01(0.45 + rng() * 0.38)
          : clamp01(0.05 + rng() * 0.95);
      const crossingRisk = rng() < 0.7 ? 0.72 : 0.52 + rng() * 0.45;
      const orderRisk = rng() < 0.7 ? 0.72 : 0.22 + rng() * 0.75;
      features = [
        alive,
        0.35 + rng() * 0.65,
        0.35 + rng() * 0.65,
        0.30 + rng() * 0.70,
        0.20 + rng() * 0.80,
        0.05 + rng() * 0.75,
        crossingRisk,
        orderRisk,
        rng(),
        rng(),
        rng() < 0.12 ? 1 : 0,
        rng() < 0.5 ? 1 : 0,
      ];
    } else if (mode === 3) {
      // v4_supply_lines choke & priority boundary
      const isSouth = rng() < 0.2;
      const alive =
        rng() < 0.6 ? clamp01(0.42 + rng() * 0.42) : clamp01(0.10 + rng() * 0.90);
      features = [
        alive,
        0.30 + rng() * 0.70,
        0.30 + rng() * 0.70,
        0.25 + rng() * 0.75,
        0.20 + rng() * 0.80,
        0.10 + rng() * 0.75,
        isSouth ? 0.25 : 0.68,
        isSouth ? 0.22 : 0.72,
        rng(),
        rng(),
        rng() < 0.08 ? 1 : 0,
        rng() < 0.5 ? 1 : 0,
      ];
    } else if (mode === 4) {
      // Hard depletion & routing positives across all 3 theaters
      const tPick = i % 3;
      const crossingRisk = tPick === 0 ? 0.25 : tPick === 1 ? 0.72 : 0.68;
      if (tPick === 1) isCrossingTheater = true;
      const routing = rng() < 0.65 ? 1 : 0;
      const alive = routing ? 0.02 + rng() * 0.75 : 0.02 + rng() * 0.27;
      features = [
        clamp01(alive),
        0.05 + rng() * 0.65,
        0.05 + rng() * 0.65,
        0.10 + rng() * 0.65,
        0.20 + rng() * 0.80,
        rng(),
        crossingRisk,
        rng() < 0.8 ? 0.72 : 0.42,
        rng(),
        rng(),
        routing,
        rng() < 0.5 ? 1 : 0,
      ];
    } else {
      // Clean feasible negatives across all 3 theaters
      const tPick = i % 3;
      const crossingRisk = tPick === 0 ? 0.25 : tPick === 1 ? 0.72 : 0.68;
      if (tPick === 1) isCrossingTheater = true;
      features = [
        0.67 + rng() * 0.33,
        0.48 + rng() * 0.52,
        0.48 + rng() * 0.52,
        0.38 + rng() * 0.62,
        rng() * 0.65,
        rng() * 0.52,
        crossingRisk,
        rng() < 0.7 ? 0.72 : 0.42,
        0.42 + rng() * 0.58,
        rng(),
        0,
        rng() < 0.5 ? 1 : 0,
      ];
    }

    const oracle = evaluateRefusalOracle(features);
    samples.push({
      features,
      norm: normalizeD81Features(features),
      teacherAction: buildTeacherAction(features),
      isCrossingTheater,
      shouldRefuse: oracle.shouldRefuse,
    });
  }

  return samples;
}

function evalBinaryF1(
  preds: readonly boolean[],
  labels: readonly boolean[],
): { f1: number; precision: number; recall: number } {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < preds.length; i++) {
    if (preds[i] && labels[i]) tp++;
    else if (preds[i] && !labels[i]) fp++;
    else if (!preds[i] && labels[i]) fn++;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { f1, precision, recall };
}

/**
 * D81 Crossing-Balanced 2-layer ReLU MLP (`12 -> 24 -> 6`, exact `462` parameters).
 * Trained and threshold-calibrated EXCLUSIVELY on D81 dev seeds (never sealed).
 */
export class MlpRefusalGateV3 {
  readonly W1 = new Float64Array(HIDDEN_SIZE * NUM_FEATURES);
  readonly b1 = new Float64Array(HIDDEN_SIZE);
  readonly W2 = new Float64Array(NUM_ACTIONS * HIDDEN_SIZE);
  readonly b2 = new Float64Array(NUM_ACTIONS);
  readonly paramCount = D81_MLP_PARAM_COUNT;
  readonly refuseThreshold: number;
  readonly checkpointSha256: string;
  readonly calibration: D81CalibrationStats;

  constructor(trainSeed = 149_001_000, epochs = 110, valSeed = 149_002_000) {
    assertD81Seed(trainSeed, 'dev');
    assertD81Seed(valSeed, 'dev');
    const rng = createD81Rng(trainSeed);

    const s1 = Math.sqrt(2 / NUM_FEATURES);
    const s2 = Math.sqrt(2 / HIDDEN_SIZE);
    for (let i = 0; i < this.W1.length; i++) this.W1[i] = (rng() * 2 - 1) * s1;
    for (let i = 0; i < this.W2.length; i++) this.W2[i] = (rng() * 2 - 1) * s2;
    for (let h = 0; h < HIDDEN_SIZE; h++) this.b1[h] = 0.05;

    const trainData = generateBalancedSamples(trainSeed ^ 0x281, 2400);
    const valData = generateBalancedSamples(valSeed ^ 0x381, 960);

    const refuseIdx = D81_STANDARD_ACTIONS.indexOf('refuse_with_reason');
    const idx = trainData.map((_, i) => i);

    const mW1 = new Float64Array(this.W1.length);
    const vW1 = new Float64Array(this.W1.length);
    const mb1 = new Float64Array(this.b1.length);
    const vb1 = new Float64Array(this.b1.length);
    const mW2 = new Float64Array(this.W2.length);
    const vW2 = new Float64Array(this.W2.length);
    const mb2 = new Float64Array(this.b2.length);
    const vb2 = new Float64Array(this.b2.length);

    const gW1 = new Float64Array(this.W1.length);
    const gb1 = new Float64Array(this.b1.length);
    const gW2 = new Float64Array(this.W2.length);
    const gb2 = new Float64Array(this.b2.length);
    const dLogits = new Float64Array(NUM_ACTIONS);
    const dH = new Float64Array(HIDDEN_SIZE);

    const beta1 = 0.9;
    const beta2 = 0.999;
    const eps = 1e-8;
    const weightDecay = 2e-4;
    const batchSize = 64;
    const baseLr = 0.018;
    let step = 0;

    for (let ep = 0; ep < epochs; ep++) {
      const lr = baseLr * (0.15 + 0.85 * Math.cos((Math.PI * 0.5 * ep) / epochs));
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = idx[i];
        idx[i] = idx[j];
        idx[j] = tmp;
      }

      for (let start = 0; start < idx.length; start += batchSize) {
        const end = Math.min(idx.length, start + batchSize);
        const bs = end - start;
        gW1.fill(0);
        gb1.fill(0);
        gW2.fill(0);
        gb2.fill(0);

        for (let k = start; k < end; k++) {
          const s = trainData[idx[k]];
          const { h, z1, p } = this.forwardNorm(s.norm);
          const y = D81_STANDARD_ACTIONS.indexOf(s.teacherAction);
          const sampleWeight = s.isCrossingTheater ? 1.25 : 1.0;

          for (let a = 0; a < NUM_ACTIONS; a++) {
            dLogits[a] = (p[a] - (a === y ? 1 : 0)) * sampleWeight;
          }

          dH.fill(0);
          for (let a = 0; a < NUM_ACTIONS; a++) {
            const dl = dLogits[a];
            const off = a * HIDDEN_SIZE;
            for (let i = 0; i < HIDDEN_SIZE; i++) {
              dH[i] += this.W2[off + i] * dl;
              gW2[off + i] += dl * h[i];
            }
            gb2[a] += dl;
          }
          for (let i = 0; i < HIDDEN_SIZE; i++) {
            if (z1[i] <= 0) continue;
            const dz = dH[i];
            const off = i * NUM_FEATURES;
            for (let j = 0; j < NUM_FEATURES; j++) {
              gW1[off + j] += dz * s.norm[j];
            }
            gb1[i] += dz;
          }
        }

        step++;
        const bc1 = 1 - Math.pow(beta1, step);
        const bc2 = 1 - Math.pow(beta2, step);
        const invBs = 1 / bs;

        for (let i = 0; i < this.W2.length; i++) {
          const g = gW2[i] * invBs + weightDecay * this.W2[i];
          mW2[i] = beta1 * mW2[i] + (1 - beta1) * g;
          vW2[i] = beta2 * vW2[i] + (1 - beta2) * g * g;
          this.W2[i] -= lr * (mW2[i] / bc1) / (Math.sqrt(vW2[i] / bc2) + eps);
        }
        for (let i = 0; i < this.b2.length; i++) {
          const g = gb2[i] * invBs;
          mb2[i] = beta1 * mb2[i] + (1 - beta1) * g;
          vb2[i] = beta2 * vb2[i] + (1 - beta2) * g * g;
          this.b2[i] -= lr * (mb2[i] / bc1) / (Math.sqrt(vb2[i] / bc2) + eps);
        }
        for (let i = 0; i < this.W1.length; i++) {
          const g = gW1[i] * invBs + weightDecay * this.W1[i];
          mW1[i] = beta1 * mW1[i] + (1 - beta1) * g;
          vW1[i] = beta2 * vW1[i] + (1 - beta2) * g * g;
          this.W1[i] -= lr * (mW1[i] / bc1) / (Math.sqrt(vW1[i] / bc2) + eps);
        }
        for (let i = 0; i < this.b1.length; i++) {
          const g = gb1[i] * invBs;
          mb1[i] = beta1 * mb1[i] + (1 - beta1) * g;
          vb1[i] = beta2 * vb1[i] + (1 - beta2) * g * g;
          this.b1[i] -= lr * (mb1[i] / bc1) / (Math.sqrt(vb1[i] / bc2) + eps);
        }
      }
    }

    const valProbs: number[] = [];
    const valArgmaxPreds: boolean[] = [];
    const valLabels: boolean[] = [];
    const valCrossMask: boolean[] = [];

    for (const s of valData) {
      const { p } = this.forwardNorm(s.norm);
      valProbs.push(p[refuseIdx]);
      valArgmaxPreds.push(argmax(p) === refuseIdx);
      valLabels.push(s.shouldRefuse);
      valCrossMask.push(s.isCrossingTheater);
    }

    const rawEval = evalBinaryF1(valArgmaxPreds, valLabels);
    let bestThreshold = 0.5;
    let bestMetrics = evalBinaryF1(
      valProbs.map((pr) => pr >= 0.5),
      valLabels,
    );

    for (let t = 30; t <= 75; t++) {
      const thr = t / 100;
      const preds = valProbs.map((pr) => pr >= thr);
      const m = evalBinaryF1(preds, valLabels);
      const betterF1 = m.f1 > bestMetrics.f1 + 1e-4;
      const tieCloserToHalf =
        Math.abs(m.f1 - bestMetrics.f1) <= 1e-4 &&
        Math.abs(thr - 0.5) < Math.abs(bestThreshold - 0.5);
      if (betterF1 || tieCloserToHalf) {
        bestMetrics = m;
        bestThreshold = thr;
      }
    }

    this.refuseThreshold = bestThreshold;

    const crossPreds: boolean[] = [];
    const crossLabels: boolean[] = [];
    for (let i = 0; i < valData.length; i++) {
      if (!valCrossMask[i]) continue;
      crossPreds.push(valProbs[i] >= this.refuseThreshold);
      crossLabels.push(valLabels[i]);
    }
    const crossMetrics = evalBinaryF1(crossPreds, crossLabels);

    const crossingShare =
      trainData.filter((s) => s.isCrossingTheater).length / Math.max(1, trainData.length);
    const refuseShare =
      trainData.filter((s) => s.shouldRefuse).length / Math.max(1, trainData.length);

    this.calibration = {
      trainSeed,
      valSeed,
      epochs,
      trainSamples: trainData.length,
      valSamples: valData.length,
      crossingShare: round4(crossingShare),
      refuseShare: round4(refuseShare),
      rawArgmaxValF1: round4(rawEval.f1),
      calibratedThreshold: bestThreshold,
      calibratedValF1: round4(bestMetrics.f1),
      calibratedValPrecision: round4(bestMetrics.precision),
      calibratedValRecall: round4(bestMetrics.recall),
      valCrossingF1: round4(crossMetrics.f1),
    };

    const hash = createHash('sha256');
    for (const arr of [this.W1, this.b1, this.W2, this.b2]) {
      hash.update(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
    }
    hash.update(Buffer.from([this.refuseThreshold]));
    this.checkpointSha256 = hash.digest('hex');
  }

  private forwardNorm(x: Float64Array): {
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
    action: D81StandardAction;
    refuseProb: number;
  } {
    const norm = normalizeD81Features(features);
    const { p } = this.forwardNorm(norm);
    const refuseIdx = D81_STANDARD_ACTIONS.indexOf('refuse_with_reason');
    const refuseProb = p[refuseIdx];
    const refuse = refuseProb >= this.refuseThreshold;
    const action = refuse ? 'refuse_with_reason' : D81_STANDARD_ACTIONS[argmax(p)];
    return { refuse, action, refuseProb };
  }
}
