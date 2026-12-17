import { digestState } from '../../digest.js';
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
const fingerprint = deployed ? digestState(deployed) : 'fair-fallback';

// A GRU state is meaningful only to the network that produced it. Reject
// stale development checkpoints rather than resuming with different weights.
export function compatibleState(mem: SideGeneralMemory) {
  const h = mem.neuralMemory;
  if (!mem.reviewCount) return h === undefined && mem.neuralFingerprint === undefined;
  if (mem.neuralFingerprint !== fingerprint) return false;
  // A sequence of keep-only reviews may have no hidden state yet. If the
  // record proves we ran inference, silently resetting it would change play.
  if (h === undefined) return !deployed || (!mem.neuralProposal && mem.replanCount === 0);
  return Array.isArray(h) && h.length === HIDDEN && h.every((x) => Number.isFinite(x) && Math.abs(x) <= 1);
}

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
  mem.neuralFingerprint = w.trainingSampler ? 'offline' : fingerprint;
  delete mem.neuralProposal;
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
    ? w.trainingSampler(
        view.side,
        view.tick,
        input,
        previous,
        plans.map((p) => p.id),
      )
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
  mem.neuralProposal = { count: plans.length, goal: choice.goal };
  const alternative = plans.filter((p) => p !== choice).sort((a, b) => b.score - a.score)[0];
  return {
    choice,
    alternative,
    work: plans.slice(basic.length).reduce((n, p) => n + p.workUnits, 0),
  };
}
