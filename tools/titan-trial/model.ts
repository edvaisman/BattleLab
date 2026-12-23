/** Offline only. The delivered larger team is format 2 with one actor
 * hidden layer. Version alone cannot distinguish these widths. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { CONTEXT, GROUP, PLAN, observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { forward, type Model } from '../../packages/simulation-core/src/v3/neural/network.js';
import type { Bundle } from '../../packages/simulation-core/src/v3/chain/network.js';

export const source = 'benchmarks/v3/titan-trial/source/';
export const pins = {
  clean00: '12d6ac378305d1d66fa8df96bcd8fe066cd018245fd503cfd654e7041b05593f',
  clean05: '5e9e1f85988ef067d677ceab0b96a9f10a0980bd554036f1272e1b48ac996a2b',
  clean10: '8260d5aeafead14cf25437e112f642a869d78def20a51aae084ba133c090d3e0',
  recurrent: 'fc70f1a9808b6e4a66a0904dafd9184bbb1c4e938b77ee64bc9e872f01eaad6d',
  wave2: '2935860556588d5fe58152e2cd57f03e8c232430a46bd2e700119668626230f4',
  titan: '69f58e5d5f30ccec4b7090bf932fcf083f8542e14edef8a45625ad2e91e72da9',
  formation: '0e4a8d63c1d4386bb9bb262bf641919ba1fd72e6352df0726f3b2730d8239cc8',
} as const;
export function frozen(name: keyof typeof pins): unknown {
  const bytes = gunzipSync(readFileSync(source + name + '.json.gz'), { maxOutputLength: 3_000_000 });
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pins[name]);
  return JSON.parse(bytes.toString('utf8'));
}
type Layers = Model['layers'];
export const width = (slot: number) => (slot < 0 ? 96 : 64);
export function checkLayers(layers: Layers, h: number) {
  const shapes: Record<keyof Layers, [number, number]> = {
    group: [GROUP, h],
    groupGate: [h, 1],
    plan: [PLAN, h],
    planGate: [h, 1],
    input: [CONTEXT + 2 * h, 3 * h],
    recurrent: [h, 3 * h],
    actor: [3 * h, 2 * h],
    logit: [2 * h, 1],
  };
  assert.deepEqual(Object.keys(layers).sort(), Object.keys(shapes).sort());
  let parameters = 0;
  for (const name of Object.keys(shapes) as (keyof Layers)[]) {
    const [n, m] = shapes[name],
      w = layers[name];
    assert(
      Array.isArray(w) &&
        w.length === (n + 1) * m &&
        w.every((x) => Number.isFinite(x) && Math.abs(x) <= 100),
      'Invalid ' + name,
    );
    parameters += w.length;
  }
  return parameters;
}
export function titan(raw: unknown = frozen('titan'), id: string = pins.titan): Council {
  const model = raw as Bundle;
  assert.equal(model.version, 2);
  assert.equal(checkLayers(model.general, 96), 158019);
  assert.equal(checkLayers(model.commander, 64), 74627);
  return {
    fingerprint: 'offline-wide-' + id,
    pick(b, slot, duty, units, options, old) {
      const h = width(slot),
        previous = old ?? Array(h).fill(0);
      assert(previous.length === h && previous.every(Number.isFinite));
      const result = forward(
        slot < 0 ? model.general : model.commander,
        observe(b, slot, duty, units, options),
        previous,
        h,
        true,
      );
      assert(result.memory.every(Number.isFinite) && result.logits.every(Number.isFinite));
      return { ...result, index: result.logits.indexOf(Math.max(...result.logits)) };
    },
  };
}
