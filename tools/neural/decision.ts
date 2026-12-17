/** Inspect one review of the deployed controller. All alternative assignments
 * start at the same pre-review snapshot, advance one tick and are discarded. */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';
import {
  greedy,
  initialMemory,
  parseModel,
  type Observation,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';
import shipped from '../../packages/simulation-core/src/v3/neural/weights.json';
import beforeTraining from '../../benchmarks/v3/neural/initial.json';

const trained = parseModel(shipped);
const initial = parseModel(beforeTraining);

export function inspectReview(id: string, seed: number, side: ArmyId, tick: number) {
  assert(side === 0 || side === 1, 'Expected seat 0 or 1');
  assert(Number.isSafeInteger(seed) && seed > 0 && seed < 2 ** 32, 'Expected a positive 32-bit seed');
  assert(
    Number.isSafeInteger(tick) &&
      tick >= GENERAL_INITIAL_REVIEW &&
      (tick - GENERAL_INITIAL_REVIEW) % GENERAL_REVIEW_INTERVAL === 0,
    'Expected a scheduled General review',
  );
  const game = loadGame(id);
  assert(game?.mission?.engine === 'command-v1', 'Expected a V3 command game');
  game.seed = seed;
  game.mission.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
  const live = new BattleSimulation(game, false);
  while (live.tick < tick - 1 && live.winnerArmyId === -1) live.step();
  assert(live.winnerArmyId === -1, 'Game ended before this decision');
  const before = live.captureSnapshot();
  live.step();
  const actual = live.mission!.current.generalDecision!.sides[side];
  assert.equal(actual.lastReviewTick, tick);
  assert.equal(actual.neuralFallback, false);
  const shared = { id, seed, side, tick, digest: live.getStateDigest(), applied: actual.planId };
  if (!actual.neuralProposal) {
    assert.equal(actual.planId, 'keep');
    assert.deepEqual(actual.neuralMemory, before.mission?.generalDecision?.sides[side].neuralMemory);
    return { ...shared, kind: 'keep-only' as const };
  }

  const captures: { obs: Observation; previous: number[]; plans: readonly string[] }[] = [];
  function replay(force?: number) {
    let sampled = false;
    const select: Sampler = (team, t, input, old, ids) => {
      assert.equal(team, side);
      assert.equal(t, tick);
      assert(!sampled);
      sampled = true;
      const record = { obs: input, previous: old, plans: ids };
      if (force === undefined) captures.push(structuredClone(record));
      else assert.deepEqual(record, captures[0]);
      const prediction = greedy(trained, input, old);
      return force === undefined ? prediction : { ...prediction, index: force };
    };
    const w = new BattleSimulation(game!, false, undefined, select);
    w.restoreSnapshot(before);
    w.step();
    const d = w.mission!.current.generalDecision!.sides[side];
    assert(sampled && !d.neuralFallback && d.neuralProposal);
    if (force === undefined) {
      // The player and offline snapshots intentionally identify different
      // modes. Require each marker, then compare everything else.
      const copy = w.captureSnapshot();
      const record = copy.mission!.generalDecision!.sides[side];
      assert.equal(record.neuralFingerprint, 'offline');
      assert(actual.neuralFingerprint && actual.neuralFingerprint !== 'offline');
      record.neuralFingerprint = actual.neuralFingerprint;
      assert.equal(digestState(copy), digestState(live.captureSnapshot()));
    }
    return {
      goal: d.neuralProposal.goal,
      applied: d.planId,
      recipients: d.recipients.map((r) => ({
        group: r.groupId,
        task: r.task,
        post: r.post,
        accepted: r.accepted,
        reason: r.reason,
      })),
    };
  }
  const observed = replay();
  const { obs, previous, plans } = captures[0];
  const policy = greedy(trained, obs, previous);
  assert.deepEqual(policy.memory, actual.neuralMemory);
  const reset = greedy(trained, obs, initialMemory());
  const untrained = greedy(initial, obs, initialMemory());
  const options = plans.map((plan, index) => ({
    index,
    plan,
    score: policy.logits[index],
    resetScore: reset.logits[index],
    initialScore: untrained.logits[index],
    ...(index === policy.index ? observed : replay(index)),
  }));
  return {
    ...shared,
    kind: 'choice' as const,
    preferred: policy.index,
    withZeroMemory: reset.index,
    untrainedFromZero: untrained.index,
    previous,
    memory: policy.memory,
    options,
    obs,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      game: { type: 'string', default: 'neon_salt_plain_standard' },
      seed: { type: 'string', default: '15200030' },
      side: { type: 'string', default: '0' },
      tick: { type: 'string', default: '1220' },
      features: { type: 'boolean', default: false },
    },
  });
  const r = inspectReview(
    values.game,
    Number(values.seed),
    Number(values.side) as ArmyId,
    Number(values.tick),
  );
  console.log(
    JSON.stringify(r.kind === 'choice' && !values.features ? { ...r, obs: undefined } : r, null, 2),
  );
}
