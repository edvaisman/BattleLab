/**
 * High-speed pure-TypeScript forward pass for BattleLab star-graph GRU models.
 * Mirrors packages/simulation-core/src/v3/chain/star.ts arithmetic:
 *   - tanh-activated group/plan encoders + attention pooling
 *   - GRU recurrence with r, z, n gates
 *   - interaction actor readout [p, memory, p * memory] -> tanh -> linear logit
 */
import { CONTEXT_OBS_DIM, StarGruModel } from './architecture.js';
import type { ForwardCache, TacticalObservation, TacticalSample } from './types.js';

export const sigmoid = (v: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, v))));

function linearAdd(
  x: Float32Array,
  w: Float32Array,
  bias: Float32Array,
  out: Float32Array,
): void {
  const inDim = x.length;
  const outDim = bias.length;
  for (let j = 0; j < outDim; j++) out[j] = bias[j];
  for (let i = 0; i < inDim; i++) {
    const xi = x[i];
    if (xi === 0) continue;
    const rowOff = i * outDim;
    for (let j = 0; j < outDim; j++) {
      out[j] += xi * w[rowOff + j];
    }
  }
}

export function forwardInfer(
  model: StarGruModel,
  obs: TacticalObservation,
  previousMemory?: Float32Array,
): { logits: Float32Array; memory: Float32Array; index: number } {
  const H = model.layout.hiddenSize;
  const A = model.layout.actorHiddenSize;
  const w = model.views;
  const gBias = w.b_gg[0];
  const pBias = w.b_pg[0];
  const outBias = w.b_a2[0];

  // Pool groups
  const numGroups = obs.groups.length;
  const groupEmb: Float32Array[] = new Array(numGroups);
  const gScores = new Float32Array(numGroups);
  let gPeak = -Infinity;
  for (let g = 0; g < numGroups; g++) {
    const raw = new Float32Array(H);
    linearAdd(obs.groups[g], w.W_g, w.b_g, raw);
    let score = gBias;
    for (let j = 0; j < H; j++) {
      const e = Math.tanh(raw[j]);
      raw[j] = e;
      score += e * w.W_gg[j];
    }
    groupEmb[g] = raw;
    gScores[g] = score;
    if (score > gPeak) gPeak = score;
  }
  const groupSum = new Float32Array(H);
  let gDenom = 0;
  for (let g = 0; g < numGroups; g++) {
    const a = Math.exp(gScores[g] - gPeak);
    gDenom += a;
    const e = groupEmb[g];
    for (let j = 0; j < H; j++) groupSum[j] += a * e[j];
  }
  const gInv = 1 / Math.max(gDenom, 1e-12);
  for (let j = 0; j < H; j++) groupSum[j] *= gInv;

  // Pool plans
  const numPlans = obs.plans.length;
  const planEmb: Float32Array[] = new Array(numPlans);
  const pScores = new Float32Array(numPlans);
  let pPeak = -Infinity;
  for (let p = 0; p < numPlans; p++) {
    const raw = new Float32Array(H);
    linearAdd(obs.plans[p], w.W_p, w.b_p, raw);
    let score = pBias;
    for (let j = 0; j < H; j++) {
      const e = Math.tanh(raw[j]);
      raw[j] = e;
      score += e * w.W_pg[j];
    }
    planEmb[p] = raw;
    pScores[p] = score;
    if (score > pPeak) pPeak = score;
  }
  const planSum = new Float32Array(H);
  let pDenom = 0;
  for (let p = 0; p < numPlans; p++) {
    const a = Math.exp(pScores[p] - pPeak);
    pDenom += a;
    const e = planEmb[p];
    for (let j = 0; j < H; j++) planSum[j] += a * e[j];
  }
  const pInv = 1 / Math.max(pDenom, 1e-12);
  for (let j = 0; j < H; j++) planSum[j] *= pInv;

  // GRU cell
  const x = new Float32Array(CONTEXT_OBS_DIM + 1 + 2 * H);
  x.set(obs.context, 0);
  x[CONTEXT_OBS_DIM] = obs.roleBit;
  x.set(groupSum, CONTEXT_OBS_DIM + 1);
  x.set(planSum, CONTEXT_OBS_DIM + 1 + H);

  const ih = new Float32Array(3 * H);
  const hh = new Float32Array(3 * H);
  linearAdd(x, w.W_ih, w.b_ih, ih);
  if (previousMemory) {
    linearAdd(previousMemory, w.W_hh, w.b_hh, hh);
  } else {
    hh.set(w.b_hh);
  }

  const memory = new Float32Array(H);
  for (let i = 0; i < H; i++) {
    const r = sigmoid(ih[i] + hh[i]);
    const z = sigmoid(ih[H + i] + hh[H + i]);
    const n = Math.tanh(ih[2 * H + i] + r * hh[2 * H + i]);
    memory[i] = z * (previousMemory ? previousMemory[i] : 0) + (1 - z) * n;
  }

  // Actor readout
  const actorIn = new Float32Array(3 * H);
  actorIn.set(memory, H);
  const actorPre = new Float32Array(A);
  const logits = new Float32Array(numPlans);
  let bestIdx = 0;
  let bestLogit = -Infinity;
  for (let p = 0; p < numPlans; p++) {
    const pe = planEmb[p];
    actorIn.set(pe, 0);
    for (let i = 0; i < H; i++) actorIn[2 * H + i] = pe[i] * memory[i];
    linearAdd(actorIn, w.W_a1, w.b_a1, actorPre);
    let score = outBias;
    for (let a = 0; a < A; a++) score += Math.tanh(actorPre[a]) * w.W_a2[a];
    logits[p] = score;
    if (score > bestLogit) {
      bestLogit = score;
      bestIdx = p;
    }
  }

  return { logits, memory, index: bestIdx };
}

