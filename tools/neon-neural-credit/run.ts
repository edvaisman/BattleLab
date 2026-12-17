/** One matched District opening. Expand the diagnostic on this development split. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { intervention } from '../neural/match.js';

const modes = ['fair', 'release-only', 'neural-v1'] as const;
function opening(actor: (typeof modes)[number], seat: 0 | 1) {
  const game = loadGame('v3_district')!;
  game.seed = 15000000;
  game.mission!.generals = ['fair', 'fair'];
  if (actor !== 'fair') game.mission!.generals[seat] = 'neural-v1';
  const world = new BattleSimulation(game, false, undefined, intervention(seat, actor, 'fair'));
  while (world.tick < 20) world.step();
  const review = world.mission!.current.generalDecision!.sides[seat];
  assert.equal(review.lastReviewTick, 20);
  assert(!review.neuralFallback);
  return {
    actor,
    seat,
    tick: world.tick,
    plan: review.planId,
    orders: review.recipients.filter((r) => r.accepted).map((r) => [r.groupId, r.task, r.post]),
  };
}
for (const seat of [0, 1] as const)
  for (const actor of modes) console.log(JSON.stringify(opening(actor, seat)));
