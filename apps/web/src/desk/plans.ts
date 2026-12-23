/** One detached request. The only mutable decisions are indices into the real
 * menus. Changing the General invalidates every previous commander override. */
import { policyFor } from '../../../../packages/simulation-core/src/v3/chain/controller.js';
import {
  planCommand,
  scripted,
  type Council,
} from '../../../../packages/simulation-core/src/v3/chain/review.js';
import type {
  Board,
  CommandState,
  DirectivePlan,
  TacticPlan,
} from '../../../../packages/simulation-core/src/v3/chain/types.js';
import type { PlannedAssignment } from '../../../../packages/simulation-core/src/v3/armyGeneral.js';
import { check, front, type Coach } from './rules.js';

export type Picks = Map<number, number>;
export function recommendation(args: Parameters<Council['pick']>, choices: Picks, team: Coach = 'neural-v2') {
  const adviser = policyFor(team);
  check(adviser !== scripted && args[0].v.vision === 'fair-reports', 'Trained command is unavailable.');
  const standard = adviser.pick(...args);
  const slot = args[1],
    index = choices.get(slot) ?? standard.index;
  check(Number.isInteger(index) && !!args[4][index]);
  return { normal: standard.index, pick: { ...standard, index } };
}
function detail(a: PlannedAssignment) {
  return {
    unit: a.groupIndex,
    x: a.x,
    z: a.z,
    task: a.task,
    method: a.method,
    partner: a.partner,
    release: a.releaseReserve,
    reason: a.reason,
  };
}
function directive(p: Pick<DirectivePlan, 'id' | 'focus' | 'goal' | 'transfers'>) {
  return {
    id: p.id,
    focus: p.focus,
    goal: p.goal,
    moves: p.transfers.map((t) => ({ unit: t.unit, from: t.from, to: t.to })),
  };
}
function tactic(p: Pick<TacticPlan, 'id' | 'goal' | 'orders'>) {
  return { id: p.id, goal: p.goal, orders: p.orders.map(detail) };
}
type Menu<T> = { normal: number; index: number; options: T[] };
const only = <T>(option: T): Menu<T> => ({ normal: 0, index: 0, options: [option] });
export type Task = ReturnType<typeof detail>;
export type Directive = ReturnType<typeof directive>;

export function draft(
  board: Board,
  prior: CommandState | undefined,
  choices: Picks,
  team: Coach = 'neural-v2',
) {
  let general: Menu<Directive> | undefined;
  const local = new Map<number, Menu<ReturnType<typeof tactic>>>();
  const { chain, plan } = planCommand(board, prior, {
    fingerprint: 'command-desk-v1',
    pick(...args) {
      const [b, slot, , , menu] = args;
      check(b === board);
      const { normal, pick } = recommendation(args, choices, team);
      const index = pick.index;
      if (slot === -1) {
        check(menu.every((p) => 'transfers' in p));
        general = { normal, index, options: (menu as DirectivePlan[]).map(directive) };
      } else {
        check(menu.every((p) => 'orders' in p));
        local.set(slot, { normal, index, options: (menu as TacticPlan[]).map(tactic) });
      }
      return pick;
    },
  });
  check(chain.commanders.length === front.length);
  const army =
    general ??
    only(
      directive({ id: chain.directive, focus: chain.focus, goal: chain.goal, transfers: chain.transfers }),
    );
  const commanders = chain.commanders.map((c) => {
    const fallback = only(
      tactic({
        id: c.tactic,
        goal: c.goal,
        orders: plan.assignments.filter((a) => a.issuer?.slot === c.slot),
      }),
    );
    const m = local.get(c.slot) ?? fallback;
    check(m.options[m.index]?.id === c.tactic && m.options.length === c.choices);
    return { ...m, slot: c.slot, duty: c.duty, members: c.members.slice() };
  });
  for (const [slot, i] of choices) {
    const m = slot === -1 ? army : commanders[slot];
    check(m && m.index === i && m.options.length > 1);
  }
  return { army, commanders, reserves: chain.reserves.slice(), unavailable: chain.unavailable.slice() };
}
export type Draft = ReturnType<typeof draft>;
