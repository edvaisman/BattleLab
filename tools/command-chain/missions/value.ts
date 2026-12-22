/** Independent main-model inference. No proposal name or label is accepted. */
import assert from 'node:assert/strict';
import { dense } from '../dense.js';
import type { Features } from './input.js';
export const THRESHOLD = 0.01;

export function compile(width: number, raw: Uint8Array, pin: string) {
  const h = width;
  const { layer, done } = dense(h, raw, pin);
  const context = layer(56),
    member = layer(80),
    order = layer(36);
  const gate = layer(h),
    joint = layer(2 * h),
    attention = layer(h, 1);
  const state = layer(2 * h),
    compare = layer(3 * h);
  const refine = layer(h),
    update = layer(h),
    head = layer(h, 8);
  done();

  return (f: Features) => {
    const { members, plans } = f;
    assert(members.length > 0 && plans.length >= 2);
    // Torch first rounds the inputs to float32. Accumulate each dot
    // product independently here using ordinary JS numbers.
    const c = context(f.context.map(Math.fround)).map(Math.tanh);
    const u = members.map((row) => member(row.map(Math.fround)).map((x, i) => Math.tanh(c[i] + x)));
    const gates = u.map((v) => gate(v).map((x) => 1 / (1 + Math.exp(-x))));
    const pool = Array<number>(h).fill(0);
    const encoded = plans.map((rows) => {
      assert.equal(rows.length, members.length);
      const work = rows.map((r, j) => {
        const proposal = order(r.map(Math.fround)).map((x, i) => Math.tanh(x + u[j][i]));
        return joint([...proposal, ...proposal.map((v, i) => v * gates[j][i])]).map(Math.tanh);
      });
      const rawScore = work.map((v) => attention(v)[0]);
      const max = Math.max(...rawScore);
      const numerators = rawScore.map((x) => Math.exp(x - max));
      const total = numerators.reduce((n, x) => n + x, 0);
      const plan = Array<number>(h).fill(0);
      for (let j = 0; j < work.length; j++) {
        const weight = numerators[j] / total;
        for (let i = 0; i < h; i++) plan[i] += weight * work[j][i];
      }
      for (let i = 0; i < h; i++) pool[i] += plan[i] / plans.length;
      return plan;
    });
    const common = state([...c, ...pool]).map(Math.tanh);
    return encoded.map((plan) => {
      const z = compare([
        ...plan,
        ...plan.map((v, i) => v - pool[i]),
        ...plan.map((v, i) => v * common[i]),
      ]).map(Math.tanh);
      const delta = update(refine(z).map(Math.tanh));
      const y = head(z.map((v, i) => v + delta[i]));
      const utility = 0.65 * y[4] + 0.45 * y[5] + y[7];
      assert(y.every(Number.isFinite) && Number.isFinite(utility));
      return { y, utility };
    });
  };
}
