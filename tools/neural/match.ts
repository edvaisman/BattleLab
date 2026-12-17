import assert from 'node:assert/strict';
import type { ArmyId, GeneralMode, ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, zoneQuorum } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { greedy, type Model, type Sampler } from '../../packages/simulation-core/src/v3/neural/network.js';

export type Player = 'fair' | 'neural-v1' | 'full-board' | Model;
const mode = (p: Player): GeneralMode => (typeof p === 'string' ? p : 'neural-v1');
const counts = () => ({ reviews: 0, changed: 0, accepted: 0, newOrders: 0, arrived: 0, scoring: 0 });

/** Identical clocks and setups. Swapping players never changes the roster
 * order, starting positions, terrain or world RNG. */
export function playMatch(game: ScenarioV1, side: ArmyId, candidate: Player, opponent: Player) {
  const setup = structuredClone(game);
  assert(setup.mission?.engine === 'command-v1');
  setup.mission.generals = side === 0 ? [mode(candidate), mode(opponent)] : [mode(opponent), mode(candidate)];
  const sample: Sampler | undefined =
    typeof candidate === 'object' || typeof opponent === 'object'
      ? (i, _t, obs, previous) => {
          const controller = i === side ? candidate : opponent;
          assert(
            typeof controller === 'object',
            'Use explicit weights for both neural players in a custom match',
          );
          return greedy(controller, obs, previous);
        }
      : undefined;
  const w = new BattleSimulation(setup, false, undefined, sample);
  const state = w.mission!.current,
    score = state.score;
  const stats = [counts(), counts()];
  const pending = new Map<
    number,
    { tick: number; post: number; present: number; leading: number; arrived: boolean }
  >();
  const limit = setup.mission.seconds * 20;
  while (w.winnerArmyId === -1 && w.tick < limit) {
    w.step();
    for (const team of [0, 1] as const) {
      const record = state.generalDecision?.sides[team];
      if (record?.lastReviewTick !== w.tick) continue;
      assert(!record.neuralFallback, 'Cannot benchmark a missing model');
      const c = stats[team];
      c.reviews++;
      c.changed = record.replanCount;
      for (const order of record.recipients) {
        if (!order.accepted) continue;
        c.accepted++;
        if (!score.controlTicks || (order.task !== 'secure' && order.task !== 'relieve')) continue;
        const i = order.groupIndex;
        if (state.groups[i].field!.inside) continue;
        c.newOrders++;
        pending.set(i, { tick: w.tick, post: order.post, present: 0, leading: 0, arrived: false });
      }
    }
    // Same one-second uninterrupted presence criterion as v3:contest:check.
    for (const [i, job] of pending) {
      const f = w.formations[i],
        g = state.groups[i];
      if (
        f.isRouting ||
        !f.aliveCount ||
        g.post !== job.post ||
        g.assignedAt !== job.tick ||
        g.lock ||
        (g.rally && g.rally.phase !== 'none')
      ) {
        pending.delete(i);
        continue;
      }
      if (job.tick === w.tick) continue;
      const here = g.field!.inside >= Math.min(zoneQuorum(score), Math.ceil(f.initialCount / 5));
      job.present = here ? job.present + 1 : 0;
      job.leading = here && score.zones[job.post].leader === f.armyId ? job.leading + 1 : 0;
      if (!job.arrived && job.present >= 20) {
        stats[f.armyId].arrived++;
        job.arrived = true;
      }
      if (job.leading >= 20) {
        stats[f.armyId].scoring++;
        pending.delete(i);
      }
    }
  }
  assert(w.winnerArmyId >= 0 && score.reason, 'No official result by the deadline');
  return {
    side,
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: score.reason,
    points: score.controlTicks && controlPoints(score.controlTicks),
    digest: w.getStateDigest(),
    candidate: stats[side],
    opponent: stats[1 - side],
  };
}

export function playPair(id: string, seed: number, candidate: Player, opponent: Player) {
  const game = loadGame(id);
  assert(game?.mission, 'Unknown game ' + id);
  game.seed = seed;
  return {
    id,
    seed,
    people: game.formations.reduce((n, f) => n + f.count, 0),
    games: ([0, 1] as const).map((side) => playMatch(game, side, candidate, opponent)),
  };
}
export type PairResult = ReturnType<typeof playPair>;