export function forwardWithCache(
  model: StarGruModel,
  obs: TacticalObservation,
): ForwardCache {
  const H = model.layout.hiddenSize;
  const A = model.layout.actorHiddenSize;
  const w = model.views;
  const gBias = w.b_gg[0];
  const pBias = w.b_pg[0];
  const outBias = w.b_a2[0];

  const numGroups = obs.groups.length;
  const groupRaw: Float32Array[] = new Array(numGroups);
  const groupEmb: Float32Array[] = new Array(numGroups);
  const gScores = new Float32Array(numGroups);
  let gPeak = -Infinity;
  for (let g = 0; g < numGroups; g++) {
    const raw = new Float32Array(H);
    const emb = new Float32Array(H);
    linearAdd(obs.groups[g], w.W_g, w.b_g, raw);
    let score = gBias;
    for (let j = 0; j < H; j++) {
      const e = Math.tanh(raw[j]);
      emb[j] = e;
      score += e * w.W_gg[j];
    }
    groupRaw[g] = raw;
    groupEmb[g] = emb;
    gScores[g] = score;
    if (score > gPeak) gPeak = score;
  }
  const groupAttn = new Float32Array(numGroups);
  let gDenom = 0;
  for (let g = 0; g < numGroups; g++) {
    const a = Math.exp(gScores[g] - gPeak);
    groupAttn[g] = a;
    gDenom += a;
  }
  const gInv = 1 / Math.max(gDenom, 1e-12);
  const groupSum = new Float32Array(H);
  for (let g = 0; g < numGroups; g++) {
    groupAttn[g] *= gInv;
    const a = groupAttn[g];
    const e = groupEmb[g];
    for (let j = 0; j < H; j++) groupSum[j] += a * e[j];
  }

  const numPlans = obs.plans.length;
  const planRaw: Float32Array[] = new Array(numPlans);
  const planEmb: Float32Array[] = new Array(numPlans);
  const pScores = new Float32Array(numPlans);
  let pPeak = -Infinity;
  for (let p = 0; p < numPlans; p++) {
    const raw = new Float32Array(H);
    const emb = new Float32Array(H);
    linearAdd(obs.plans[p], w.W_p, w.b_p, raw);
    let score = pBias;
    for (let j = 0; j < H; j++) {
      const e = Math.tanh(raw[j]);
      emb[j] = e;
      score += e * w.W_pg[j];
    }
    planRaw[p] = raw;
    planEmb[p] = emb;
    pScores[p] = score;
    if (score > pPeak) pPeak = score;
  }
  const planAttn = new Float32Array(numPlans);
  let pDenom = 0;
  for (let p = 0; p < numPlans; p++) {
    const a = Math.exp(pScores[p] - pPeak);
    planAttn[p] = a;
    pDenom += a;
  }
  const pInv = 1 / Math.max(pDenom, 1e-12);
  const planSum = new Float32Array(H);
  for (let p = 0; p < numPlans; p++) {
    planAttn[p] *= pInv;
    const a = planAttn[p];
    const e = planEmb[p];
    for (let j = 0; j < H; j++) planSum[j] += a * e[j];
  }

  const x = new Float32Array(CONTEXT_OBS_DIM + 1 + 2 * H);
  x.set(obs.context, 0);
  x[CONTEXT_OBS_DIM] = obs.roleBit;
  x.set(groupSum, CONTEXT_OBS_DIM + 1);
  x.set(planSum, CONTEXT_OBS_DIM + 1 + H);

  const ih = new Float32Array(3 * H);
  const hh = new Float32Array(3 * H);
  linearAdd(x, w.W_ih, w.b_ih, ih);
  hh.set(w.b_hh); // single-step initial memory = 0

  const r = new Float32Array(H);
  const z = new Float32Array(H);
  const n = new Float32Array(H);
  const memory = new Float32Array(H);
  for (let i = 0; i < H; i++) {
    const ri = sigmoid(ih[i] + hh[i]);
    const zi = sigmoid(ih[H + i] + hh[H + i]);
    const ni = Math.tanh(ih[2 * H + i] + ri * hh[2 * H + i]);
    r[i] = ri;
    z[i] = zi;
    n[i] = ni;
    memory[i] = (1 - zi) * ni;
  }

  const actorIn: Float32Array[] = new Array(numPlans);
  const actorPre: Float32Array[] = new Array(numPlans);
  const actorAct: Float32Array[] = new Array(numPlans);
  const logits = new Float32Array(numPlans);
  for (let p = 0; p < numPlans; p++) {
    const inp = new Float32Array(3 * H);
    const pe = planEmb[p];
    inp.set(pe, 0);
    inp.set(memory, H);
    for (let i = 0; i < H; i++) inp[2 * H + i] = pe[i] * memory[i];
    const pre = new Float32Array(A);
    linearAdd(inp, w.W_a1, w.b_a1, pre);
    const act = new Float32Array(A);
    let score = outBias;
    for (let a = 0; a < A; a++) {
      const av = Math.tanh(pre[a]);
      act[a] = av;
      score += av * w.W_a2[a];
    }
    actorIn[p] = inp;
    actorPre[p] = pre;
    actorAct[p] = act;
    logits[p] = score;
  }

  return {
    x,
    groupRaw,
    groupEmb,
    groupAttn,
    groupSum,
    planRaw,
    planEmb,
    planAttn,
    planSum,
    ih,
    hh,
    r,
    z,
    n,
    memory,
    actorIn,
    actorPre,
    actorAct,
    logits,
  };
}

