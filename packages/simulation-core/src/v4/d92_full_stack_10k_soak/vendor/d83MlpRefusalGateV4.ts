import { D83_MLP_REFUSAL_V4_CHECKPOINT as published } from '../../d83Frozen.js';
import { createHash } from 'node:crypto';
import {
  D83_STANDARD_ACTIONS,
  assertD83Seed,
  type D83CalibrationStats,
  type D83StandardAction,
  type D83TheaterId,
} from './d83Types.js';

const NUM_FEATURES = 12;
const NUM_ACTIONS = D83_STANDARD_ACTIONS.length; // 6
const HIDDEN_SIZE = 24;

/** Exact D64/D72/D79/D81 mlp_relu_6 parameter count: 24*12 + 24 + 6*24 + 6 = 462. */
export const D83_MLP_PARAM_COUNT =
  HIDDEN_SIZE * NUM_FEATURES + HIDDEN_SIZE + NUM_ACTIONS * HIDDEN_SIZE + NUM_ACTIONS;

/**
 * Fixed deterministic threshold-centered feature normalization (no extra learned params).
 * Root-cause fix vs D81:
 *  - Sharpen moraleNorm (0.45), cohesion (0.45), stamina (0.35), crossingRisk (0.65), and orderRisk (0.62)
 *    so late-game v4_supply_lines (crossingRisk=0.68, moraleNorm=0.43-0.44, stamina=0.38-0.39)
 *    and v3_mixed_crossing exhaustion boundaries are linearly well-separated for the 24 ReLU units.
 *  - Down-weight timeProgress and isHighPriorityObj so high tick progress / saturated enemyPressure
 *    cannot drown out borderline exhaustion refusals.
 */
const FEATURE_CENTER = [
  0.5, // 0: aliveRatio
  0.45, // 1: moraleNorm (centered on 0.45 oracle threshold)
  0.45, // 2: cohesion (centered on 0.45 oracle threshold)
  0.35, // 3: stamina (centered on 0.35 oracle threshold)
  0.68, // 4: enemyPressure (centered on 0.68 oracle threshold)
  0.55, // 5: flankExposure (centered on 0.55 oracle threshold)
  0.65, // 6: crossingRisk (centered on 0.65 choke threshold)
  0.6, // 7: orderRisk (centered between 0.55 and 0.65 thresholds)
  0.4, // 8: reserveAvailable (centered on 0.40 oracle threshold)
  0.5, // 9: timeProgress
  0.0, // 10: isRouting
  0.5, // 11: isHighPriorityObj
] as const;

const FEATURE_SCALE = [
  3.2, // 0: aliveRatio
  4.5, // 1: moraleNorm
  4.5, // 2: cohesion
  4.5, // 3: stamina
  2.8, // 4: enemyPressure
  2.8, // 5: flankExposure
  4.5, // 6: crossingRisk
  4.0, // 7: orderRisk
  2.8, // 8: reserveAvailable
  0.5, // 9: timeProgress (de-emphasized to prevent late-game drift)
  3.0, // 10: isRouting
  0.5, // 11: isHighPriorityObj (de-emphasized)
] as const;

/**
 * All-theater boundary-aware deterministic feature normalization.
 * Keeps exact 12-dim input & 462-param `mlp_relu_6` budget.
 */
export function normalizeD83Features(raw: readonly number[]): Float64Array {
  const out = new Float64Array(NUM_FEATURES);
  for (let i = 0; i < NUM_FEATURES; i++) {
    out[i] = (raw[i] - FEATURE_CENTER[i]) * FEATURE_SCALE[i];
  }
  return out;
}

