import { requestReview } from '@battlelab/scenario-schema';
import { intentLabel, taskNames, type BattleSimulation } from '@battlelab/simulation-core';
import { methods } from '../command/commandTree.js';
import { fieldGames, type FieldGameId } from './fieldGames.js';

/** Display the current instruction separately from the action now underway.
 * A formation can be recovering while it has an order to sweep the wing. */
export function orchardStatus(world: BattleSimulation, key: FieldGameId) {
  const { id, group, review } = fieldGames[key];
  if (id !== 'neon_long_orchard_wooded' || world.tick < review) return;
  const unit = world.formations.find((f) => f.armyId === 0 && f.id === group);
  if (!unit) return;
  const g = world.mission!.current.groups[unit.index];
  const field = g.field;
  if (!field || g.lock) return;
  if (!unit.aliveCount) return unit.name + ' · No survivors';
  const { method, task } = field.order;
  const order = method ? methods[method] : taskNames[task];
  const now = field.leg ? intentLabel(field.leg.intent, false) : 'No active maneuver';
  return (
    unit.name +
    ' · ' +
    unit.aliveCount +
    ' of ' +
    unit.initialCount +
    ' left\nOrder · ' +
    order +
    '   /   Now · ' +
    now
  );
}

/** Decide which choice to display from this battle's dated player orders.
 * A refusal never queues anything. The optional second stop is the first
 * reply itself, leaving a full review interval for a player decision. */
export function fieldStep(world: BattleSimulation, key: FieldGameId) {
  const plan = fieldGames[key],
    { review, group, request } = plan;
  const m = world.mission!,
    t = world.tick;
  const unit = world.formations.find((f) => f.id === group)!;
  const delivered = (when: number) =>
    m.current.fieldOrders?.find(
      (r) => r.tick === when && r.unit === unit.index && r.request === request && r.tick <= t,
    );
  const sentFor = (when: number) =>
    m.spec.orders.some(
      (o) => o.group === group && o.order === request && requestReview(o.tick) === when && o.tick <= t + 1,
    );
  const sent = sentFor(review);
  const first = delivered(review);
  const revisit = 'revisit' in plan && plan.revisit;
  const next = requestReview(review + 1);
  const second = revisit && first?.status === 'refused' ? delivered(next) : undefined;
  const again = !!(
    revisit &&
    first?.status === 'refused' &&
    m.current.generalDecision?.sides[unit.armyId].chain?.commanders[first.slot]?.members.includes(
      unit.index,
    ) &&
    t >= review &&
    t < next &&
    !m.spec.orders.some((o) => o.group === group && o.tick > review && o.tick <= t + 1 && o.order !== request)
  );
  const repeated = !!(revisit && first?.status === 'refused' && sentFor(next));
  const stop = t < review - 1 ? review - 1 : revisit && sent && t === review - 1 ? review : undefined;
  return {
    plan,
    unit,
    stop,
    first,
    second,
    next,
    repeated,
    again,
    sent,
    early: t < review - 1,
    canAsk: (t === review - 1 && !sent) || (again && !repeated),
  };
}
