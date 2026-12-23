/** Explicitly selected, headless self-play widths. Never infer the size
 * from untrusted layer lengths or broaden the release parser. */
import assert from 'node:assert/strict';
import { CONTEXT, GROUP, PLAN, observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import type { Bundle } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { forward, type Observation } from '../../../packages/simulation-core/src/v3/neural/network.js';

const dimensions = {
  small: [40, 24, 45830],
  medium: [96, 64, 232646],
  large: [224, 128, 1070918],
} as const;
export type Size = keyof typeof dimensions;
export function actor(size: string) {
  assert(Object.hasOwn(dimensions, size), 'Unknown research size');
  const [army, command, count] = dimensions[size as Size];
  const width = (slot: number) => (slot < 0 ? army : command);
  const initial = (slot: number) => Array<number>(width(slot)).fill(0);
  function parseBundle(raw: unknown) {
    const m = raw as Bundle;
    assert(m?.version === 2, 'Expected two actors');
    assert.deepEqual(Object.keys(m).sort(), ['commander', 'general', 'version']);
    let n = 0;
    for (const k of ['general', 'commander'] as const) {
      const h = k === 'general' ? army : command;
      const lengths: Record<keyof Bundle['general'], number> = {
        group: (GROUP + 1) * h,
        groupGate: h + 1,
        plan: (PLAN + 1) * h,
        planGate: h + 1,
        input: (CONTEXT + 2 * h + 1) * 3 * h,
        recurrent: (h + 1) * 3 * h,
        actor: (3 * h + 1) * 2 * h,
        logit: 2 * h + 1,
      };
      const layers = m[k];
      assert.deepEqual(Object.keys(layers).sort(), Object.keys(lengths).sort());
      for (const key of Object.keys(lengths) as (keyof typeof lengths)[]) {
        const v = layers[key];
        assert(
          Array.isArray(v) &&
            v.length === lengths[key] &&
            v.every((x) => Number.isFinite(x) && Math.abs(x) <= 100),
          'Invalid ' + k + ' ' + key,
        );
        n += v.length;
      }
    }
    assert.equal(n, count);
    return m;
  }
  function infer(bundle: Bundle, slot: number, input: Observation, old: number[]) {
    const h = width(slot);
    assert(
      old.length === h && old.every((v) => Number.isFinite(v) && Math.abs(v) <= 1),
      'Invalid previous state',
    );
    const result = forward(slot < 0 ? bundle.general : bundle.commander, input, old, h, true);
    assert(result.memory.length === h && result.memory.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
    assert(result.logits.length === input.plans.length && result.logits.every(Number.isFinite));
    return result;
  }
  function team(raw: unknown, pin: string): Council {
    const pair = parseBundle(raw);
    return {
      fingerprint: 'offline-scale-' + size + '-' + pin,
      pick(b, slot, duty, units, options, old) {
        assert.equal(b.v.vision, 'fair-reports');
        const r = infer(pair, slot, observe(b, slot, duty, units, options), old ?? initial(slot));
        return { ...r, index: r.logits.indexOf(Math.max(...r.logits)) };
      },
    };
  }
  return { initial, infer, parseBundle, team, count };
}
