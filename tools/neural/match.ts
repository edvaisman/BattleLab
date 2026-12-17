import assert from 'node:assert/strict';
import type { ArmyId, GeneralMode, ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, zoneQuorum } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { digestState } from '../../packages/simulation-core/src/digest.js';
import {
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';
import {
  greedy,
  initialMemory,
  parseModel,
  type Model,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';
import shipped from '../../packages/simulation-core/src/v3/neural/weights.json';

export type Player =
  | 'fair'
  | 'neural-v1'
  | 'full-board'
  | 'release-only'
  | 'zero-memory'
  | 'fair-after-release'
  | 'release-then-fair'
  | Model;
const mode = (p: Player): GeneralMode => (p === 'fair' || p === 'full-board' ? p : 'neural-v1');
const counts = () => ({
  reviews: 0,
  policyChoices: 0,
  changed: 0,
  accepted: 0,
  newOrders: 0,
  arrived: 0,
  scoring: 0,
});

// Select by ID only. This control never computes a network score.
function fixedRelease(tick: number, ids: readonly string[]) {
  const release = tick === GENERAL_INITIAL_REVIEW ? ids.indexOf('reinforce') : -1;
  const index = release < 0 ? ids.indexOf('keep') : release;
  assert(index >= 0);
  return { index, memory: initialMemory(), logits: ids.map((_, j) => Number(j === index)) };
}

// These interventions are exclusive to offline evaluation. Ordinary
// neural-v1 vs Fair uses the exact in-game path, with no sampler.
export function intervention(side: ArmyId, candidate: Player, opponent: Player): Sampler | undefined {
  if (candidate === 'release-then-fair' || opponent === 'release-then-fair') {
    assert(candidate === 'release-then-fair' && opponent === 'fair', 'Use the fixed opening against Fair');
    return (team, tick, _obs, _previous, ids) => {
      assert(team === side && tick === GENERAL_INITIAL_REVIEW, 'Only the first review is scripted');
      return fixedRelease(tick, ids);
    };
  }
  if (candidate === 'fair-after-release' || opponent === 'fair-after-release') {
    assert(
      candidate === 'neural-v1' && opponent === 'fair-after-release',
      'The matched opening requires Neural vs Fair after release',
    );
    return;
  }
  if ([candidate, opponent].every((p) => mode(p) === p)) return;
  const model = parseModel(shipped);
  return (i, tick, obs, previous, ids) => {
    const p = i === side ? candidate : opponent;
    if (p === 'release-only') return fixedRelease(tick, ids);
    assert(mode(p) === 'neural-v1');
    return greedy(typeof p === 'object' ? p : model, obs, p === 'zero-memory' ? initialMemory() : previous);
  };
}

/** Offline only. Preserve common decision history, assignments and field.
 * Either both deployed actors opened, or only the candidate had the fixed rule.
 * These handoffs are never encoded as a portable setup. */
function continueWithFair(w: BattleSimulation, side: ArmyId, reserves: string[], scripted: boolean) {
  assert.equal(w.tick, GENERAL_INITIAL_REVIEW);
  const m = w.mission!,
    state = m.current;
  assert.equal(m.spec.generals![side], 'neural-v1');
  assert.equal(m.spec.generals![1 - side], scripted ? 'fair' : 'neural-v1');
  const sides = state.generalDecision!.sides;
  const released: string[] = [];
  for (const rec of scripted ? [sides[side]] : sides) {
    assert(
      rec.mode === 'neural-v1' &&
        !rec.neuralFallback &&
        rec.neuralMemory &&
        rec.neuralFingerprint &&
        (rec.neuralFingerprint === 'offline') === scripted,
    );
    if (scripted) assert.deepEqual(rec.neuralMemory, initialMemory());
    assert(rec.planId === 'reinforce' && rec.recipients.length > 0, 'Opening must release reserves');
    for (const order of rec.recipients) {
      const g = state.groups[order.groupIndex];
      assert(order.accepted && !g.lock && g.released && g.assignedAt === w.tick);
      released.push(order.groupId);
    }
  }
  assert.deepEqual(released.sort(), reserves.sort());
  const digest = w.getStateDigest();
  const switched = sides[side];
  m.spec.generals![side] = 'fair';
  switched.mode = 'fair';
  delete switched.neuralProposal;
  delete switched.neuralMemory;
  delete switched.neuralFingerprint;
  delete switched.neuralFallback;
  return digest;
}

/** Identical clocks and setups. Swapping players never changes the roster
 * order, starting positions, terrain or world RNG. */
export function playMatch(game: ScenarioV1, side: ArmyId, candidate: Player, opponent: Player) {
  const setup = structuredClone(game);
  assert(setup.mission?.engine === 'command-v1');
  setup.mission.generals = side === 0 ? [mode(candidate), mode(opponent)] : [mode(opponent), mode(candidate)];
  const w = new BattleSimulation(setup, false, undefined, intervention(side, candidate, opponent));
  const state = w.mission!.current,
    score = state.score;
  const matched = opponent === 'fair-after-release';
  const scripted = candidate === 'release-then-fair';
  const reserves =
    matched || scripted
      ? w.formations
          .filter((f) => (!scripted || f.armyId === side) && !state.groups[f.index].released)
          .map((f) => f.id)
      : [];
  let commonOpening: string | undefined, fixedOpening: string | undefined;
  const stats = [counts(), counts()];
  const orders: (string | number)[][][] = [[], []];
  const openings = ['none', 'none'];
  const pending = new Map<
    number,
    {
      tick: number;
      post: number;
      present: number;
      leading: number;
      arrived: boolean;
    }
  >();
  const limit = setup.mission.seconds * 20;
  while (w.winnerArmyId === -1 && w.tick < limit) {
    w.step();
    for (const team of [0, 1] as const) {
      const record = state.generalDecision?.sides[team];
      if (record?.lastReviewTick !== w.tick) continue;
      assert(!record.neuralFallback, 'Cannot benchmark a missing model');
      if (matched || scripted) {
        const fair = scripted
          ? team !== side || w.tick > GENERAL_INITIAL_REVIEW
          : team !== side && w.tick > GENERAL_INITIAL_REVIEW;
        assert.equal(record.mode, fair ? 'fair' : 'neural-v1');
        assert.equal(record.vision, 'fair-reports');
        if (fair) assert(record.neuralMemory === undefined && record.neuralProposal === undefined);
        assert.equal(w.tick, GENERAL_INITIAL_REVIEW + stats[team].reviews * GENERAL_REVIEW_INTERVAL);
      }
      const c = stats[team];
      c.reviews++;
      if (record.neuralProposal) c.policyChoices++;
      if (c.reviews === 1) openings[team] = record.planId;
      c.changed = record.replanCount;
      for (const order of record.recipients) {
        if (!order.accepted) continue;
        c.accepted++;
        const group = state.groups[order.groupIndex];
        orders[team].push([
          w.tick,
          order.groupId,
          order.task,
          order.post,
          group.goalX,
          group.goalZ,
          w.formations[group.field!.order.partner]?.id ?? '',
        ]);
        if (!score.controlTicks || (order.task !== 'secure' && order.task !== 'relieve')) continue;
        const i = order.groupIndex;
        if (state.groups[i].field!.inside) continue;
        c.newOrders++;
        pending.set(i, {
          tick: w.tick,
          post: order.post,
          present: 0,
          leading: 0,
          arrived: false,
        });
      }
    }
    if (w.tick === GENERAL_INITIAL_REVIEW) {
      if (matched) commonOpening = continueWithFair(w, side === 0 ? 1 : 0, reserves, false);
      if (scripted) fixedOpening = continueWithFair(w, side, reserves, true);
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
  if (matched)
    assert(
      commonOpening && stats[1 - side].reviews > 1 && stats[1 - side].policyChoices === 1,
      'Missing switch to Fair',
    );
  if (scripted)
    assert(
      fixedOpening &&
        stats[side].reviews > 1 &&
        stats[side].policyChoices === 1 &&
        stats[1 - side].policyChoices === 0,
      'Missing fixed release or handoff',
    );
  return {
    ...(fixedOpening ? { fixedOpening } : {}),
    ...(commonOpening ? { commonOpening } : {}),
    side,
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: score.reason,
    points: score.controlTicks && controlPoints(score.controlTicks),
    digest: w.getStateDigest(),
    opening: openings[side],
    orders: digestState(orders[side]),
    opponentOrders: digestState(orders[1 - side]),
    candidate: stats[side],
    opponent: stats[1 - side],
  };
}

export function playPair(id: string, seed: number, candidate: Player, opponent: Player) {
  const game = loadGame(id);
  assert(game?.mission, 'Unknown game ' + id);
  game.seed = seed;
  const games = ([0, 1] as const).map((side) => playMatch(game, side, candidate, opponent));
  if (opponent === 'fair-after-release')
    assert.equal(games[0].commonOpening, games[1].commonOpening, 'Opening states differ');
  return {
    id,
    seed,
    people: game.formations.reduce((n, f) => n + f.count, 0),
    games,
  };
}
export type PairResult = ReturnType<typeof playPair>;
