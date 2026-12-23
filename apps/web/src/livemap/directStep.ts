import type { Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { commandTime, exactCommandTime } from '../command/fieldReply.js';
import type { CallCount } from './postControl.js';
import { describeCall } from '../command/reinforcement.js';
import {
  isWest,
  helpGames,
  isHelp,
  type HelpId,
  timingGames,
  type DirectId,
  type TimingId,
} from './fieldGames.js';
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
function situation(world: BattleSimulation, key: HelpId) {
  const plan = helpGames[key];
  const t = world.tick,
    tick = plan.tick;
  const s = world.mission!.current;
  const orders = world.mission!.spec.orders;
  const alternate = 'alternative' in plan ? plan.alternative : undefined;
  const first = orders.find(
    (o) => o.tick === tick + 1 && o.tick <= t + 1 && (o.group === plan.group || o.group === alternate),
  );
  const group = first?.group ?? plan.group;
  const unit = world.formations.find((f) => f.id === group)!;
  const queued = orders.filter((o) => o.tick === t + 1 && o.group === group).at(-1)?.order;
  const r = s.reinforcements
    ?.slice()
    .reverse()
    .find((a) => a.unit === unit.index && a.post === 1 && a.at <= t);
  const name = group === alternate ? 'Cavalry' : 'Spears';
  return { group, tick, unit, orders, queued, r, alternate, name };
}

/** Waiting is a player contingency. It doesn't freeze the unit or send a
 * second manual order. A pause before dispatch lets the player override it. */
function helpStep(world: BattleSimulation, key: HelpId, counts?: CallCount[]): Step {
  const { group, tick, unit, queued, r, alternate, name } = situation(world, key);
  const early = world.tick < tick,
    first = world.tick === tick;
  const pending = r?.status === 'waiting' || r?.status === 'called';
  const choosing = (first || pending) && world.winnerArmyId < 0;
  const menu: Pick<Action, 'order' | 'label' | 'group'>[] = !first
    ? [
        { group, order: 'release', label: 'Cancel plan' },
        { group, order: 'supply-center', label: 'Send now' },
      ]
    : alternate
      ? [
          { group: helpGames[key].group, order: 'reinforce-center', label: '200 spears' },
          { group: alternate, order: 'reinforce-center', label: '100 riders' },
        ]
      : [
          { group, order: 'reinforce-center', label: 'Wait for losses' },
          { group, order: 'supply-center', label: 'Send now' },
        ];
  let advice: string;
  if (queued === 'release') advice = 'Cancellation queued. The commander keeps control.';
  else if (queued === 'reinforce-center')
    advice = 'Plan queued. ' + name + ' stay under command until a call.';
  else if (queued === 'supply-center') advice = 'Order queued. ' + name + ' will go directly to the center.';
  else if (r) advice = describeCall(world, 0, r, counts);
  else if (early) advice = '1,500 on each side. The clock will pause at 0:26.';
  else if (first)
    advice = alternate
      ? 'Pick one group. Both stay under command until the call.'
      : 'Wait for the call, send help now or let the commander decide.';
  else if (alternate) advice = 'The commander chooses how to use both groups.';
  else
    advice = world.mission!.current.groups[unit.index].lock
      ? 'Watch the two posts and the score.'
      : 'The commander controls the spears.';
  return {
    time: tick,
    stop: early ? tick : undefined,
    early,
    choosing,
    question:
      early || first
        ? alternate
          ? 'Who helps if a center group loses 20%?'
          : 'Divert west spears if a center group loses 20%?'
        : pending
          ? name + ' · Pause to change your plan.'
          : alternate && r
            ? name + ' · ' + unit.aliveCount + ' of ' + unit.initialCount + ' left'
            : 'Watch the west and the center.',
    advice,
    proceed: queued || !first ? 'Continue' : 'Delegate',
    actions: menu.map((c) => ({
      ...c,
      selected: queued === c.order && group === c.group,
      available: choosing && !queued,
    })),
  };
}

export function directStop(world: BattleSimulation, key: DirectId) {
  if (isHelp(key)) return world.tick < helpGames[key].tick ? helpGames[key].tick : undefined;
  return isWest(key) ? (world.tick < westTick ? westTick : undefined) : timing(world, key).stop;
}
export function directStep(world: BattleSimulation, key: DirectId, counts?: CallCount[]): Step {
  if (isHelp(key)) return helpStep(world, key, counts);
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
export function directResult(world: BattleSimulation, key: DirectId, counts?: CallCount[]) {
  if (isHelp(key)) {
    const { group, tick, unit, orders, r, alternate, name } = situation(world, key);
    const only =
      orders.length === 1 && orders[0].group === group && orders[0].tick === tick + 1
        ? orders[0].order
        : undefined;
    const title = !orders.length
      ? 'Delegated'
      : only === 'reinforce-center'
        ? alternate
          ? name
          : 'Wait for losses'
        : only === 'supply-center'
          ? 'Send now'
          : orders.length === 2 &&
              r?.status === 'cancelled' &&
              orders[1].group === group &&
              orders[1].order === 'release'
            ? 'Plan cancelled'
            : 'Other orders';
    const remaining = name + ' · ' + unit.aliveCount + ' of ' + unit.initialCount + ' left';
    if (alternate) {
      // Compare the same formations, including on a delegated run. The
      // clock can stop at different times even when both choices win.
      const army = world.formations.filter((f) => f.armyId === 0);
      const left = (id: string) => {
        const f = army.find((item) => item.id === id)!;
        return f.aliveCount + '/' + f.initialCount;
      };
      const alive = army.reduce((sum, f) => sum + f.aliveCount, 0);
      const total = army.reduce((sum, f) => sum + f.initialCount, 0);
      const detail =
        'At ' +
        exactCommandTime(world.tick) +
        ' · ' +
        alive.toLocaleString('en-US') +
        ' of ' +
        total.toLocaleString('en-US') +
        ' left\nRiders ' +
        left(alternate) +
        ' · Spears ' +
        left(helpGames[key].group);
      return { title, remaining: r ? detail + '\n' + describeCall(world, 0, r, counts) : detail };
    }
    return { title, remaining: r ? remaining + '\n' + describeCall(world, 0, r, counts) : remaining };
  }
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
