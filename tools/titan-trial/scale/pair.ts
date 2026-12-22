/** Research only. Validate each width, shape, and serialized checkpoint
 * before a policy can rank the engine's legal options. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import type { Bundle } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { forward, type Observation } from '../../../packages/simulation-core/src/v3/neural/network.js';
import { checkLayers } from '../model.js';
export const directory = 'benchmarks/v3/titan-trial/scale/';
const models = {
  small: [40, 24, 45830, '671a818158d743723ed05b15e1dbbab73ca1b290b37df1498d31dcd91196c641'],
  medium: [96, 64, 232646, '468ef958012596be55a6b80396c21651a1b106369463fea86c6661226839cd69'],
  large: [224, 128, 1070918, '5cbede323f18a34527d8f8ee4c4f315578a030e8a291ce9803f7798ca10c6538'],
  smallTime: [40, 24, 45830, '3a80a6628b698348d474b7a2c33cff296786818309d024c2576770666ede7d49'],
  mediumTime: [96, 64, 232646, '6a2c7a9c5a5d3c0b701ac628adf9bbea0989d5b5046842942ec15372894ce544'],
} as const;
export const names = Object.keys(models) as Size[];
export type Size = keyof typeof models;
export type Pair = Bundle & { armyH: number; cmdH: number; params: number };
export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
export function loadScale(name: Size) {
  assert(Object.hasOwn(models, name));
  const [armyH, cmdH, params, pin] = models[name];
  const f = JSON.parse(readFileSync(directory + 'files.json', 'utf8'))[name];
  assert(f.hash === pin && f.parts.length === Math.ceil(f.bytes / 1650000) && f.parts.length <= 7);
  let packed = 0;
  const bytes = Buffer.concat(
    f.parts.map((file: string, i: number) => {
      assert.equal(file, name + '-' + (i + 1) + '.gz');
      const input = readFileSync(directory + file);
      packed += input.length;
      return gunzipSync(input, { maxOutputLength: 1650000 });
    }),
  );
  assert(bytes.length === f.bytes && packed === f.packed && sha256(bytes) === pin);
  const raw = JSON.parse(bytes.toString('utf8')) as Pair;
  assert.equal(raw.version, 2);
  for (const r of [raw, f]) assert(r.armyH === armyH && r.cmdH === cmdH && r.params === params);
  assert.equal(checkLayers(raw.general, armyH) + checkLayers(raw.commander, cmdH), params);
  return raw;
}
export function infer(m: Pair, obs: Observation, slot: number, old?: number[]) {
  const h = slot < 0 ? m.armyH : m.cmdH;
  assert(!old || old.length === h);
  const prediction = forward(
    slot < 0 ? m.general : m.commander,
    obs,
    old ?? Array<number>(h).fill(0),
    h,
    true,
  );
  const { memory, logits } = prediction;
  assert(logits.length === obs.plans.length && logits.every(Number.isFinite));
  assert(memory.length === h && memory.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
  return { ...prediction, index: logits.indexOf(Math.max(...logits)) };
}
export const live = policyFor('neural-v2');
assert.notEqual(live, scripted);
export function makePair(name: Size | 'released', reset: boolean): Council {
  if (name === 'released') {
    assert(!reset);
    return live;
  }
  const model = loadScale(name);
  return {
    fingerprint: 'scale-' + models[name][3] + (reset ? '-reset' : ''),
    pick(b, slot, duty, units, options, prior) {
      assert.equal(b.v.vision, 'fair-reports');
      return infer(model, observe(b, slot, duty, units, options), slot, reset ? undefined : prior);
    },
  };
}
