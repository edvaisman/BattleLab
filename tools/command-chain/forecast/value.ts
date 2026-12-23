/** Offline only. The only observations consumed are the released commander's
 * own features and prior memory. The weights are shared by all valid rows. */
import assert from 'node:assert/strict';
import { dense } from '../dense.js';
import type { Observation } from '../../../packages/simulation-core/src/v3/neural/network.js';

export const MINIMUM = 0.05;

export interface Estimates {
  chance: number;
  control: number;
  strength: number;
  utility: number;
}

export function choose(values: number[], original: number, minimum = MINIMUM) {
  assert(values.length && values.every(Number.isFinite));
  assert(Number.isInteger(original) && original >= 0 && original < values.length);
  assert(Number.isFinite(minimum) && minimum >= 0);
  const best = values.indexOf(Math.max(...values));
  const lead = values[best] - values[original];
  return { index: lead > 0 && lead >= minimum ? best : original, best, lead };
}

export function compile(width: number, raw: Uint8Array, pin: string) {
  const h = width;
  const { layer, done } = dense(h, raw, pin);
  const state = layer(56),
    group = layer(40),
    plan = layer(56);
  const query = layer(h, h, false),
    key = layer(h, h, false),
    combine = layer(3 * h);
  const summary = layer(2 * h),
    update = layer(2 * h),
    refine = layer(h),
    finish = layer(h),
    head = layer(h, 3);
  done();

  return (obs: Observation, prior: number[]): Estimates[] => {
    assert(obs.context.length === 32 && prior.length === 24 && obs.groups.length && obs.plans.length);
    assert([obs.context, prior, ...obs.groups, ...obs.plans].every((row) => row.every(Number.isFinite)));
    const z = state([...obs.context, ...prior]).map(Math.tanh);
    function condition(x: number[]) {
      return x.map((v, i) => Math.tanh(v + z[i]));
    }
    const g = obs.groups.map((row) => condition(group(row)));
    const keys = g.map(key);
    const pooled = new Array<number>(h).fill(0);
    const embeddings = obs.plans.map((row) => {
      const p = condition(plan(row));
      const q = query(p);
      const logits = keys.map((k) => k.reduce((sum, v, i) => sum + v * q[i], 0) / Math.sqrt(h));
      const max = Math.max(...logits);
      const numerator = logits.map((l) => Math.exp(l - max));
      const sum = numerator.reduce((a, b) => a + b, 0);
      const attended = new Array<number>(h).fill(0);
      for (let i = 0; i < g.length; i++) {
        const share = numerator[i] / sum;
        for (let j = 0; j < h; j++) attended[j] += share * g[i][j];
      }
      const e = combine([...z, ...p, ...attended]).map(Math.tanh);
      for (let i = 0; i < h; i++) pooled[i] += e[i] / obs.plans.length;
      return e;
    });
    const common = summary([...pooled, ...z]).map(Math.tanh);
    return embeddings.map((e) => {
      const a = update([...e, ...common]).map(Math.tanh);
      const residual = finish(refine(a).map(Math.tanh));
      const out = head(a.map((v, i) => v + residual[i]));
      const chance = 1 / (1 + Math.exp(-out[0]));
      const control = Math.tanh(out[1]),
        strength = Math.tanh(out[2]);
      const utility = chance + 0.25 * control + 0.1 * strength;
      assert(Number.isFinite(utility));
      return { chance, control, strength, utility };
    });
  };
}
