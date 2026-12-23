/** A complete matched game. Diagnostic totals never enter the observation. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { isProfile } from '@battlelab/scenario-schema';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { dispatch, open, reference, result, setup, type Fixture } from './field-menu.js';

export function teamFor(job: Fixture, general: Council, commander: Council): Council {
  assert(job.rival !== 'self');
  return {
    fingerprint:
      general.fingerprint === commander.fingerprint
        ? general.fingerprint
        : digestState([general.fingerprint, commander.fingerprint]),
    pick(...args) {
      const [b, slot] = args;
      assert.equal(b.v.vision, 'fair-reports');
      const us = b.v.side === job.seat;
      if (isProfile(job.rival)) {
        assert.equal(b.fieldRevision, 'profiles-v8');
        assert.equal(b.profile, us ? 'balanced-v1' : job.rival);
      }
      if (!us) {
        assert(job.rival !== 'fair');
        return (job.rival === 'neural-v2' ? reference : scripted).pick(...args);
      }
      return (slot < 0 ? general : commander).pick(...args);
    },
  };
}
interface Observer {
  issued(w: BattleSimulation, work: ReturnType<typeof dispatch>['work']): void;
  moved(w: BattleSimulation): void;
}
export function timingMatch(job: Fixture, policy?: Council, observe?: Observer) {
  const side = job.seat,
    opponent = 1 - side;
  const counts = () => ({
    plans: {} as Record<string, number>,
    tactics: {} as Record<string, number>,
    byDuty: {} as Record<string, number>,
    accepted: 0,
    reserve: 0,
    transfers: 0,
    reviews: 0,
  });
  const teams = [counts(), counts()],
    logs: unknown[][] = [[], []];
  const inc = (table: Record<string, number>, key: string) => (table[key] = (table[key] ?? 0) + 1);
  let first: string | undefined;
  const w = new BattleSimulation(setup(job), false, undefined, undefined, policy, () => {
    if (job.id === 'v3_district' && w.tick === 20) return;
    for (const i of [0, 1] as const) {
      const current = dispatch(w, i),
        stats = teams[i];
      if (i === side && !first)
        first = digestState([current.plan, current.focus, current.transfers, current.members]);
      stats.reviews++;
      const chain = w.mission!.current.generalDecision!.sides[i].chain;
      if (chain) {
        if (chain.choices > 1) inc(stats.plans, chain.directive);
        stats.transfers += chain.transfers.filter((t) => t.from >= 0).length;
        stats.reserve += chain.transfers.filter((t) => t.from === -1).length;
        for (const c of chain.commanders) {
          if (c.choices > 1) {
            inc(stats.tactics, c.tactic);
            inc(stats.byDuty, c.duty + '/' + c.tactic);
          }
        }
      } else assert(i === opponent && job.rival === 'fair');
      if (i === side) observe?.issued(w, current.work);
      stats.accepted += current.work.length;
      if (current.work.length) logs[i].push([w.tick, current.work]);
    }
  });
  const common = open(w, job);
  while (w.winnerArmyId < 0 && w.tick < w.mission!.spec.seconds * 20) {
    w.step();
    observe?.moved(w);
  }
  const actor = teams[side],
    rival = teams[opponent];
  assert(first && actor.reviews > 0 && rival.reviews === actor.reviews);
  assert(Object.keys(actor.plans).length > 0 || Object.keys(actor.tactics).length > 0);
  return {
    ...job,
    field: w.mission!.spec.commandRules ?? 'original',
    first,
    common,
    ...actor,
    orders: digestState(logs[side]),
    reply: digestState(logs[opponent]),
    opponentOrders: rival.accepted,
    base: result(w, side),
  };
}
