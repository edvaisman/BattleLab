import type { Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { commandTime } from '../command/fieldReply.js';
import { isWest, timingGames, type DirectId, type TimingId } from './fieldGames.js';
import { options, westChoices, westResult, westStep, westTick } from './west.js';

type Action = { group: string; order: Directive; label: string; selected: boolean; available: boolean };
type Step = {
  stop?: number;
  time: number;
  early: boolean;
  choosing: boolean;
  question: string;
  advice: string;
  proceed: string;
  actions: Action[];
};

/** The second stop exists only after the player actually chooses to wait
 * or withdraw. It never adds the follow-up order on the player's behalf. */
function timing(world: BattleSimulation, key: TimingId) {
  const plan = timingGames[key],
    t = world.tick;
  const { group, first, tick, next } = plan;
  const tape = world.mission!.spec.orders;
  const unit = world.formations.find((f) => f.id === group)!;
  const known = tape.filter((o) => o.group === group && o.tick <= t + 1);
  const ordered = (when: number) => known.filter((o) => o.tick === when + 1).at(-1)?.order;
  const initial = ordered(tick);
  const intervened = known.some((o) => o.tick > tick + 1 && o.tick <= next);
  const opted = initial === first.order && !intervened;
  const after = opted && t >= next;
  const due = after ? next : tick;
  const stop = t < tick ? tick : opted && t < next ? next : undefined;
  return { plan, unit, initial, after, due, stop, ordered, intervened };
}
export function directStop(world: BattleSimulation, key: DirectId) {
  return isWest(key) ? (world.tick < westTick ? westTick : undefined) : timing(world, key).stop;
}
export function directStep(world: BattleSimulation, key: DirectId): Step {
  if (isWest(key)) {
    const s = westStep(world);
    return {
      stop: s.stop,
      time: westTick,
      early: s.early,
      choosing: s.choosing,
      question: s.early
        ? 'Where should the cavalry fight? Who should hold the center?'
        : s.choosing
          ? 'Give one order or both.'
          : 'Watch the west and center posts.',
      advice: s.early
        ? 'The battle will pause at 26 seconds. Orders take direct control.'
        : s.choosing
          ? s.label
            ? 'Queued · ' + s.label
            : 'Unassigned troops follow their commander.'
          : s.label
            ? 'Orders given · ' + s.label
            : 'No orders from this panel.',
      proceed: s.selected.length ? 'Continue' : 'Delegate both',
      actions: options.map((id) => ({
        ...westChoices[id],
        selected: s.selected.includes(id),
        available: s.canSend(id),
      })),
    };
  }
  const s = timing(world, key);
  const { plan, after, due, stop } = s;
  const { first, direct, group, tick, next } = plan;
  const early = world.tick < tick,
    choosing = world.tick === due && world.winnerArmyId < 0;
  const sent = s.ordered(due);
  const menu = after ? [direct, { order: 'release', label: 'Hand back' } as const] : [first, direct];
  const label = menu.find((c) => c.order === sent)?.label;
  const guide = early
    ? 'The battle pauses at ' + commandTime(tick) + '. Orders take direct control.'
    : s.intervened
      ? 'An intervening order ended the plan.'
      : stop === next
        ? (choosing ? 'Queued · ' + first.label + '. ' : '') + 'Decide again at ' + commandTime(next) + '.'
        : choosing
          ? label
            ? 'Queued · ' + label
            : after
              ? 'You can also leave the current order in place.'
              : 'Choose an order or leave it to the commander.'
          : label
            ? 'Order given · ' + label
            : after
              ? 'The first order stands.'
              : 'No order from this panel.';
  return {
    time: early ? tick : (stop ?? due),
    stop,
    early,
    choosing,
    question: early
      ? plan.setup
      : choosing
        ? after
          ? plan.later
          : plan.now
        : stop === next
          ? 'Watch the approach.'
          : 'Watch the posts and the score.',
    advice: guide,
    proceed: sent ? 'Continue' : after ? plan.continueLabel : 'Delegate',
    actions: menu.map((c) => ({ ...c, group, selected: sent === c.order, available: choosing && !sent })),
  };
}
export function directResult(world: BattleSimulation, key: DirectId) {
  if (isWest(key)) return westResult(world);
  const { plan, unit, initial, ordered } = timing(world, key);
  const all = world.mission!.spec.orders;
  const end = ordered(plan.next);
  let title = 'Other orders';
  if (!all.length) title = 'Delegated';
  else if (all.length === 1 && initial === plan.direct.order) title = plan.direct.label;
  else if (all.length === 1 && initial === plan.first.order) title = plan.continueLabel;
  else if (all.length === 2 && initial === plan.first.order && end === plan.direct.order)
    title = plan.delayed;
  else if (all.length === 2 && initial === plan.first.order && end === 'release')
    title = plan.first.label + ' then hand back';
  return { title, remaining: plan.unit + ' · ' + unit.aliveCount + ' of ' + unit.initialCount + ' left' };
}
