import type { BattleSimulation } from '../../BattleSimulation.js';
import type { CandidatePlan, SideGeneralMemory } from '../armyGeneral.js';
import type { GeneralView } from '../generalView.js';
import type { MissionState } from '../state.js';
import { features } from './features.js';
import { greedy, HIDDEN, initialMemory, parseModel, type Model } from './network.js';
import { allocationOptions } from './options.js';
import raw from './weights.json';

function load(): Model | undefined {
  try {
    return parseModel(raw);
  } catch {
    return undefined;
  }
}
const deployed = load();

/** The sampler is an offline-only seam. Browser and replay always choose
 * the same maximum with the weights pinned to the serialized mode. */
export function choosePlan(
  w: BattleSimulation,
  s: MissionState,
  view: GeneralView,
  mem: SideGeneralMemory,
  basic: CandidatePlan[],
  missed: boolean,
) {
  if (!deployed && !w.trainingSampler) return undefined;
  const plans = [...basic, ...allocationOptions(w, s, view, mem.reviewCount === 0)];
  const keep = plans.find((p) => p.id === 'keep')!;
  if (plans.length === 1) {
    keep.score = 0;
    return { choice: keep, alternative: keep, work: 0 };
  }
  const input = features(view, plans, missed);
  const previous = mem.neuralMemory ?? initialMemory();
  const result = w.trainingSampler
    ? w.trainingSampler(view.side, view.tick, input, previous)
    : greedy(deployed!, input, previous);
  if (
    !plans[result.index] ||
    result.logits.length !== plans.length ||
    result.memory.length !== HIDDEN ||
    !result.logits.every(Number.isFinite) ||
    !result.memory.every(Number.isFinite)
  )
    return undefined;
  mem.neuralMemory = result.memory;
  // These are policy logits, not the scripted estimates or win probabilities.
  for (const [i, p] of plans.entries()) p.score = result.logits[i];
  const choice = plans[result.index];
  const alternative = plans.filter((p) => p !== choice).sort((a, b) => b.score - a.score)[0];
  return { choice, alternative, work: plans.slice(basic.length).reduce((n, p) => n + p.workUnits, 0) };
}
