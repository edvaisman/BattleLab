/** Exercise both optional second stops through the player's order validator.
 * No order in the first pause authorizes a second order. */
import assert from 'node:assert/strict';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { fieldScenario, timingGames, type TimingId } from '../../apps/web/src/livemap/fieldGames.js';
import { directResult, directStep, directStop } from '../../apps/web/src/livemap/directStep.js';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';
import hunter from '../../benchmarks/v3/neon/hunt.json';

function run(key: TimingId) {
  const plan = timingGames[key];
  const ref = hunter.devEvaluations.find(
    (r) => r.recipeId === (key === 'reserve' ? 't9-res-delayed-cav-02' : 't9-ret-depot-pull-01'),
  )!;
  const adapter = new MatchContinuityAdapter();
  adapter.setUiState({ controlledSide: 0 });
  const fresh = (prior?: BattleSimulation) => {
    const spec = fieldScenario(key);
    if (prior) spec.mission!.orders = structuredClone(prior.mission!.spec.orders);
    return new BattleSimulation(parseScenarioJson(serializeScenario(spec)).value!, false);
  };
  function until(w: BattleSimulation, tick: number) {
    while (w.tick < tick && w.winnerArmyId < 0) w.step();
  }
  function restore(prior: BattleSimulation) {
    const w = fresh(prior);
    w.resumeMission(structuredClone(prior.captureSnapshot()));
    assert.equal(w.getStateDigest(), prior.getStateDigest());
    return w;
  }
  function issue(w: BattleSimulation, slot: 0 | 1) {
    const choice = directStep(w, key);
    const picked = choice.actions[slot];
    assert(choice.choosing && picked.available);
    const response = adapter.issueOrder(w, picked.group, picked.order);
    assert(response.ok && response.value?.tick === w.tick + 1, response.error);
    assert(directStep(w, key).actions.every((a) => !a.available));
  }
  const start = fresh();
  assert.equal(directStop(start, key), plan.tick);
  until(start, plan.tick);
  assert.equal(start.getStateDigest(), ref.preDecisionDigest);
  for (const arm of ['candidate', 'cheaperExplanation', 'baseline', 'held', 'released'] as const) {
    let w = restore(start);
    if (arm === 'cheaperExplanation') issue(w, 1);
    else if (arm !== 'baseline') {
      issue(w, 0);
      assert.equal(directStop(w, key), plan.next);
      w = restore(w);
      until(w, plan.next);
      assert.equal(w.mission!.spec.orders.length, 1);
      assert.equal(directStop(w, key), undefined);
      assert.equal(directStep(w, key).actions[0].order, plan.direct.order);
      if (arm !== 'held') issue(w, arm === 'candidate' ? 0 : 1);
      w = restore(w);
    }
    assert.equal(directStop(w, key), undefined);
    until(w, 3600);
    assert(w.winnerArmyId >= 0 && w.mission!.current.score.reason);
    const digest = w.getStateDigest();
    if (arm !== 'released' && arm !== 'held') assert.equal(digest, ref[arm].terminal.digest);
    if (arm === 'candidate') {
      const replay = fresh(w);
      until(replay, 3600);
      assert.equal(replay.getStateDigest(), digest);
    }
    console.log(
      JSON.stringify({
        key,
        arm,
        seed: plan.seed,
        orders: w.mission!.spec.orders,
        ...directResult(w, key),
        winner: w.winnerArmyId,
        tick: w.tick,
        points: controlPoints(w.mission!.current.score.controlTicks!),
        reason: w.mission!.current.score.reason,
        digest,
      }),
    );
  }
}
run('reserve');
run('depot');