export function softmax(logits: Float32Array, temperature = 1): Float32Array {
  const invT = 1 / temperature;
  let peak = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    const v = logits[i] * invT;
    if (v > peak) peak = v;
  }
  const out = new Float32Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] * invT - peak);
    out[i] = e;
    sum += e;
  }
  const inv = 1 / Math.max(sum, 1e-12);
  for (let i = 0; i < out.length; i++) out[i] *= inv;
  return out;
}

export function benchmarkInferenceLatency(
  model: StarGruModel,
  samples: TacticalSample[],
  warmupCount = 5,
  measureCount = 60,
): { meanMs: number; p50Ms: number; p95Ms: number; p99Ms: number; samplesPerSec: number } {
  const n = Math.min(measureCount, samples.length);
  for (let i = 0; i < Math.min(warmupCount, samples.length); i++) {
    forwardInfer(model, samples[i].obs);
  }
  const times: number[] = new Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    forwardInfer(model, samples[i].obs);
    const dt = performance.now() - t0;
    times[i] = dt;
    total += dt;
  }
  times.sort((a, b) => a - b);
  const pct = (p: number) => times[Math.min(n - 1, Math.floor(p * n))];
  const meanMs = total / Math.max(n, 1);
  return {
    meanMs,
    p50Ms: pct(0.5),
    p95Ms: pct(0.95),
    p99Ms: pct(0.99),
    samplesPerSec: meanMs > 0 ? 1000 / meanMs : 0,
  };
}

export function evaluateModel(
  model: StarGruModel,
  samples: TacticalSample[],
): { accuracy: number; crossEntropy: number; logitsList: Float32Array[] } {
  let correct = 0;
  let totalCe = 0;
  const logitsList: Float32Array[] = new Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const { logits, index } = forwardInfer(model, s.obs);
    logitsList[i] = logits;
    if (index === s.targetIndex) correct++;
    const probs = softmax(logits, 1);
    totalCe += -Math.log(Math.max(probs[s.targetIndex], 1e-12));
  }
  return {
    accuracy: samples.length ? correct / samples.length : 0,
    crossEntropy: samples.length ? totalCe / samples.length : 0,
    logitsList,
  };
}
