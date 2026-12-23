/** Neon's packed star-graph policy. Same arithmetic as the live R4 trial.
 * The General and commanders share weights, never a recurrent state.
 * The review layer supplies only legal options and skips forced choices. */
import { digestState } from '../../digest.js';
import type { Observation } from '../neural/network.js';
import { CONTEXT, GROUP, PLAN, observe } from './features.js';
import type { Council } from './review.js';

interface Packed {
  format: string;
  meta: { H: number; A: number; C: number; G: number; P: number; num_params: number; quant: string };
  tensors: Record<string, { shape: number[]; offset: number; length: number; scale: number }>;
  tensorOrder: string[];
  totalBytes: number;
  weightsB64: string;
}
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid packed command model');
}

// Exact-length, canonical base64, independent of Node and DOM APIs.
function decode(s: string, n: number) {
  requireValid(typeof s === 'string' && s.length === Math.ceil(n / 3) * 4);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const data = new Int8Array(n);
  let bits = 0,
    pending = 0,
    at = 0;
  for (let i = 0; i < s.length; i++) {
    if (i >= Math.ceil((8 * n) / 6)) {
      requireValid(s[i] === '=');
      continue;
    }
    const x = alphabet.indexOf(s[i]);
    requireValid(x >= 0);
    pending = (pending << 6) | x;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      data[at++] = pending >> bits;
      pending &= (1 << bits) - 1;
    }
  }
  requireValid(at === n && pending === 0 && !data.includes(-128));
  return data;
}

function unpack(raw: unknown, pin: string) {
  const b = raw as Packed;
  requireValid(b?.format === 'battlelab-star-gru-int8-b64-v1' && b.meta?.quant === 'per_tensor_sym_int8');
  const { H, A, C, G, P } = b.meta;
  requireValid(
    C === CONTEXT + 1 &&
      G === GROUP &&
      P === PLAN &&
      Number.isSafeInteger(H) &&
      H > 0 &&
      H <= 512 &&
      A === 2 * H,
  );
  const dims = {
    W_g: [G, H],
    b_g: [H],
    W_gg: [H, 1],
    b_gg: [1],
    W_p: [P, H],
    b_p: [H],
    W_pg: [H, 1],
    b_pg: [1],
    W_ih: [C + 2 * H, 3 * H],
    b_ih: [3 * H],
    W_hh: [H, 3 * H],
    b_hh: [3 * H],
    W_a1: [3 * H, A],
    b_a1: [A],
    W_a2: [A, 1],
    b_a2: [1],
  };
  type Key = keyof typeof dims;
  const order = Object.keys(dims) as Key[];
  requireValid(
    Array.isArray(b.tensorOrder) &&
      b.tensorOrder.length === order.length &&
      b.tensors &&
      Object.keys(b.tensors).length === order.length,
  );
  let n = 0;
  for (const [i, name] of order.entries()) {
    const t = b.tensors[name],
      shape = dims[name],
      len = shape.reduce((a, d) => a * d, 1);
    requireValid(
      b.tensorOrder[i] === name &&
        t?.offset === n &&
        t.length === len &&
        Array.isArray(t.shape) &&
        t.shape.length === shape.length &&
        shape.every((d, j) => t.shape[j] === d) &&
        Number.isFinite(t.scale) &&
        t.scale > 0 &&
        t.scale <= 1,
    );
    n += len;
  }
  requireValid(b.totalBytes === n && b.meta.num_params === n);
  const bytes = decode(b.weightsB64, n);
  // Include the scales and shapes, not just the integer payload.
  requireValid(pin === digestState(b));
  const weights = {} as Record<Key, Float32Array>;
  for (const name of order) {
    const t = b.tensors[name];
    weights[name] = Float32Array.from(bytes.subarray(t.offset, t.offset + t.length), (q) => q * t.scale);
  }
  const scalar = (name: Key) => bytes[b.tensors[name].offset] * b.tensors[name].scale;
  return { H, A, weights, gBias: scalar('b_gg'), pBias: scalar('b_pg'), outBias: scalar('b_a2') };
}

