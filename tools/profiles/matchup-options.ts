/** Inspect the frozen block at the instant each team was allowed to choose.
 * Keep the original sampler names so every run must reproduce its exact digest. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { isProfile } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import frozen from '../../benchmarks/v3/profiles/v4/frozen.json';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { DirectivePlan } from '../../packages/simulation-core/src/v3/chain/types.js';

function inspect(record: (typeof frozen.games)[number]) {
  const game = loadGame(record.id)!;
  const side = record.learner.seat;
  assert(side === 0 || side === 1);
  assert(isProfile(record.rival));
  game.seed = record.seed;
  game.mission!.generals = side === 0 ? ['balanced-v1', record.rival] : [record.rival, 'balanced-v1'];
  const trained = policyFor('neural-v2');
  assert.notEqual(trained, scripted);
  const seen = [0, 0],
    reviews: unknown[] = [];
  const observer: Council = {
    fingerprint: 'offline-training',
    pick(b, slot, duty, units, options, memory) {
      const seat = b.v.side;
      const active = seat === side ? trained : scripted;
      const result = active.pick(b, slot, duty, units, options, memory);
      if (slot >= 0) return result;
      seen[seat]++;
      assert(b.v.vision === 'fair-reports' && b.fieldRevision === record.field);
      assert(options.every((o) => 'transfers' in o));
      const plans = options as DirectivePlan[];
      const moved = plans.flatMap((p, i) => (p.transfers.length ? [{ i, p }] : []));
      if (moved.length) {
        const describe = (p: DirectivePlan, i: number) => ({
          id: p.id,
          focus: p.focus,
          goal: p.goal,
          selected: i === result.index,
          gap: result.logits[result.index] - result.logits[i],
          moves: p.transfers.map(({ unit, from, to }) => ({
            id: units.find((u) => u.index === unit)!.id,
            from,
            to,
          })),
        });
        reviews.push({
          tick: b.v.tick,
          side: seat,
          choices: plans.length,
          pick: describe(plans[result.index], result.index),
          alternatives: moved
            .filter((a) => a.i !== result.index)
            .map(({ i, p }) => describe(p, i))
            .sort((a, b) => a.gap - b.gap),
        });
      }
      return result;
    },
  };
  const w = new BattleSimulation(game, false, undefined, undefined, observer);
  while (w.winnerArmyId < 0 && w.tick < record.ticks) w.step();
  assert.equal(w.getStateDigest(), record.digest);
  assert.equal(seen[side], record.learner.general);
  return { rival: record.rival, side, seen, digest: record.digest, reviews };
}
for (const game of frozen.games) console.log(JSON.stringify(inspect(game)));
