/** Offline float32 checkpoints, row-major weights followed by biases. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export function dense(width: number, raw: Uint8Array, pin: string) {
  const h = width;
  assert(Number.isSafeInteger(h) && h >= 1 && h <= 1024 && raw.byteLength % 4 === 0);
  assert.equal(createHash('sha256').update(raw).digest('hex'), pin, 'Wrong forecast weights');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const weights = new Float32Array(raw.byteLength / 4);
  for (let i = 0; i < weights.length; i++) weights[i] = view.getFloat32(i * 4, true);
  assert(weights.every(Number.isFinite));
  let at = 0;
  function layer(input: number, output = h, bias = true) {
    const left = at;
    const intercept = left + input * output;
    at = intercept + (bias ? output : 0);
    assert(at <= weights.length, 'Incomplete layer');
    return (x: number[]) => {
      assert.equal(x.length, input);
      const result = new Array<number>(output);
      let pos = left;
      for (let i = 0; i < output; i++) {
        let value = bias ? weights[intercept + i] : 0;
        for (let j = 0; j < input; j++) value += weights[pos++] * x[j];
        result[i] = value;
      }
      return result;
    };
  }
  return { layer, done: () => assert.equal(weights.length, at, 'Unexpected extra weights') };
}
