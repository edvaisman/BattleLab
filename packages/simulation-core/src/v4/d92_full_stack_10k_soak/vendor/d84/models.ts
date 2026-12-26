import { D84_ACTIONS } from './features.js';
import { hashStringHex } from './seeds.js';
import type { D84Action, D84NeuralMlpWeights, D84Sector } from './types.js';

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

export function countWeights(w: D84NeuralMlpWeights): number {
  return w.w1.length + w.b1.length + w.w2.length + w.b2.length + w.wc.length + 1;
}

export function flattenWeights(w: D84NeuralMlpWeights): number[] {
  return [...w.w1, ...w.b1, ...w.w2, ...w.b2, ...w.wc, w.bc];
}

export function unflattenWeights(
  template: D84NeuralMlpWeights,
  flat: readonly number[],
): D84NeuralMlpWeights {
  let idx = 0;
  const w1 = flat.slice(idx, idx + template.w1.length);
  idx += template.w1.length;
  const b1 = flat.slice(idx, idx + template.b1.length);
  idx += template.b1.length;
  const w2 = flat.slice(idx, idx + template.w2.length);
  idx += template.w2.length;
  const b2 = flat.slice(idx, idx + template.b2.length);
  idx += template.b2.length;
  const wc = flat.slice(idx, idx + template.wc.length);
  idx += template.wc.length;
  const bc = flat[idx] ?? template.bc;
  return {
    inputDim: template.inputDim,
    hiddenDim: template.hiddenDim,
    outputDim: template.outputDim,
    w1,
    b1,
    w2,
    b2,
    wc,
    bc,
    temperature: template.temperature,
  };
}

export function roundWeights(w: D84NeuralMlpWeights, decimals = 4): D84NeuralMlpWeights {
  const scale = Math.pow(10, decimals);
  const r = (v: number): number => Math.round(v * scale) / scale;
  return {
    inputDim: w.inputDim,
    hiddenDim: w.hiddenDim,
    outputDim: w.outputDim,
    w1: w.w1.map(r),
    b1: w.b1.map(r),
    w2: w.w2.map(r),
    b2: w.b2.map(r),
    wc: w.wc.map(r),
    bc: r(w.bc),
    temperature: w.temperature,
  };
}

export function digestWeights(w: D84NeuralMlpWeights): string {
  const flat = flattenWeights(w);
  return hashStringHex(
    [
      w.inputDim,
      w.hiddenDim,
      w.outputDim,
      w.temperature.toFixed(4),
      ...flat.map((v) => v.toFixed(4)),
    ].join(','),
  );
}

export function forwardMlp(
  weights: D84NeuralMlpWeights,
  features: readonly number[],
): { logits: number[]; hidden: number[]; commitment: number } {
  const { inputDim, hiddenDim, outputDim, w1, b1, w2, b2, wc, bc } = weights;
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
  const commitment = clamp(0.44 + 0.48 * sig, 0.44, 0.92);

  return { logits, hidden, commitment };
}

export function softmaxPickAction(
  logits: readonly number[],
  temperature: number,
  rng: () => number,
): { action: D84Action; idx: number } {
  let maxVal = -Infinity;
  for (let i = 0; i < logits.length; i += 1) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  const temp = Math.max(0.05, temperature);
  let sum = 0;
  const exps = new Array<number>(logits.length);
  for (let i = 0; i < logits.length; i += 1) {
    const e = Math.exp((logits[i] - maxVal) / temp);
    exps[i] = e;
    sum += e;
  }
  let bestIdx = 0;
  let bestProb = -1;
  for (let i = 0; i < exps.length; i += 1) {
    const p = exps[i] / sum + (rng() - 0.5) * 1e-4;
    if (p > bestProb) {
      bestProb = p;
      bestIdx = i;
    }
  }
  return { action: D84_ACTIONS[bestIdx], idx: bestIdx };
}

export function targetForAction(
  action: D84Action,
  weakestFlank: 'left' | 'right',
  strongestThreat: D84Sector,
): D84Sector {
  if (action === 'flank_left') return 'left';
  if (action === 'flank_right') return 'right';
  if (action === 'interdict_supply' || action === 'feint_and_probe') return weakestFlank;
  if (action === 'screen_and_reserve') return strongestThreat;
  return 'center';
}

export function createZeroTemplate(
  inputDim: number,
  hiddenDim: number,
  outputDim: number,
  temperature: number,
  rng: () => number,
  initScale = 0.18,
): D84NeuralMlpWeights {
  const rand = (): number => (rng() * 2 - 1) * initScale;
  return {
    inputDim,
    hiddenDim,
    outputDim,
    w1: Array.from({ length: hiddenDim * inputDim }, rand),
    b1: Array.from({ length: hiddenDim }, () => 0),
    w2: Array.from({ length: outputDim * hiddenDim }, rand),
    b2: Array.from({ length: outputDim }, () => 0),
    wc: Array.from({ length: inputDim }, () => rand() * 0.25),
    bc: 0.25,
    temperature,
  };
}
