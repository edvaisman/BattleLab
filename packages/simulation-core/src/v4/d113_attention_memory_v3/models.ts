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
  flat: readonly number[],
  template: D84NeuralMlpWeights,
): D84NeuralMlpWeights {
  const { inputDim, hiddenDim, outputDim, temperature } = template;
  const w1Len = inputDim * hiddenDim;
  const b1Len = hiddenDim;
  const w2Len = hiddenDim * outputDim;
  const b2Len = outputDim;
  const wcLen = inputDim;
  const expected = w1Len + b1Len + w2Len + b2Len + wcLen + 1;
  if (flat.length !== expected) {
    throw new Error(`unflattenWeights length mismatch: got ${flat.length}, expected ${expected}`);
  }
  let off = 0;
  const w1 = flat.slice(off, off + w1Len);
  off += w1Len;
  const b1 = flat.slice(off, off + b1Len);
  off += b1Len;
  const w2 = flat.slice(off, off + w2Len);
  off += w2Len;
  const b2 = flat.slice(off, off + b2Len);
  off += b2Len;
  const wc = flat.slice(off, off + wcLen);
  off += wcLen;
  const bc = flat[off];
  return {
    inputDim,
    hiddenDim,
    outputDim,
    w1,
    b1,
    w2,
    b2,
    wc,
    bc,
    temperature,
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
