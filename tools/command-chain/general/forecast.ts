/** Float32 checkpoint, independent CPU evaluator. All state belongs to the
 * observing side of a single battle. No forecasts depend on menu order. */
import assert from 'node:assert/strict';
import { endianness } from 'node:os';
import { STATE, ACTION } from './features.js';

export type Memory = { hidden: Float32Array; chosen: Int8Array };
type Vector = Float32Array;
const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));
function normalized(x: Int8Array, width: number) {
  assert(x instanceof Int8Array && x.length === width && !x.includes(-128));
  return Float32Array.from(x, (v) => v / 127);
}
const zeros = (h: number) => new Float32Array(h);
function linear(w: Vector, b: Vector, input: Vector) {
  const result = zeros(b.length);
  let k = 0;
  for (let row = 0; row < b.length; row++) {
    let y = b[row];
    for (let i = 0; i < input.length; i++) y += input[i] * w[k++];
    result[row] = y;
  }
  assert.equal(k, w.length);
  return result;
}
function join(a: Vector, b: Vector, product = false) {
  const out = zeros(a.length + b.length + (product ? a.length : 0));
  out.set(a);
  out.set(b, a.length);
  if (product) for (let i = 0; i < a.length; i++) out[a.length + b.length + i] = a[i] * b[i];
  return out;
}
export type Forecast = { estimates: number[]; value: number };
export type Network = ReturnType<typeof compile>;
export function compile(raw: Uint8Array, h: number) {
  assert([64, 224, 576].includes(h) && raw.byteLength % 4 === 0 && endianness() === 'LE');
  const weights = new Float32Array(Uint8Array.from(raw).buffer);
  assert(weights.every(Number.isFinite));
  let at = 0;
  function take(n: number) {
    assert(at + n <= weights.length, 'Short checkpoint');
    const out = weights.subarray(at, at + n);
    at += n;
    return out;
  }
  function layer(inputs: number, outputs: number) {
    const w = take(inputs * outputs),
      b = take(outputs);
    return (x: Vector) => linear(w, b, x);
  }
  const observe = layer(STATE + ACTION, h);
  // nn.GRU stores its two matrices first, then both biases. Its reset
  // gate acts on a computed recurrent contribution, including that bias.
  const wi = take(3 * h * h),
    wh = take(3 * h * h),
    bi = take(3 * h),
    bh = take(3 * h);
  const option = layer(ACTION, h),
    interact = layer(3 * h, h),
    predict = layer(h, 8);
  assert.equal(at, weights.length, 'Trailing weights');
  function advance(state: Int8Array, prior?: Memory) {
    const x = join(normalized(state, STATE), prior ? normalized(prior.chosen, ACTION) : zeros(ACTION));
    const hidden = prior?.hidden ?? zeros(h);
    assert(hidden.length === h && hidden.every(Number.isFinite));
    const i = linear(wi, bi, observe(x).map(Math.tanh)),
      prev = linear(wh, bh, hidden);
    const next = zeros(h);
    for (let j = 0; j < h; j++) {
      const reset = sigmoid(i[j] + prev[j]),
        update = sigmoid(i[j + h] + prev[j + h]);
      const proposal = Math.tanh(i[j + 2 * h] + reset * prev[j + 2 * h]);
      next[j] = (1 - update) * proposal + update * hidden[j];
    }
    assert(next.every(Number.isFinite));
    return next;
  }
  function score(hidden: Float32Array, action: Int8Array): Forecast {
    assert.equal(hidden.length, h);
    const a = option(normalized(action, ACTION)).map(Math.tanh);
    const raw = predict(interact(join(hidden, a, true)).map(Math.tanh));
    const estimates = Array.from(raw, (r, j) => Math.fround(j === 1 || j === 2 ? Math.tanh(r) : sigmoid(r)));
    const value = estimates[0] + 0.1 * estimates[1] + 0.05 * estimates[2];
    assert(estimates.every(Number.isFinite));
    return { estimates, value };
  }
  return { advance, score };
}

export function firstBest(menu: Forecast[]) {
  assert(menu.length >= 2 && menu.every((o) => Number.isFinite(o.value)));
  let top = 0;
  for (let j = 1; j < menu.length; j++) if (menu[j].value > menu[top].value) top = j;
  return top;
}
