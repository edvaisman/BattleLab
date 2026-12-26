/** Replay only the observations a single neural command actually saw.
 * The decision log lives in the exercise's worker. We never pass it to
 * the main thread or let a reconstructed state influence active play. */
import { SELF_PLAY, type ArmyId } from '@battlelab/scenario-schema';
import type { Council } from '../../../../packages/simulation-core/src/v3/chain/review.js';
import { observe } from '../../../../packages/simulation-core/src/v3/chain/features.js';
import { infer, initial, parseBundle } from '../../../../packages/simulation-core/src/v3/chain/network.js';
import raw from '../../../../packages/simulation-core/src/v3/chain/weights.json';
import type { Option } from './reconsider.js';
import { check, type Coach } from './rules.js';
import { modelAt, selfPlay } from '../../../../packages/simulation-core/src/v3/chain/controller.js';
import { neon } from '../../../../packages/simulation-core/src/v3/chain/models.js';

const model = parseBundle(raw);
type Input = Parameters<Council['pick']>;
function actor(team: Coach, slot: number) {
  const mode = modelAt(team, slot);
  if (mode !== 'neural-v2' && mode !== SELF_PLAY) return neon[mode];
  const weights = mode === SELF_PLAY ? selfPlay?.model : model;
  if (!weights) throw Error('Self-play model unavailable');
  return {
    initial,
    infer: (slot: number, obs: ReturnType<typeof observe>, m: number[]) => infer(weights, slot, obs, m),
  };
}
type Decision = {
  mode: Coach;
  tick: number;
  side: ArmyId;
  slot: number;
  input: ReturnType<typeof observe>;
  previous: number[];
  next: number[];
  selected: number;
  menu: Option[];
};
export type Chronicle = readonly Decision[];
export type Recall = {
  previous: number[];
  // Actions are historical labels for the player, never extra network inputs.
  actions: Option[];
  // Each range describes how many immediately preceding inputs were used.
  choices: { from: number; to: number; choice: Option }[];
  stable: number;
};

export class DecisionLog {
  private rows: Decision[] = [];
  add(args: Input, vote: ReturnType<Council['pick']>, mode: Coach = 'neural-v2') {
    const [b, slot, duty, units, menu, prior] = args;
    check(b.v.vision === 'fair-reports' && vote.memory && menu.length > 1 && menu[vote.index]);
    this.rows.push({
      mode,
      tick: b.v.tick,
      side: b.v.side,
      slot,
      input: observe(b, slot, duty, units, menu),
      previous: prior?.slice() ?? actor(mode, slot).initial(slot),
      next: vote.memory.slice(),
      selected: vote.index,
      menu: menu.map((q) => ({ id: q.id, focus: 'focus' in q ? q.focus : -1 })),
    });
  }
  // Both peeking at an upcoming decision and undo restore the world
  // immediately before the review. Drop the matching observations too.
  rewind(tick: number) {
    while (this.rows.length && this.rows.at(-1)!.tick >= tick) this.rows.pop();
  }
  snapshot(): Chronicle {
    // Entries are never edited, so only the list needs to be copied.
    return this.rows.slice();
  }
}

function same(a: number[], b: number[]) {
  return a.length === b.length && a.every((x, i) => x === b[i] && Number.isFinite(x));
}

/** Feed every suffix of the real input history to a fresh copy. This
 * measures choice sensitivity, not what a particular neuron represents.
 * Check the entire trajectory against stored state before showing a range. */
export function recall(
  history: Chronicle,
  side: ArmyId,
  tick: number,
  slot: number,
  menu: Option[],
  normal: number,
  empty: number,
  before: number[],
  after: number[],
): Recall {
  const path = history.filter((p) => p.side === side && p.slot === slot && p.tick <= tick);
  const current = path.at(-1);
  check(current && current.tick === tick && path.length > 1 && current.selected === normal);
  check(
    menu.length === current.menu.length &&
      menu.every((q, i) => q.id === current.menu[i].id && q.focus === current.menu[i].focus),
  );
  check(
    same(before, current.previous) && same(after, current.next),
    'This command belongs to another decision.',
  );
  check(
    path.every((p) => p.mode === current.mode),
    'The command changed models during the battle.',
  );
  const net = actor(current.mode, slot);
  const earlier = path.slice(0, -1);
  const choices: Recall['choices'] = [];
  let last = -1;
  for (let count = 0; count <= earlier.length; count++) {
    const complete = count === earlier.length;
    let memory = net.initial(slot),
      index = -1;
    for (let i = earlier.length - count; i < path.length; i++) {
      const p = path[i];
      if (complete) {
        check(p.menu[p.selected] && p.menu.length === p.input.plans.length);
        check(p.tick % 100 === 20 && (!i || p.tick > path[i - 1].tick));
        check(same(memory, p.previous), 'The start of this decision could not be verified.');
      }
      const result = net.infer(slot, p.input, memory);
      memory = result.memory;
      if (complete) check(same(memory, p.next), 'The end of this decision could not be verified.');
      if (i === earlier.length) index = result.logits.indexOf(Math.max(...result.logits));
    }
    check(menu[index] && (count || index === empty) && (!complete || index === normal));
    if (index === last) choices.at(-1)!.to = count;
    else choices.push({ from: count, to: count, choice: menu[index] });
    last = index;
  }
  // An earlier short suffix might also match once and then flip again.
  return {
    previous: earlier.map((x) => x.tick),
    actions: earlier.map((x) => x.menu[x.selected]),
    choices,
    stable: choices.at(-1)!.from,
  };
}

/** After the official ending, find our own automatic decisions where the
 * same input and empty memory produce a different legal index. The live
 * turn at the start can contain player orders and is deliberately excluded. */
export function* candidates(history: Chronicle, side: ArmyId, start: number) {
  for (const item of history) {
    if (item.side !== side || item.tick <= start) continue;
    const { tick, slot, input } = item;
    const net = actor(item.mode, slot);
    const { logits } = net.infer(slot, input, net.initial(slot));
    const index = logits.indexOf(Math.max(...logits));
    check(item.menu[index]);
    if (item.selected !== index) yield { tick, slot, index };
  }
}