// Walk contiguous weights once per input. Each column still starts at
// its bias and accumulates in input order, at JS number precision.
function linear(x: ArrayLike<number>, w: Float32Array, bias: Float32Array, out: Float64Array) {
  out.set(bias);
  const cols = bias.length;
  for (let i = 0; i < x.length; i++) {
    const scale = x[i],
      offset = i * cols;
    for (let j = 0; j < cols; j++) out[j] += scale * w[offset + j];
  }
}
function pool(rows: number[][], w: Float32Array, bias: Float32Array, gate: Float32Array, base: number) {
  const H = bias.length;
  const scores = new Float32Array(rows.length);
  const scratch = new Float64Array(H);
  let peak = -Infinity;
  const embeddings = rows.map((row, i) => {
    const vec = new Float32Array(H);
    let score = base;
    linear(row, w, bias, scratch);
    for (let j = 0; j < H; j++) {
      const e = Math.tanh(scratch[j]);
      vec[j] = e;
      score += e * gate[j];
    }
    scores[i] = score;
    peak = Math.max(peak, score);
    return vec;
  });
  const sum = new Float32Array(H);
  let denom = 0;
  for (let i = 0; i < rows.length; i++) {
    const a = Math.exp(scores[i] - peak);
    denom += a;
    for (let j = 0; j < H; j++) sum[j] += a * embeddings[i][j];
  }
  const inv = 1 / Math.max(denom, 1e-12);
  for (let j = 0; j < H; j++) sum[j] *= inv;
  return { embeddings, sum };
}
const sigmoid = (v: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, v))));
function row(x: number[], width: number) {
  if (x.length !== width) return false;
  for (let j = 0; j < width; j++) if (!Number.isFinite(x[j])) return false;
  return true;
}

export function star(raw: unknown, pin: string) {
  const { H, A, weights: w, gBias, pBias, outBias } = unpack(raw, pin);
  function infer(slot: number, obs: Observation, previous?: number[]) {
    const { context, groups, plans } = obs;
    if (
      !row(context, CONTEXT) ||
      !groups.length ||
      !groups.every((g) => row(g, GROUP)) ||
      !plans.length ||
      !plans.every((p) => row(p, PLAN))
    )
      throw Error('Invalid command observation');
    if (previous && (!row(previous, H) || previous.some((v) => Math.abs(v) > 1)))
      throw Error('Invalid command memory');
    const group = pool(groups, w.W_g, w.b_g, w.W_gg, gBias);
    const plan = pool(plans, w.W_p, w.b_p, w.W_pg, pBias);
    const x = new Float32Array([...context, Number(slot < 0), ...group.sum, ...plan.sum]);
    const ih = new Float32Array(3 * H),
      hh = new Float32Array(3 * H);
    const scratch = new Float64Array(3 * H);
    linear(x, w.W_ih, w.b_ih, scratch);
    ih.set(scratch);
    if (previous) {
      linear(previous, w.W_hh, w.b_hh, scratch);
      hh.set(scratch);
    } else hh.set(w.b_hh);
    // Preserve the trial's full-precision recurrence. Only the actor
    // consumes the float32 copy, including for the interaction term.
    const memory = new Array<number>(H);
    for (let i = 0; i < H; i++) {
      const r = sigmoid(ih[i] + hh[i]),
        z = sigmoid(ih[H + i] + hh[H + i]);
      const n = Math.tanh(ih[2 * H + i] + r * hh[2 * H + i]);
      memory[i] = z * (previous?.[i] ?? 0) + (1 - z) * n;
    }
    const input = new Float32Array(3 * H);
    input.set(memory, H);
    const logits = plan.embeddings.map((p) => {
      input.set(p);
      for (let i = 0; i < H; i++) input[2 * H + i] = p[i] * input[H + i];
      let score = outBias;
      linear(input, w.W_a1, w.b_a1, scratch);
      for (let a = 0; a < A; a++) score += Math.tanh(scratch[a]) * w.W_a2[a];
      return score;
    });
    return { logits, memory, index: logits.indexOf(Math.max(...logits)) };
  }
  const council: Council = {
    fingerprint: 'star-v1-' + pin,
    pick(b, slot, duty, units, options, previous) {
      return infer(slot, observe(b, slot, duty, units, options), previous);
    },
  };
  return { council, infer, width: H, initial: () => new Array<number>(H).fill(0) };
}
