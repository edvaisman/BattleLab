/** Verify the opening independently of the final outcomes. The two players
 * differ only in the choice supplied to each side of the offline sampler.
 * Compare assignments with ordinary unsampled Neural-vs-Neural play. */
import assert from 'node:assert/strict';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { GENERAL_INITIAL_REVIEW } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { intervention, type PairResult } from './match.js';

export function directOpening(id: string, seed: number) {
  const setup = loadGame(id);
  assert(setup?.mission?.engine === 'command-v1');
  setup.seed = seed;
  setup.mission.generals = ['neural-v1', 'neural-v1'];
  function run(candidate?: ArmyId) {
    const sampler =
      candidate === undefined ? undefined : intervention(candidate, 'neural-v1', 'release-only');
    const world = new BattleSimulation(setup!, false, undefined, sampler);
    const state = world.mission!.current;
    const reserves = world.formations.filter((f) => !state.groups[f.index].released).map((f) => f.id);
    for (let i = 0; i < GENERAL_INITIAL_REVIEW; i++) world.step();
    const { sides } = state.generalDecision!;
    const orders = sides.map((record) => {
      assert(
        !record.neuralFallback && record.planId === 'reinforce',
        'Expected reserve release on both sides',
      );
      assert.equal(record.lastReviewTick, GENERAL_INITIAL_REVIEW);
      assert.equal(record.replanCount, 1);
      return record.recipients.map((r) => {
        const group = state.groups[r.groupIndex];
        assert(r.accepted && reserves.includes(r.groupId) && group.released && !group.lock);
        assert.equal(group.assignedAt, GENERAL_INITIAL_REVIEW);
        return [
          world.tick,
          r.groupId,
          r.task,
          r.post,
          group.goalX,
          group.goalZ,
          world.formations[group.field!.order.partner]?.id ?? '',
        ];
      });
    });
    assert.deepEqual(
      orders
        .flat()
        .map((o) => o[1])
        .sort(),
      reserves.sort(),
    );
    // The simple rule and policy record different scores and memory. Compare
    // all other state and then the learned side's review separately below.
    const snapshot = world.captureSnapshot();
    delete snapshot.mission!.generalDecision;
    const field = digestState({
      scenario: world.scenario,
      snapshot,
      maxHp: world.maxHp,
      formations: world.formations,
    });
    return { orders, field, sides };
  }
  const reference = run();
  for (const side of [0, 1] as const) {
    const candidate = run(side);
    assert.deepEqual(candidate.orders, reference.orders);
    assert.equal(candidate.field, reference.field);
    const { neuralFingerprint, ...observed } = candidate.sides[side];
    const { neuralFingerprint: deployed, ...expected } = reference.sides[side];
    assert.equal(neuralFingerprint, 'offline');
    assert(deployed && deployed !== 'offline');
    assert.deepEqual(observed, expected);
  }
  return reference.orders;
}

/** Check the opening-only player's complete command history against the
 * ordered list at tick 20, including destinations and partners. */
export function checkDirectPair(row: PairResult) {
  const opening = directOpening(row.id, row.seed);
  for (const match of row.games) {
    assert.equal(match.opening, 'reinforce');
    const other = opening[1 - match.side];
    assert.equal(match.opponent.changed, 1);
    assert.equal(match.opponent.accepted, other.length);
    assert.equal(match.opponentOrders, digestState(other), 'The simple rule issued different orders');
    assert(match.candidate.accepted >= opening[match.side].length);
  }
}

/** Verify the stored tick-20 state before switching to Fair against a fresh,
 * ordinary Neural self-game. Keep the hidden states and controller records. */
export function checkContinuationPair(row: PairResult) {
  const game = loadGame(row.id);
  assert(game?.mission?.engine === 'command-v1');
  game.seed = row.seed;
  game.mission.generals = ['neural-v1', 'neural-v1'];
  const world = new BattleSimulation(game, false);
  for (let i = 0; i < GENERAL_INITIAL_REVIEW; i++) world.step();
  const digest = world.getStateDigest();
  for (const match of row.games)
    assert.equal(match.commonOpening, digest, 'Common opening differs from self-play');
}

/** Both players against ordinary Fair. Compare the scripted opening with the
 * deployed one including the entire opposing review. The acting side's
 * recurrent state, scores and alternative can differ even for the same plan. */
export function checkFixedPair(row: PairResult) {
  for (const { side, fixedOpening } of row.games) {
    const setup = loadGame(row.id);
    assert(setup?.mission?.engine === 'command-v1');
    setup.seed = row.seed;
    setup.mission.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
    const live = new BattleSimulation(structuredClone(setup), false);
    const test = new BattleSimulation(
      setup,
      false,
      undefined,
      intervention(side, 'release-then-fair', 'fair'),
    );
    for (let tick = 0; tick < GENERAL_INITIAL_REVIEW; tick++) {
      live.step();
      test.step();
    }
    assert.equal(fixedOpening, test.getStateDigest(), 'Fixed opening does not reproduce');
    const snapshot = test.captureSnapshot();
    const rule = snapshot.mission!.generalDecision!.sides[side];
    const actual = live.mission!.current.generalDecision!.sides[side];
    assert(rule.neuralFingerprint === 'offline' && rule.neuralMemory?.every((x) => x === 0));
    assert(actual.neuralFingerprint && actual.neuralFingerprint !== 'offline' && !actual.neuralFallback);
    assert.equal(actual.planId, 'reinforce');
    assert(actual.recipients.length && actual.recipients.every((r) => r.accepted));
    Object.assign(rule, {
      neuralFingerprint: actual.neuralFingerprint,
      neuralMemory: actual.neuralMemory,
      chosenScore: actual.chosenScore,
      runnerUpScore: actual.runnerUpScore,
      runnerUp: actual.runnerUp,
      reason: actual.reason,
    });
    const field = digestState({
      scenario: test.scenario,
      maxHp: test.maxHp,
      snapshot,
      formations: test.formations,
    });
    assert.equal(
      field,
      live.getStateDigest(),
      'Fixed opening changed a field, dispatch or opposing decision',
    );
  }
}
