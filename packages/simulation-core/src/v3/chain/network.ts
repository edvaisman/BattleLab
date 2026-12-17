import { digestState } from '../../digest.js';
import { forward, type Model, type Observation } from '../neural/network.js';
import { CONTEXT, GROUP, PLAN, observe } from './features.js';
import type { Council } from './review.js';

type Layers = Model['layers'];
export interface Bundle {
  version: 2;
  general: Layers;
  commander: Layers;
}
export const ARMY = 40,
  COMMAND = 24;
export const width = (slot: number) => (slot < 0 ? ARMY : COMMAND);
export const initial = (slot: number) => new Array<number>(width(slot)).fill(0);
export function parseBundle(raw: unknown): Bundle {
  const model = raw as Bundle;
  if (model?.version !== 2) throw Error('Unsupported command network');
  for (const role of ['general', 'commander'] as const) {
    const h = role === 'general' ? ARMY : COMMAND;
    const dims: Record<keyof Layers, [number, number]> = {
      group: [GROUP, h],
      groupGate: [h, 1],
      plan: [PLAN, h],
      planGate: [h, 1],
      input: [CONTEXT + 2 * h, 3 * h],
      recurrent: [h, 3 * h],
      actor: [3 * h, 2 * h],
      logit: [2 * h, 1],
    };
    for (const name of Object.keys(dims) as (keyof Layers)[]) {
      const [n, m] = dims[name],
        a = model[role]?.[name];
      if (
        !Array.isArray(a) ||
        a.length !== (n + 1) * m ||
        !a.every((x) => Number.isFinite(x) && Math.abs(x) <= 100)
      )
        throw Error('Invalid ' + role + ' layer ' + name);
    }
  }
  return model;
}

export function infer(bundle: Bundle, slot: number, input: Observation, memory: number[]) {
  if (memory.length !== width(slot)) throw Error('Wrong recurrent state size');
  return forward(slot < 0 ? bundle.general : bundle.commander, input, memory, width(slot), true);
}

/** One army policy and a separate policy shared by all commanders.
 * Memory is passed by the command slot, never shared via this object. */
export function council(raw: unknown): Council {
  const model = parseBundle(raw);
  return {
    fingerprint: digestState(model),
    pick(b, slot, duty, units, options, previous) {
      const result = infer(model, slot, observe(b, slot, duty, units, options), previous ?? initial(slot));
      return { ...result, index: result.logits.indexOf(Math.max(...result.logits)) };
    },
  };
}
