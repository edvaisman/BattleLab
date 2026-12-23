/** One legal vote by the commander who received a transfer. The observation,
 * logits and recurrent state stay private in the simulation Worker. */
import type { Council } from '../../../../packages/simulation-core/src/v3/chain/review.js';
import type { CommandState, TacticPlan } from '../../../../packages/simulation-core/src/v3/chain/types.js';
import type { Watch, Standing } from './standing.js';
import type { Work } from './comparison.js';
import { differences, changed } from './order-difference.js';
import { check } from './rules.js';

type Vote = ReturnType<Council['pick']>;
export type ReceivingMenu = {
  tick: number;
  slot: number;
  normal: number;
  selected?: number;
  options: { id: string; orders: Work[] }[];
};
export function chooseFrom(m: ReceivingMenu, index: number) {
  check(
    Number.isInteger(index) &&
      index >= 0 &&
      index < m.options.length &&
      index !== m.normal &&
      m.selected === undefined,
    'Choose a different commander tactic.',
  );
  return m.options[index];
}
function option(item: TacticPlan, slot: number) {
  const orders: Work[] = item.orders
    .map((a) => ({
      unit: a.groupIndex,
      slot,
      x: a.x,
      z: a.z,
      partner: a.partner,
      method: a.method,
      task: a.task,
    }))
    .sort((a, b) => a.unit - b.unit);
  return { id: item.id, orders };
}
export class ReceivingVote {
  menu?: ReceivingMenu;
  private inputs?: string;
  private accepted?: string;
  constructor(readonly trial?: { source: ReceivingVote; index: number }) {
    if (trial) {
      check(trial.source.menu && trial.source.inputs && trial.source.accepted);
      chooseFrom(trial.source.menu, trial.index);
    }
  }
  plan(choices: Map<number, number>, watch: Watch) {
    if (!this.trial) return;
    const m = this.trial.source.menu!;
    const q = watch.receipt.order;
    check(q && q.tick === m.tick && q.signal.sector === m.slot && q.transfers.length);
    choices.set(m.slot, this.trial.index);
  }
  decide(args: Parameters<Council['pick']>, vote: Vote, watch: Watch) {
    const [b, slot, duty, , menu] = args;
    const q = watch.receipt.order;
    if (!q || b.v.tick !== q.tick || slot !== q.signal.sector || !q.transfers.length) return vote;
    check(
      !this.menu &&
        b.v.side === watch.side &&
        duty === 'reinforce' &&
        !q.local &&
        menu.length >= 2 &&
        menu.every((m) => 'orders' in m),
    );
    const options = (menu as TacticPlan[]).map((m) => option(m, slot));
    for (const p of options) {
      check(
        q.transfers.every((t) => t.to === slot && p.orders.filter((a) => a.unit === t.unit).length === 1),
      );
    }
    const inputs = JSON.stringify([args, vote]);
    this.inputs = inputs;
    this.menu = { tick: q.tick, slot, options, normal: vote.index };
    if (!this.trial) return vote;
    const { source, index } = this.trial;
    check(
      source.inputs === inputs && JSON.stringify(this.menu) === JSON.stringify(source.menu),
      'The commander faced a different choice.',
    );
    chooseFrom(this.menu, index);
    this.menu.selected = index;
    return { ...vote, index };
  }
  confirm(c: CommandState, watch: Watch) {
    const q = watch.receipt.order!;
    if (!q.transfers.length) return;
    const r = c.commanders[q.signal.sector];
    check(
      c.directive === 'reinforce' &&
        c.focus === q.signal.sector &&
        JSON.stringify(c.transfers) === JSON.stringify(q.transfers),
    );
    if (r.choices === 1) {
      check(!this.trial && !this.menu);
      return;
    }
    const menu = this.menu;
    check(
      menu && r.choices === menu.options.length && r.tactic === menu.options[menu.selected ?? menu.normal].id,
    );
    this.accepted = JSON.stringify([
      c.memory,
      c.transfers,
      c.reserves,
      c.unavailable,
      c.commanders.map((a) => [a.slot, a.duty, a.members, a.memory, a.slot === menu.slot ? null : a.tactic]),
    ]);
    if (this.trial) check(this.accepted === this.trial.source.accepted);
  }
  validate(s: Standing) {
    if (!this.menu) {
      check(!this.trial);
      return;
    }
    const { tick, slot, options, normal, selected } = this.menu;
    check(this.accepted && this.inputs && s.order && s.order.tick === tick && s.order.signal.sector === slot);
    const here = (a: Work[]) => a.filter((w) => w.slot === slot);
    const elsewhere = (a: Work[]) => a.filter((w) => w.slot !== slot);
    const same = (a: Work[], b: Work[]) => a.length === b.length && !changed(differences(a, b));
    check(
      same(options[selected ?? normal].orders, here(s.assigned)),
      'Accepted orders differ from this tactic.',
    );
    if (this.trial) {
      check(
        selected === this.trial.index &&
          same(options[normal].orders, here(s.without)) &&
          same(elsewhere(s.assigned), elsewhere(s.without)),
        'Another commander changed at the same review.',
      );
    } else check(selected === undefined);
    return structuredClone(this.menu);
  }
}
