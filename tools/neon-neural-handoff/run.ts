/** Offline matched opening. Continue from the same field with Fair on one side. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';
const game = loadGame('v3_district')!;
game.seed = 15_750_000;
game.mission!.generals = ['neural-v1', 'neural-v1'];
const openings = new Set<string>();
for (const fairSide of [0, 1] as const) {
  const w = new BattleSimulation(structuredClone(game), false);
  while (w.tick < GENERAL_INITIAL_REVIEW) w.step();
  const state = w.mission!.current;
  const reviews = state.generalDecision!.sides;
  openings.add(digestState(w.captureSnapshot()));
  for (const rec of reviews) {
    assert.equal(rec.planId, 'reinforce');
    assert.equal(rec.recipients.filter((r) => r.accepted).length, 4);
    assert(!rec.neuralFallback);
  }
  // One switch at the end of tick 20, in this disposable world only.
  // Neither portable setup nor checkpoint export is appropriate for a switched controller.
  w.mission!.spec.generals![fairSide] = 'fair';
  while (w.tick < GENERAL_INITIAL_REVIEW + GENERAL_REVIEW_INTERVAL) w.step();
  for (const side of [0, 1] as const) {
    assert.equal(reviews[side].mode, side === fairSide ? 'fair' : 'neural-v1');
    assert.equal(reviews[side].vision, 'fair-reports');
    assert.equal(reviews[side].lastReviewTick, w.tick);
  }
  console.log({ fairSide, opening: [...openings][0], tick: w.tick, nextPlans: reviews.map((r) => r.planId) });
}
assert.equal(openings.size, 1);
assert.deepEqual(game.mission!.generals, ['neural-v1', 'neural-v1']);
