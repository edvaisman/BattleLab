import { describe, it, expect } from 'vitest';
import { actor } from '../tools/command-chain/scale_study/actor.js';
import { loadCommand } from '../packages/simulation-core/src/v3/chain/controller.js';
import { parseBundle, infer } from '../packages/simulation-core/src/v3/chain/network.js';
import raw from '../packages/simulation-core/src/v3/chain/weights.json';

function zero(h: number) {
  const a = (n: number) => new Array<number>(n).fill(0);
  return {
    group: a(41 * h),
    groupGate: a(h + 1),
    plan: a(57 * h),
    planGate: a(h + 1),
    input: a(3 * h * (33 + 2 * h)),
    recurrent: a(3 * h * (h + 1)),
    actor: a(2 * h * (3 * h + 1)),
    logit: a(2 * h + 1),
  };
}
const vector = (n: number) => Array.from({ length: n }, (_, i) => ((i % 11) - 5) / 8);
const input = { context: vector(32), groups: [vector(40)], plans: [vector(56), vector(56).reverse()] };
describe('Only the offline player can select wider pairs', () => {
  it('matches the actual released inference on successive reviews of both roles', () => {
    const impl = actor('small');
    const bundle = parseBundle(raw);
    expect(impl.parseBundle(raw)).toBe(raw);
    expect(impl.count).toBe(45830);
    for (const slot of [-1, 0, 1]) {
      let old = impl.initial(slot);
      for (let t = 0; t < 4; t++) {
        const result = infer(bundle, slot, input, old);
        expect(impl.infer(bundle, slot, input, old)).toEqual(result);
        old = result.memory;
      }
    }
  });
  it.each([
    ['medium', 96, 64, 232646],
    ['large', 224, 128, 1070918],
  ] as const)('keeps %s states private and carries them across reviews', (size, g, c, n) => {
    const impl = actor(size);
    expect(impl.count).toBe(n);
    const pair = impl.parseBundle({ version: 2, general: zero(g), commander: zero(c) });
    expect(loadCommand(pair)).toBeUndefined();
    expect(() => actor('small').parseBundle(pair)).toThrow();
    for (const [slot, h] of [
      [-1, g],
      [1, c],
    ]) {
      const state = impl.initial(slot);
      const before = state.slice();
      state[3] = 0.5;
      expect(impl.initial(slot)).toEqual(before);
      const out = impl.infer(pair, slot, input, state);
      expect(out.logits).toEqual([0, 0]);
      expect(out.memory).toHaveLength(h);
      expect(out.memory[3]).toBe(0.25);
      expect(state[3]).toBe(0.5);
      expect(() => impl.infer(pair, slot, input, impl.initial(-1 - slot))).toThrow();
    }
  });
  it('rejects bad shapes, hidden layers, nonfinite numbers and accidental sizes', () => {
    expect(() => actor('constructor')).toThrow();
    expect(() => actor('medium').parseBundle(raw)).toThrow();
    for (const v of [Infinity, NaN, 1000]) {
      const bad = structuredClone(raw);
      bad.commander.plan[9] = v;
      expect(() => actor('small').parseBundle(bad)).toThrow();
    }
    const a = actor('small');
    expect(() => a.parseBundle({ ...raw, commander: { ...raw.commander, extra: [] } })).toThrow();
    const memory = a.initial(1);
    memory[0] = 1.1;
    expect(() => a.infer(parseBundle(raw), 1, input, memory)).toThrow();
  });
});