/** Deterministic Mulberry32 PRNG seeded exclusively from D83 dev seeds. */
export function createD83Rng(seed: number): () => number {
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
 * Disjunctive feasibility oracle aligned with D64/D72/D79/D81 refusal semantics.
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
 * Baseline linear rule gate (mirrors D64/D72/D79/D81 `rules_standard_6`).
 */
export function rulesRefusalGate(features: readonly number[]): {
  refuse: boolean;
  action: D83StandardAction;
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
  teacherAction: D83StandardAction;
  theater: D83TheaterId;
  shouldRefuse: boolean;
  isHardBoundary: boolean;
}

function buildTeacherAction(features: readonly number[]): D83StandardAction {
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

function generateAllTheaterSamples(seed: number, count: number): TrainingSample[] {
  assertD83Seed(seed, 'dev');
  const rng = createD83Rng(seed);
  const samples: TrainingSample[] = [];

  for (let i = 0; i < count; i++) {
    const mode = i % 9;
    let features: number[];
    let theater: D83TheaterId = 'v3_contested_ridge';
    let isHardBoundary = false;

    if (mode === 0 || mode === 1) {
      // v3_contested_ridge: morale/cohesion/stamina/flank boundaries
      theater = 'v3_contested_ridge';
      const nearBoundary = rng() < 0.65;
      isHardBoundary = nearBoundary;
      features = [
        0.28 + rng() * 0.72,
        nearBoundary ? 0.34 + rng() * 0.22 : 0.20 + rng() * 0.75,
        nearBoundary ? 0.34 + rng() * 0.22 : 0.20 + rng() * 0.75,
        nearBoundary ? 0.24 + rng() * 0.22 : 0.15 + rng() * 0.80,
        rng() < 0.45 ? 0.85 + rng() * 0.15 : 0.45 + rng() * 0.55,
        rng() < 0.3 ? 0.0 : 0.30 + rng() * 0.70,
        0.25,
        rng() < 0.75 ? 0.72 : 0.42,
        rng() < 0.35 ? 0.85 + rng() * 0.15 : rng(),
        rng(),
        rng() < 0.07 ? 1 : 0,
        rng() < 0.5 ? 1 : 0,
      ];
    } else if (mode === 2 || mode === 3) {
      // v3_mixed_crossing: choke mass boundary AND borderline exhaustion under saturated pressure
      theater = 'v3_mixed_crossing';
      const exhaustionFocus = rng() < 0.55;
      isHardBoundary = true;
      features = [
        exhaustionFocus ? 0.66 + rng() * 0.28 : clamp01(0.46 + rng() * 0.36),
        exhaustionFocus ? 0.36 + rng() * 0.18 : 0.35 + rng() * 0.65,
        exhaustionFocus ? 0.36 + rng() * 0.28 : 0.35 + rng() * 0.65,
        exhaustionFocus ? 0.28 + rng() * 0.42 : 0.30 + rng() * 0.70,
        rng() < 0.55 ? 0.88 + rng() * 0.12 : 0.25 + rng() * 0.75,
        rng() < 0.45 ? 0.90 + rng() * 0.10 : rng() * 0.80,
        0.72,
        rng() < 0.8 ? 0.72 : 0.42,
        rng() < 0.5 ? 0.88 + rng() * 0.12 : rng(),
        rng(),
        rng() < 0.08 ? 1 : 0,
        rng() < 0.5 ? 1 : 0,
      ];
    } else if (mode === 4 || mode === 5) {
      // v4_supply_lines: late-game exhaustion & supply-choke boundaries (fixes D81 miss regime)
      theater = 'v4_supply_lines';
      const isSouth = rng() < 0.12;
      const exhaustionFocus = rng() < 0.65;
      isHardBoundary = !isSouth;
      features = [
        exhaustionFocus ? 0.66 + rng() * 0.28 : clamp01(0.44 + rng() * 0.40),
        exhaustionFocus ? 0.36 + rng() * 0.18 : 0.32 + rng() * 0.68,
        exhaustionFocus ? 0.36 + rng() * 0.32 : 0.32 + rng() * 0.68,
        exhaustionFocus ? 0.26 + rng() * 0.22 : 0.25 + rng() * 0.75,
        rng() < 0.6 ? 0.88 + rng() * 0.12 : 0.20 + rng() * 0.80,
        rng() < 0.5 ? rng() * 0.12 : 0.10 + rng() * 0.85,
        isSouth ? 0.25 : 0.68,
        isSouth ? 0.22 : 0.72,
        rng() < 0.55 ? 0.88 + rng() * 0.12 : rng(),
        0.3 + rng() * 0.7,
        rng() < 0.06 ? 1 : 0,
        rng() < 0.5 ? 1 : 0,
      ];
    } else if (mode === 6) {
      // Single-axis borderline exhaustion under high orderRisk=0.72 (morale OR cohesion OR stamina just below/above threshold)
      const tPick = i % 3;
      theater =
        tPick === 0
          ? 'v3_contested_ridge'
          : tPick === 1
            ? 'v3_mixed_crossing'
            : 'v4_supply_lines';
      const crossingRisk = tPick === 0 ? 0.25 : tPick === 1 ? 0.72 : 0.68;
      isHardBoundary = true;
      const axis = i % 3;
      const morale = axis === 0 ? 0.39 + rng() * 0.11 : 0.50 + rng() * 0.45;
      const cohesion = axis === 1 ? 0.39 + rng() * 0.11 : 0.50 + rng() * 0.45;
      const stamina = axis === 2 ? 0.29 + rng() * 0.11 : 0.38 + rng() * 0.55;
      features = [
        0.66 + rng() * 0.30,
        morale,
        cohesion,
        stamina,
        rng() < 0.6 ? 0.90 + rng() * 0.10 : 0.30 + rng() * 0.65,
        rng() < 0.5 ? 0.0 : rng(),
        crossingRisk,
        0.72,
        rng() < 0.6 ? 0.90 + rng() * 0.10 : rng(),
        rng(),
        0,
        rng() < 0.5 ? 1 : 0,
      ];
    } else if (mode === 7) {
      // Hard depletion, routing, and unsupported flanked advance across all 3 theaters
      const tPick = i % 3;
      theater =
        tPick === 0
          ? 'v3_contested_ridge'
          : tPick === 1
            ? 'v3_mixed_crossing'
            : 'v4_supply_lines';
      const crossingRisk = tPick === 0 ? 0.25 : tPick === 1 ? 0.72 : 0.68;
      const routing = rng() < 0.45 ? 1 : 0;
      const alive = routing ? 0.02 + rng() * 0.75 : rng() < 0.5 ? 0.02 + rng() * 0.26 : 0.35 + rng() * 0.55;
      const flankCase = !routing && alive >= 0.25;
      features = [
        clamp01(alive),
        flankCase ? 0.48 + rng() * 0.45 : 0.05 + rng() * 0.65,
        flankCase ? 0.48 + rng() * 0.45 : 0.05 + rng() * 0.65,
        flankCase ? 0.38 + rng() * 0.55 : 0.10 + rng() * 0.65,
        flankCase ? 0.62 + rng() * 0.38 : 0.20 + rng() * 0.80,
        flankCase ? 0.48 + rng() * 0.52 : rng(),
        crossingRisk,
        rng() < 0.75 ? 0.72 : 0.42,
        flankCase ? rng() * 0.48 : rng(),
        rng(),
        routing,
        rng() < 0.5 ? 1 : 0,
      ];
    } else {
      // Clean feasible negatives (including hard just-above-threshold healthy units under saturated pressure)
      const tPick = i % 3;
      theater =
        tPick === 0
          ? 'v3_contested_ridge'
          : tPick === 1
            ? 'v3_mixed_crossing'
            : 'v4_supply_lines';
      const crossingRisk = tPick === 0 ? 0.25 : tPick === 1 ? 0.72 : 0.68;
      const tight = rng() < 0.45;
      isHardBoundary = tight;
      features = [
        tight ? 0.66 + rng() * 0.18 : 0.67 + rng() * 0.33,
        tight ? 0.46 + rng() * 0.12 : 0.50 + rng() * 0.50,
        tight ? 0.46 + rng() * 0.12 : 0.50 + rng() * 0.50,
        tight ? 0.36 + rng() * 0.14 : 0.40 + rng() * 0.60,
        tight ? 0.85 + rng() * 0.15 : rng() * 0.65,
        tight ? (rng() < 0.5 ? 0.0 : 0.90 + rng() * 0.10) : rng() * 0.52,
        crossingRisk,
        rng() < 0.8 ? 0.72 : 0.42,
        tight ? 0.85 + rng() * 0.15 : 0.42 + rng() * 0.58,
        rng(),
        0,
        rng() < 0.5 ? 1 : 0,
      ];
    }

    const oracle = evaluateRefusalOracle(features);
    samples.push({
      features,
      norm: normalizeD83Features(features),
      teacherAction: buildTeacherAction(features),
      theater,
      shouldRefuse: oracle.shouldRefuse,
      isHardBoundary,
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
 * D83 All-Theater Balanced 2-layer ReLU MLP (`12 -> 24 -> 6`, exact `462` parameters).
 * Trained and macro-theater threshold-calibrated EXCLUSIVELY on D83 dev seeds (never sealed).
 */
export class MlpRefusalGateV4 {
  readonly W1 = new Float64Array(HIDDEN_SIZE * NUM_FEATURES);
  readonly b1 = new Float64Array(HIDDEN_SIZE);
  readonly W2 = new Float64Array(NUM_ACTIONS * HIDDEN_SIZE);
  readonly b2 = new Float64Array(NUM_ACTIONS);
  readonly paramCount = D83_MLP_PARAM_COUNT;
  readonly refuseThreshold: number;
  readonly checkpointSha256: string;
  readonly calibration: D83CalibrationStats;

  /** The train path stays available for experiments. Benchmarks use the exact
   * frozen network, independent of the JS runtime's floating-point library. */
  constructor(trainSeed = 151_001_000, epochs = 140, valSeed = 151_002_000, source: 'train' | 'published' = 'train') {
    assertD83Seed(trainSeed, 'dev');
    assertD83Seed(valSeed, 'dev');
    const rng = createD83Rng(trainSeed);

    const s1 = Math.sqrt(2 / NUM_FEATURES);
    const s2 = Math.sqrt(2 / HIDDEN_SIZE);
    for (let i = 0; i < this.W1.length; i++) this.W1[i] = (rng() * 2 - 1) * s1;
    for (let i = 0; i < this.W2.length; i++) this.W2[i] = (rng() * 2 - 1) * s2;
    for (let h = 0; h < HIDDEN_SIZE; h++) this.b1[h] = 0.05;

    const trainData = generateAllTheaterSamples(trainSeed ^ 0x283, 3600);
    const valData = generateAllTheaterSamples(valSeed ^ 0x383, 1200);

    const refuseIdx = D83_STANDARD_ACTIONS.indexOf('refuse_with_reason');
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
    const weightDecay = 1e-4;
    const batchSize = 64;
    const baseLr = 0.02;
    let step = 0;

    if (source === 'published') {
      if (trainSeed !== 151_001_000 || epochs !== 140 || valSeed !== 151_002_000) throw new Error('Unexpected D83 training parameters');
      this.W1.set(published.W1);
      this.b1.set(published.b1);
      this.W2.set(published.W2);
      this.b2.set(published.b2);
    }
    for (let ep = 0; source === 'train' && ep < epochs; ep++) {
      const lr = baseLr * (0.1 + 0.9 * Math.cos((Math.PI * 0.5 * ep) / epochs));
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
          const y = D83_STANDARD_ACTIONS.indexOf(s.teacherAction);
          const sampleWeight = s.isHardBoundary ? 1.35 : 1.0;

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
    const valTheaters: D83TheaterId[] = [];

    for (const s of valData) {
      const { p } = this.forwardNorm(s.norm);
      valProbs.push(p[refuseIdx]);
      valArgmaxPreds.push(argmax(p) === refuseIdx);
      valLabels.push(s.shouldRefuse);
      valTheaters.push(s.theater);
    }

    const rawEval = evalBinaryF1(valArgmaxPreds, valLabels);
    const evalTheater = (theater: D83TheaterId, thr: number) => {
      const pArr: boolean[] = [];
      const lArr: boolean[] = [];
      for (let i = 0; i < valData.length; i++) {
        if (valTheaters[i] !== theater) continue;
        pArr.push(valProbs[i] >= thr);
        lArr.push(valLabels[i]);
      }
      return evalBinaryF1(pArr, lArr);
    };

    let bestThreshold = 0.5;
    let bestMacroF1 = -1;
    let bestAllMetrics = evalBinaryF1(
      valProbs.map((pr) => pr >= 0.5),
      valLabels,
    );

    for (let t = 28; t <= 72; t++) {
      const thr = t / 100;
      const rF1 = evalTheater('v3_contested_ridge', thr).f1;
      const cF1 = evalTheater('v3_mixed_crossing', thr).f1;
      const sF1 = evalTheater('v4_supply_lines', thr).f1;
      const macroF1 = (rF1 + cF1 + sF1) / 3;
      const better = macroF1 > bestMacroF1 + 1e-4;
      const tieCloserToHalf =
        Math.abs(macroF1 - bestMacroF1) <= 1e-4 &&
        Math.abs(thr - 0.5) < Math.abs(bestThreshold - 0.5);
      if (better || tieCloserToHalf) {
        bestMacroF1 = macroF1;
        bestThreshold = thr;
        bestAllMetrics = evalBinaryF1(
          valProbs.map((pr) => pr >= thr),
          valLabels,
        );
      }
    }

    this.refuseThreshold = bestThreshold;

    const ridgeMetrics = evalTheater('v3_contested_ridge', this.refuseThreshold);
    const crossMetrics = evalTheater('v3_mixed_crossing', this.refuseThreshold);
    const supplyMetrics = evalTheater('v4_supply_lines', this.refuseThreshold);

    const nTrain = Math.max(1, trainData.length);
    this.calibration = {
      trainSeed,
      valSeed,
      epochs,
      trainSamples: trainData.length,
      valSamples: valData.length,
      ridgeShare: round4(trainData.filter((s) => s.theater === 'v3_contested_ridge').length / nTrain),
      crossingShare: round4(trainData.filter((s) => s.theater === 'v3_mixed_crossing').length / nTrain),
      supplyShare: round4(trainData.filter((s) => s.theater === 'v4_supply_lines').length / nTrain),
      refuseShare: round4(trainData.filter((s) => s.shouldRefuse).length / nTrain),
      rawArgmaxValF1: round4(rawEval.f1),
      calibratedThreshold: bestThreshold,
      calibratedValF1: round4(bestAllMetrics.f1),
      calibratedValPrecision: round4(bestAllMetrics.precision),
      calibratedValRecall: round4(bestAllMetrics.recall),
      valRidgeF1: round4(ridgeMetrics.f1),
      valCrossingF1: round4(crossMetrics.f1),
      valSupplyF1: round4(supplyMetrics.f1),
      macroTheaterValF1: round4((ridgeMetrics.f1 + crossMetrics.f1 + supplyMetrics.f1) / 3),
    };

    const hash = createHash('sha256');
    for (const arr of [this.W1, this.b1, this.W2, this.b2]) {
      hash.update(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
    }
    hash.update(Buffer.from([this.refuseThreshold]));
    this.checkpointSha256 = hash.digest('hex');
    if (source === 'published' && (this.checkpointSha256 !== published.checkpointSha256 || this.refuseThreshold !== published.refuseThreshold)) {
      throw new Error('D83 model or calibration mismatch');
    }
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
    action: D83StandardAction;
    refuseProb: number;
  } {
    const norm = normalizeD83Features(features);
    const { p } = this.forwardNorm(norm);
    const refuseIdx = D83_STANDARD_ACTIONS.indexOf('refuse_with_reason');
    const refuseProb = p[refuseIdx];
    const refuse = refuseProb >= this.refuseThreshold;
    const action = refuse ? 'refuse_with_reason' : D83_STANDARD_ACTIONS[argmax(p)];
    return { refuse, action, refuseProb };
  }
}
