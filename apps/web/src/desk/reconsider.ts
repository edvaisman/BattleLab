/** A second look at one decision after both battles have ended.
 * Each policy call is confined to its own review and private memory. */
import type { ArmyId } from '@battlelab/scenario-schema';
import { policyFor } from '../../../../packages/simulation-core/src/v3/chain/controller.js';
import {
  planCommand,
  scripted,
  type Council,
} from '../../../../packages/simulation-core/src/v3/chain/review.js';
import type { Board, CommandState } from '../../../../packages/simulation-core/src/v3/chain/types.js';
import type { Work, Complete, Comparison } from './comparison.js';
import { candidates, recall, type Chronicle, type Recall } from './memory.js';
import { check, type Setup } from './rules.js';

export type Consultation = { board: Board; prior?: CommandState };
export type Option = { id: string; focus: number };
type Vote = { slot: number; options: Option[]; normal: number; after?: number[] };
export type Substitution = { slot: number; index: number };
type Change = { before: Work[]; after: Work[] };
type Signal = 'sighting' | 'dispatches' | 'reports' | 'general' | 'commanders' | number | { slot: number };
type Test = { signal: Signal; choice: boolean; changes: Change; match?: number; recall?: Recall };
export type Alternative = Substitution & {
  original: Option;
  proposed: Option;
  orders: Work[];
  changes: Change;
};
export type Moment = {
  tick: number;
  side: ArmyId;
  previous: boolean;
  original: Work[];
  tests: Test[];
  alternatives: Alternative[];
};
export type Trial = { moment: Moment; alternative: Alternative; recall?: Recall };
export type MemoryOrder = { tick: number; alternative: Alternative; recall: Recall };
export type Selection = { moment: number; alternative: number };

export function sameOrder(x: Work, y: Work) {
  return (
    x.unit === y.unit &&
    x.slot === y.slot &&
    x.task === y.task &&
    x.method === y.method &&
    x.partner === y.partner &&
    x.x === y.x &&
    x.z === y.z
  );
}
export function differences(before: Work[], after: Work[]): Change {
  const changed = (a: Work[], b: Work[]) => a.filter((x) => !b.some((y) => sameOrder(x, y)));
  return { before: changed(before, after), after: changed(after, before) };
}
export const changed = (d: Change) => d.before.length + d.after.length > 0;

function read({ board, prior }: Consultation, brain: Council, replace?: Substitution) {
  const votes: Vote[] = [];
  let seen = false;
  const { plan, chain } = planCommand(board, prior, {
    fingerprint: brain.fingerprint,
    pick(...args) {
      const [, slot, , , options] = args;
      const normal = brain.pick(...args);
      votes.push({
        slot,
        normal: normal.index,
        after: normal.memory,
        options: options.map((o) => ({ id: o.id, focus: 'focus' in o ? o.focus : -1 })),
      });
      if (slot !== replace?.slot) return normal;
      check(!seen && options[replace.index] && Number.isInteger(replace.index));
      seen = true;
      return { ...normal, index: replace.index };
    },
  });
  check(!replace || seen);
  const orders = plan.assignments
    .map((o) => ({
      unit: o.groupIndex,
      slot: o.issuer!.slot,
      task: o.task,
      method: o.method,
      partner: o.partner,
      x: o.x,
      z: o.z,
    }))
    .sort((a, b) => a.unit - b.unit);
  return {
    votes,
    orders,
    choice: JSON.stringify([chain.directive, chain.focus, chain.commanders.map((c) => c.tactic)]),
  };
}

/** Remove the sighting and the two counts derived from its estimated
 * size together. Public control, timing and all friendly state stay fixed. */
export function without(source: Consultation, signal: Signal): Consultation {
  const copy = structuredClone(source),
    { board: b, prior } = copy;
  if (signal === 'sighting' || signal === 'reports') {
    delete b.contact;
    b.v.groups = b.v.groups.filter((g) => g.relation === 'own');
    b.v.other.present = 0;
    for (const z of b.v.zones) z.other = 0;
  }
  if (signal === 'dispatches' || signal === 'reports') b.v.dispatches = [];
  else if (typeof signal === 'number') {
    check(Number.isInteger(signal) && signal >= 0 && signal < b.v.dispatches.length);
    b.v.dispatches.splice(signal, 1);
  } else if (signal === 'general' && prior) delete prior.memory;
  else if (signal === 'commanders' && prior) for (const c of prior.commanders) delete c.memory;
  else if (typeof signal === 'object') {
    const commander = prior?.commanders[signal.slot];
    check(Number.isInteger(signal.slot) && commander?.memory);
    delete commander.memory;
  }
  return copy;
}

