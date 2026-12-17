/** Reconstruct the first sweep for each controller on each map. These four
 * outcome-selected pairs illustrate possible mechanisms, not their frequency.
 * Run from the root with Node 24 and --import tsx. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import {
  BattleSimulation,
  controlPoints,
  digestState,
} from '../../../../packages/simulation-core/src/index.ts';
import { loadGame } from '../../../../apps/web/src/battleSetup.ts';

const pairs = readFileSync(new URL('./pairs.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));

function replay(pair, game) {
  const setup = loadGame(pair.id);
  setup.seed = pair.seed;
  setup.mission.generals = ['neural-v1', 'neural-v1'];
  const world = new BattleSimulation(setup, false);
  const mission = world.mission,
    state = mission.current;
  const orders = [[], []];
  const events = [];
  const holds = [];
  const score = () => controlPoints(state.score.controlTicks);
  const check = () => {
    assert.equal(world.winnerArmyId, game.winner);
    assert.equal(world.tick, game.tick);
    assert.equal(state.score.reason, game.reason);
    assert.deepEqual(score(), game.points);
    assert.equal(world.getStateDigest(), game.digest);
    assert.equal(digestState(orders[game.side]), game.orders);
    assert.equal(digestState(orders[1 - game.side]), game.opponentOrders);
    return {
      side: game.side,
      events,
      digest: game.digest,
      points: score(),
      tick: world.tick,
      winner: world.winnerArmyId,
    };
  };
  const step = () => {
    assert(world.tick < game.tick);
    world.step();
    const tick = world.tick;
    if (tick < 20 || (tick - 20) % 100 !== 0) return;
    const reviews = state.generalDecision.sides;
    for (const [side, review] of reviews.entries()) {
      assert.equal(review.lastReviewTick, tick);
      assert.equal(review.vision, 'fair-reports');
      assert.equal(review.mode, tick === 20 || side === game.side ? 'neural-v1' : 'fair');
      assert(!review.neuralFallback);
      const accepted = [];
      for (const job of review.recipients.filter((r) => r.accepted)) {
        const group = state.groups[job.groupIndex];
        const order = [
          tick,
          job.groupId,
          job.task,
          job.post,
          group.goalX,
          group.goalZ,
          world.formations[group.field.order.partner]?.id ?? '',
        ];
        orders[side].push(order);
        accepted.push(order.slice(1));
      }
      const entry = {
        tick,
        side,
        controller: review.mode,
        points: score(),
        choice: review.neuralProposal?.goal ?? review.goal,
        plan: review.planId,
        accepted,
      };
      if (accepted.length) events.push(entry);
      holds[side] = entry;
    }
    if (tick === 20) {
      assert.equal(world.getStateDigest(), game.commonOpening);
      const seat = 1 - game.side;
      mission.spec.generals[seat] = 'fair';
      const fair = reviews[seat];
      fair.mode = 'fair';
      for (const key of ['neuralMemory', 'neuralProposal', 'neuralFallback', 'neuralFingerprint'])
        delete fair[key];
    }
  };
  return { world, orders, holds, check, step, ongoing: () => world.winnerArmyId < 0 };
}
function trace(pair) {
  const games = pair.games.map((g) => replay(pair, g));
  const [a, b] = games;
  let firstDispatch = null,
    firstMovement = null,
    firstScore = null;
  while (a.ongoing() || b.ongoing()) {
    const together = a.ongoing() && b.ongoing();
    for (const run of games) if (run.ongoing()) run.step();
    if (!together) continue;
    const tick = a.world.tick;
    assert.equal(tick, b.world.tick);
    if (!firstDispatch && tick >= 20 && (tick - 20) % 100 === 0 && !isDeepStrictEqual(a.orders, b.orders)) {
      firstDispatch = { tick, records: games.map((g) => structuredClone(g.holds)) };
    }
    if (!firstMovement) {
      const x = a.world.kinematicsA,
        y = b.world.kinematicsA;
      if (
        !Buffer.from(x.buffer, x.byteOffset, x.byteLength).equals(
          Buffer.from(y.buffer, y.byteOffset, y.byteLength),
        )
      ) {
        const j = x.findIndex((value, i) => !Object.is(value, y[i]));
        assert(j >= 0);
        const person = Math.floor(j / 4);
        const f = a.world.formations.find(
          (f) => f.startAgentIdx <= person && person < f.startAgentIdx + f.initialCount,
        );
        firstMovement = { tick, group: f.id, member: person - f.startAgentIdx };
      }
    }
    if (!firstScore) {
      const [left, right] = games.map((g) => controlPoints(g.world.mission.current.score.controlTicks));
      if (!isDeepStrictEqual(left, right)) firstScore = { tick, left, right };
    }
  }
  assert(firstDispatch && firstMovement && firstMovement.tick >= firstDispatch.tick);
  if (firstScore) assert(firstScore.tick >= firstDispatch.tick);
  return {
    id: pair.id,
    seed: pair.seed,
    commonOpening: pair.games[0].commonOpening,
    firstDispatch,
    firstMovement,
    firstScore,
    games: games.map((run) => run.check()),
  };
}
const output = [];
for (const map of new Set(pairs.map((p) => p.id))) {
  for (const controller of ['fair', 'neural-v1']) {
    const selected = pairs.find(
      (p) => p.id === map && p.games.every((g) => g.winner === (controller === 'fair' ? 1 - g.side : g.side)),
    );
    assert(selected);
    output.push({ sweep: controller, ...trace(selected) });
  }
}
console.log(JSON.stringify(output, null, 2));
