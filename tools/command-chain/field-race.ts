/** A full match. The player receives no analysis values, outcome or score
 * from another game. A single intervention uses the released continuation. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import {
  chooser,
  dispatch,
  open,
  reference,
  result,
  setup,
  type Fixture,
  type Player,
} from './field-menu.js';

type Seat = Player | 'once';
type Dispatch = ReturnType<typeof dispatch>;
export function matchField(
  job: Fixture,
  actor: Council,
  player: Seat,
  observeDispatch?: (tick: number, own: Dispatch, rival: Dispatch) => void,
) {
  assert(job.rival !== 'self' && ['released', 'rules', 'learn', 'once'].includes(player));
  const team = chooser(job, actor, player === 'once' ? 'released' : player);
  const side = job.seat;
  let change:
    | { tick: number; slot: number; duty: string; from: string; to: string; input: string; report?: number }
    | undefined;
  const tactics: Record<string, number> = {};
  const policy: Council = {
    fingerprint: team.fingerprint,
    pick(...args) {
      const [b, slot, duty, units, options, old] = args;
      const pick = team.pick(...args);
      if (b.v.side !== side || slot < 0) return pick;
      let index = pick.index;
      if (!change && (player === 'once' || player === 'learn')) {
        const base = player === 'once' ? pick : reference.pick(...args);
        const test = player === 'once' ? actor.pick(...args) : pick;
        assert.deepEqual(base.memory, test.memory);
        if (base.index !== test.index) {
          const obs = observe(b, slot, duty, units, options);
          const news = b.v.dispatches.filter((d) => units.some((u) => u.index === d.source));
          change = {
            tick: b.v.tick,
            slot,
            duty,
            from: options[base.index].id,
            to: options[test.index].id,
            input: digestState([obs, old, base.memory]),
            report: news.at(-1)?.observed,
          };
          index = test.index;
        }
      }
      const name = options[index].id;
      tactics[name] = (tactics[name] ?? 0) + 1;
      return { ...pick, index };
    },
  };
  let accepted = 0,
    transfers = 0,
    first: string | undefined;
  const issued: unknown[] = [];
  const w = new BattleSimulation(setup(job), false, undefined, undefined, policy, () => {
    if (job.id === 'v3_district' && w.tick === 20) return;
    const current = dispatch(w, side);
    observeDispatch?.(w.tick, current, dispatch(w, side === 0 ? 1 : 0));
    const chain = w.mission!.current.generalDecision!.sides[side].chain!;
    if (!first)
      first = digestState([current.plan, current.focus, current.transfers, current.members, chain.memory]);
    transfers += chain.transfers.filter((t) => t.from >= 0).length;
    accepted += current.work.length;
    if (current.work.length) issued.push([w.tick, current.work]);
  });
  const common = open(w, job);
  const limit = w.mission!.spec.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) w.step();
  assert(first);
  return {
    ...job,
    field: w.mission!.spec.commandRules ?? 'original',
    player,
    first,
    common,
    accepted,
    orders: digestState(issued),
    tactics,
    transfers,
    change,
    base: result(w, side),
  };
}