/** All observed orders must be accounted for before offering a change.
 * Removing a signal only tests a copy. A full replay can only choose an
 * index from the original menu with the real reports still present. */
export function reconsider(
  input: Consultation,
  setup: Setup,
  accepted: Work[],
  previous: boolean,
  history?: Chronicle,
): Moment {
  const { board: b, prior } = input;
  const { tick, side } = b.v;
  const neural = side === setup.side || setup.rival === 'neural-v2';
  const brain = policyFor(side === setup.side ? 'neural-v2' : setup.rival);
  check(b.v.vision === 'fair-reports' && (!neural || brain !== scripted));
  const original = read(input, brain);
  check(
    !changed(differences(original.orders, accepted)) && accepted.length === original.orders.length,
    'This decision could not be matched to the orders in the replay.',
  );
  const signals: Signal[] = [];
  if (b.contact) signals.push('sighting');
  if (b.v.dispatches.length) signals.push('dispatches');
  if (neural && prior?.memory && original.votes.some((v) => v.slot === -1)) signals.push('general');
  if (neural && original.votes.some((v) => v.slot >= 0 && prior?.commanders[v.slot]?.memory))
    signals.push('commanders');
  if (b.contact && b.v.dispatches.length) signals.push('reports');
  if (b.v.dispatches.length > 1) signals.push(...b.v.dispatches.map((_, index) => index));
  if (neural)
    for (const { slot } of original.votes) {
      if (slot >= 0 && prior?.commanders[slot]?.memory) signals.push({ slot });
    }
  const tests: Test[] = signals.map((signal) => {
    const alt = read(without(input, signal), brain);
    const test: Test = {
      signal,
      choice: alt.choice !== original.choice,
      changes: differences(original.orders, alt.orders),
    };
    const slot = signal === 'general' ? -1 : typeof signal === 'object' ? signal.slot : undefined;
    if (history && slot !== undefined && changed(test.changes)) {
      const full = original.votes.find((v) => v.slot === slot);
      const empty = alt.votes.find((v) => v.slot === slot);
      check(
        full &&
          empty &&
          full.normal !== empty.normal &&
          JSON.stringify(full.options) === JSON.stringify(empty.options),
      );
      const previous = slot === -1 ? prior?.memory : prior?.commanders[slot]?.memory;
      check(previous && full.after);
      test.recall = recall(
        history,
        side,
        tick,
        slot,
        full.options,
        full.normal,
        empty.normal,
        previous,
        full.after,
      );
    }
    return test;
  });
  const alternatives: Alternative[] = [];
  for (const v of original.votes) {
    for (const [index, proposed] of v.options.entries()) {
      if (index === v.normal) continue;
      const replacement = { slot: v.slot, index };
      const { orders } = read(input, brain, replacement);
      alternatives.push({
        ...replacement,
        original: v.options[v.normal],
        proposed,
        orders,
        changes: differences(original.orders, orders),
      });
    }
  }
  // A probe never changes a live observation. Offer an alternative only
  // when a single lawful menu choice has exactly the same assignment delta.
  for (const t of tests) {
    if (!changed(t.changes)) continue;
    const matches = alternatives.flatMap((a, i) =>
      !changed(differences(t.changes.before, a.changes.before)) &&
      !changed(differences(t.changes.after, a.changes.after))
        ? [i]
        : [],
    );
    if (matches.length === 1) t.match = matches[0];
  }
  return { tick, side, previous, original: accepted, tests, alternatives };
}

