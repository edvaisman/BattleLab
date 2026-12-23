import assert from 'node:assert/strict';
import { type ArmyId, FIELD_RULES, profileGame, isProfile } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { live, type Size } from './pair.js';

export type Match = {
  id: string;
  seed: number;
  seat: ArmyId;
  model: Size | 'released';
  reset: boolean;
  rival: 'balanced-v1' | 'command-rules' | 'neural-v2' | 'daring-v1' | 'disciplined-v1';
  cap: number;
};
export function run(job: Match, policy: Council, audit?: (w: BattleSimulation) => void) {
  const { id, seed, seat, rival } = job;
  const mixed = isProfile(rival);
  const game = mixed ? profileGame(id, seed) : loadGame(id);
  assert(game?.mission?.engine === 'command-v1' && Number.isSafeInteger(seed));
  assert(seat === 0 || seat === 1);
  game.seed = seed;
  if (mixed) {
    assert.equal(FIELD_RULES, 'profiles-v8');
    assert.equal(
      game.formations.reduce((n, f) => n + f.count, 0),
      3000,
    );
    game.mission.commandRules = FIELD_RULES;
  } else assert(!game.mission.commandRules);
  game.mission.generals = seat ? [rival, 'neural-v2'] : ['neural-v2', rival];
  const counts = { general: 0, commander: 0, accepted: 0, returning: 0, active: 0, reserves: 0 };
  const issued: unknown[] = [],
    votes: unknown[] = [];
  let opening = '';
  const council: Council = {
    fingerprint: policy.fingerprint,
    pick(...args) {
      const [b, slot, , , options] = args;
      assert.equal(b.v.vision, 'fair-reports');
      if (mixed) assert.equal(b.fieldRevision, FIELD_RULES);
      if (b.v.side !== seat) return (rival === 'neural-v2' ? live : scripted).pick(...args);
      const pick = policy.pick(...args);
      counts[slot < 0 ? 'general' : 'commander']++;
      const choice = options[pick.index];
      assert(choice);
      votes.push([b.v.tick, slot, pick.index, choice.id]);
      return pick;
    },
  };
  const w = new BattleSimulation(game, false, undefined, undefined, council, () => {
    const m = w.mission!.current,
      a = m.generalDecision!.sides[seat],
      c = a.chain;
    assert(c && !a.neuralFallback && a.lastReviewTick === w.tick);
    for (const x of c.transfers) {
      if (x.from === -1) counts.reserves++;
      else if (x.from === -2) counts.returning++;
      else if (x.from !== x.to) counts.active++;
    }
    const orders = a.recipients
      .filter((x) => x.accepted)
      .map((x) => {
        const j = x.groupIndex,
          g = m.groups[j],
          o = g.field!.order;
        assert(
          !g.lock && g.assignedAt === w.tick && o.issuer && c.commanders[o.issuer.slot].members.includes(j),
        );
        return [j, g.goalX, g.goalZ, o.task, o.method, o.partner];
      });
    if (!opening) opening = digestState([votes, orders, c.memory]);
    if (orders.length) issued.push([w.tick, orders]);
    counts.accepted += orders.length;
    audit?.(w);
  });
  function snapshot() {
    const t = w.mission!.current.score.controlTicks;
    const losses = w.getArmySummaries().map((r) => r.casualties);
    return {
      ticks: w.tick,
      winner: w.winnerArmyId,
      points: t?.slice() ?? null,
      ctrlMargin: t ? Number(((t[seat] - t[1 - seat]) / (20 * w.mission!.spec.sustain)).toFixed(4)) : 0,
      candCasualties: losses[seat],
      oppCasualties: losses[1 - seat],
    };
  }
  const limit = game.mission.seconds * 20;
  assert(Number.isInteger(job.cap) && job.cap > 0);
  while (w.winnerArmyId < 0 && w.tick < Math.min(limit, job.cap)) w.step();
  const prefix = snapshot();
  while (w.winnerArmyId < 0 && w.tick < limit) w.step();
  const reason = w.mission!.current.score.reason;
  assert(w.winnerArmyId >= 0 && reason && opening);
  return {
    ...job,
    pin: policy.fingerprint,
    rules: game.mission.commandRules ?? 'none',
    prefix,
    ...snapshot(),
    reason,
    counts,
    opening,
    choices: digestState(votes),
    work: digestState(issued),
    digest: w.getStateDigest(),
  };
}