export function investigate(now: Complete, then: Complete, comparison: Comparison, setup: Setup) {
  const moments: Moment[] = [];
  for (const key of ['rival', 'counter'] as const) {
    const time = comparison[key]?.tick;
    if (!time || time <= now.movie.frames[0].tick) continue;
    const side = key === 'rival' ? 1 - setup.side : setup.side;
    // Start with the attempt where the changed orders are most visible.
    const order = comparison[key]!.then.length > comparison[key]!.now.length ? [then, now] : [now, then];
    for (const source of order) {
      const input = source.consultations.get(time * 2 + side);
      if (!input) continue; // Every choice was forced.
      const issued = source.movie.orders[side].find((t) => t.tick === time)!;
      check(input.board.v.tick === time && input.board.v.side === side && issued);
      moments.push(reconsider(input, setup, issued.units, source === then, source.history));
    }
  }
  return moments;
}

/** Only the latest completed battle. Retain changes to real assignments,
 * even when several options could give the same work. The recorded index
 * identifies the actual legal move the empty-state model preferred. */
export function memoryOrders(source: Complete, setup: Setup) {
  const result: MemoryOrder[] = [];
  const { history, movie } = source;
  const { side } = setup;
  check(history && movie.frames.length);
  let last: Moment | undefined;
  for (const { tick, slot, index } of candidates(history, side, movie.frames[0].tick)) {
    if (last?.tick !== tick) {
      const input = source.consultations.get(2 * tick + side);
      const issued = movie.orders[side].find((r) => r.tick === tick);
      check(input && issued && input.board.v.tick === tick && input.board.v.side === side);
      last = reconsider(input, setup, issued.units, false, history);
    }
    const alt = last.alternatives.find((a) => a.slot === slot && a.index === index);
    check(alt);
    if (!changed(alt.changes)) continue;
    const probe = last.tests.find((t) =>
      slot < 0 ? t.signal === 'general' : typeof t.signal === 'object' && t.signal.slot === slot,
    );
    check(
      probe?.recall &&
        !changed(differences(probe.changes.before, alt.changes.before)) &&
        !changed(differences(probe.changes.after, alt.changes.after)),
      'The proposed move did not reproduce this command.',
    );
    result.push({ tick, alternative: alt, recall: probe.recall });
  }
  return result;
}

export function memoryTrial(
  source: Complete,
  choices: MemoryOrder[] | undefined,
  side: ArmyId,
  i: number,
): Trial {
  check(Number.isInteger(i) && choices?.[i], 'Select a decision from the finished battle.');
  const { tick, alternative, recall } = choices[i];
  const issued = source.movie.orders[side].find((t) => t.tick === tick);
  check(issued && tick > source.movie.frames[0].tick && changed(alternative.changes));
  const moment: Moment = {
    tick,
    side,
    previous: false,
    original: issued.units,
    tests: [],
    alternatives: [alternative],
  };
  return { moment, alternative, recall };
}

export function selected(moments: Moment[] | undefined, pick: Selection): Trial {
  check(Number.isInteger(pick.moment) && Number.isInteger(pick.alternative));
  const moment = moments?.[pick.moment],
    alternative = moment?.alternatives[pick.alternative];
  check(moment && alternative, 'Choose an available decision in the completed comparison.');
  return { moment, alternative };
}

export function confirm(
  test: Trial,
  after: Complete,
  before: Complete,
  comparison: Comparison,
  side: ArmyId,
) {
  const { moment: m, alternative: q } = test;
  const mine = m.side === side;
  const first = mine ? comparison.own : comparison.rival;
  const other = mine ? comparison.rival : comparison.own;
  const actual = after.movie.orders[m.side].find((t) => t.tick === m.tick);
  const sameTime = before.movie.orders[1 - m.side].find((t) => t.tick === m.tick);
  check(
    actual &&
      sameTime &&
      actual.units.length === q.orders.length &&
      !changed(differences(actual.units, q.orders)),
    'The alternate orders could not be verified.',
  );
  check((!first || first.tick >= m.tick) && (!other || other.tick > m.tick) && comparison.until >= m.tick);
  for (const result of [comparison.motion, comparison.lives, comparison.casualties, comparison.points])
    check(result === undefined || result >= m.tick, 'The histories differed before the test.');
  if (changed(q.changes)) check(first?.tick === m.tick);
}
