/**
 * PR #111 — Head-to-Head Duel: Frozen Neural General vs Reserve-Opening Rule (`release-only`).
 *
 * Compares frozen update-40 `neural-v1` directly against `release-only` through
 * `playPair` on 12 fresh development seeds (15600000..15600011) on both Market
 * District (`v3_district`) and wooded Long Orchard (`neon_long_orchard_wooded`),
 * plus independent opening/recipient tracing, `playMatch` digest parity,
 * `release-only` self-play opening-match controls, and a zero-reserve negative control.
 *
 * Diagnostic-only: never modifies production simulation files or frozen weights.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { GENERAL_INITIAL_REVIEW } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { intervention, playMatch, playPair, type PairResult, type Player } from '../neural/match.js';

const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export const DUEL_LAYOUTS = ['v3_district', 'neon_long_orchard_wooded'] as const;
export type DuelLayout = (typeof DUEL_LAYOUTS)[number];

export interface AcceptedOrderEvent {
  tick: number;
  planId: string;
  groupId: string;
  task: string;
  post: number;
  x: number;
  z: number;
  accepted: boolean;
}

export interface SideOpeningTrace {
  side: ArmyId;
  initialHeldBackReserves: string[];
  tick20Plan: string;
  tick20Recipients: Array<{
    groupId: string;
    task: string;
    post: number;
    x: number;
    z: number;
    accepted: boolean;
  }>;
  subsequentAcceptedCount: number;
  subsequentOrders: AcceptedOrderEvent[];
}

export interface DuelTraceResult {
  boardId: string;
  seed: number;
  neuralSeat: ArmyId;
  candidate: Player;
  opponent: Player;
  winner: number;
  reason: string;
  endTick: number;
  digest: string;
  matchesPlayMatchDigest: boolean;
  sides: [SideOpeningTrace, SideOpeningTrace];
}

export function getDuelWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

/** Independently trace tick-20 plans, recipients, eligibility, targets, and subsequent
 *  orders for both sides using the existing offline `intervention` sampler, and check
 *  exact state digest parity with `playMatch`. */
export function traceDuelMatch(
  boardId: string,
  seed: number,
  neuralSeat: ArmyId,
  candidate: Player = 'neural-v1',
  opponent: Player = 'release-only',
  recorded?: PairResult['games'][number],
): DuelTraceResult {
  assert(neuralSeat === 0 || neuralSeat === 1);
  assert(
    Number.isSafeInteger(seed) && seed >= 15_600_000 && seed <= 15_600_011,
    'Expected a #111 development seed',
  );
  assert([...DUEL_LAYOUTS, 'neon_salt_plain_standard'].includes(boardId));
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Unknown board: ${boardId}`);
  game.seed = seed;

  const pm = recorded ?? playMatch(game, neuralSeat, candidate, opponent);

  const setup = structuredClone(game);
  setup.mission!.generals = ['neural-v1', 'neural-v1'];
  const w = new BattleSimulation(setup, false, undefined, intervention(neuralSeat, candidate, opponent));
  const state = w.mission!.current;

  const heldBack: [string[], string[]] = [[], []];
  for (const f of w.formations) {
    if (!state.groups[f.index].released) heldBack[f.armyId].push(f.id);
  }

  const tick20Plan: [string, string] = ['none', 'none'];
  const tick20Recipients: [SideOpeningTrace['tick20Recipients'], SideOpeningTrace['tick20Recipients']] = [
    [],
    [],
  ];
  const subsequentOrders: [AcceptedOrderEvent[], AcceptedOrderEvent[]] = [[], []];

  const limit = setup.mission!.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    for (const side of [0, 1] as const) {
      const rec = state.generalDecision?.sides[side];
      if (rec?.lastReviewTick !== w.tick) continue;
      if (w.tick === GENERAL_INITIAL_REVIEW) {
        tick20Plan[side] = rec.planId;
        for (const r of rec.recipients) {
          const g = state.groups[r.groupIndex];
          tick20Recipients[side].push({
            groupId: r.groupId,
            task: r.task,
            post: r.post,
            x: g.goalX,
            z: g.goalZ,
            accepted: r.accepted,
          });
        }
      } else {
        for (const r of rec.recipients) {
          if (!r.accepted) continue;
          const g = state.groups[r.groupIndex];
          subsequentOrders[side].push({
            tick: w.tick,
            planId: rec.planId,
            groupId: r.groupId,
            task: r.task,
            post: r.post,
            x: g.goalX,
            z: g.goalZ,
            accepted: r.accepted,
          });
        }
      }
    }
  }

  const digest = w.getStateDigest();
  assert.equal(pm.side, neuralSeat);
  assert.equal(w.tick, pm.tick);
  assert.equal(state.score.reason, pm.reason);
  assert.equal(w.winnerArmyId, pm.winner);
  assert.equal(digest, pm.digest);
  for (const side of [0, 1] as const) {
    const first = tick20Recipients[side].filter((o) => o.accepted);
    const player = side === neuralSeat ? candidate : opponent;
    if (boardId !== 'neon_salt_plain_standard') {
      assert.equal(tick20Plan[side], 'reinforce');
      assert(heldBack[side].length > 0);
      assert.deepEqual(first.map((o) => o.groupId).sort(), [...heldBack[side]].sort());
    }
    if (player === 'release-only') assert.equal(subsequentOrders[side].length, 0);
    const stats = side === neuralSeat ? pm.candidate : pm.opponent;
    assert.equal(first.length + subsequentOrders[side].length, stats.accepted);
  }
  return {
    boardId,
    seed,
    neuralSeat,
    candidate,
    opponent,
    winner: w.winnerArmyId,
    reason: state.score.reason ?? 'unknown',
    endTick: w.tick,
    digest,
    matchesPlayMatchDigest: digest === pm.digest,
    sides: [
      {
        side: 0,
        initialHeldBackReserves: heldBack[0],
        tick20Plan: tick20Plan[0],
        tick20Recipients: tick20Recipients[0],
        subsequentAcceptedCount: subsequentOrders[0].length,
        subsequentOrders: subsequentOrders[0],
      },
      {
        side: 1,
        initialHeldBackReserves: heldBack[1],
        tick20Plan: tick20Plan[1],
        tick20Recipients: tick20Recipients[1],
        subsequentAcceptedCount: subsequentOrders[1].length,
        subsequentOrders: subsequentOrders[1],
      },
    ],
  };
}

/** Verify that release-only self-play and neural-v1 vs release-only produce the exact
 *  same tick-20 opening plan and recipients on both seats. */
export function verifyOpeningMatchAgainstSelfPlay(boardId: DuelLayout, seed: number) {
  const selfPlay = traceDuelMatch(boardId, seed, 0, 'release-only', 'release-only');
  const duelA = traceDuelMatch(boardId, seed, 0, 'neural-v1', 'release-only');
  const duelB = traceDuelMatch(boardId, seed, 1, 'neural-v1', 'release-only');

  const sig = (t: SideOpeningTrace) => digestState([t.tick20Plan, t.tick20Recipients]);
  const selfSig0 = sig(selfPlay.sides[0]);
  const selfSig1 = sig(selfPlay.sides[1]);

  return {
    boardId,
    seed,
    allMatchPlayMatchDigest:
      selfPlay.matchesPlayMatchDigest && duelA.matchesPlayMatchDigest && duelB.matchesPlayMatchDigest,
    seat0OpeningMatched: sig(duelA.sides[0]) === selfSig0 && sig(duelB.sides[0]) === selfSig0,
    seat1OpeningMatched: sig(duelA.sides[1]) === selfSig1 && sig(duelB.sides[1]) === selfSig1,
    selfPlayWinner: selfPlay.winner,
    selfPlayReason: selfPlay.reason,
    duelAWinner: duelA.winner,
    duelBWinner: duelB.winner,
    seat0Tick20Plan: selfPlay.sides[0].tick20Plan,
    seat1Tick20Plan: selfPlay.sides[1].tick20Plan,
    seat0Tick20Accepted: selfPlay.sides[0].tick20Recipients.filter((r) => r.accepted).length,
    seat1Tick20Accepted: selfPlay.sides[1].tick20Recipients.filter((r) => r.accepted).length,
  };
}

/** Negative control on Salt Plain (no held-back reserves): release-only falls back to keep. */
export function runNoReserveNegativeControl(seed = 15_600_000) {
  const tr = traceDuelMatch('neon_salt_plain_standard', seed, 0, 'neural-v1', 'release-only');
  return {
    boardId: 'neon_salt_plain_standard',
    seed,
    matchesPlayMatchDigest: tr.matchesPlayMatchDigest,
    seat0Reserves: tr.sides[0].initialHeldBackReserves.length,
    seat1Reserves: tr.sides[1].initialHeldBackReserves.length,
    seat1ReleaseOnlyTick20Plan: tr.sides[1].tick20Plan,
    seat1ReleaseOnlyAcceptedTotal:
      tr.sides[1].tick20Recipients.filter((r) => r.accepted).length + tr.sides[1].subsequentAcceptedCount,
  };
}

export function runDuelPairs(boardId: DuelLayout, firstSeed: number, count: number): PairResult[] {
  assert(DUEL_LAYOUTS.includes(boardId), 'Expected a #111 layout');
  assert(
    Number.isSafeInteger(firstSeed) &&
      Number.isSafeInteger(count) &&
      count > 0 &&
      firstSeed >= 15_600_000 &&
      firstSeed + count - 1 <= 15_600_011,
    'Seeds outside dev split',
  );
  const pairs: PairResult[] = [];
  for (let i = 0; i < count; i++) {
    const seed = firstSeed + i;
    pairs.push(playPair(boardId, seed, 'neural-v1', 'release-only'));
  }
  return pairs;
}

export function summarizeDuelPairs(boardId: DuelLayout, pairs: PairResult[]) {
  let neuralWins = 0;
  let releaseWins = 0;
  let draws = 0;
  let neuralSweeps = 0;
  let releaseSweeps = 0;
  let splits = 0;
  let pairsWithDraw = 0;
  let seat0Wins = 0;
  let seat1Wins = 0;
  let neuralSeat0Wins = 0;
  let neuralSeat1Wins = 0;
  let neuralAccepted = 0;
  let releaseAccepted = 0;
  let neuralArrived = 0;
  let releaseArrived = 0;
  let neuralScoring = 0;
  let releaseScoring = 0;
  let neuralPointDiffSum = 0;
  let tickSum = 0;
  const finishReasons: Record<string, number> = {};

  const rows = [];
  for (const pair of pairs) {
    let pairNeuralWins = 0;
    let pairReleaseWins = 0;
    for (const g of pair.games) {
      const neuralWon = g.winner === g.side;
      const releaseWon = g.winner === 1 - g.side;
      if (neuralWon) {
        neuralWins++;
        pairNeuralWins++;
        if (g.side === 0) neuralSeat0Wins++;
        else neuralSeat1Wins++;
      } else if (releaseWon) {
        releaseWins++;
        pairReleaseWins++;
      } else {
        draws++;
      }
      if (g.winner === 0) seat0Wins++;
      else if (g.winner === 1) seat1Wins++;

      neuralAccepted += g.candidate.accepted;
      releaseAccepted += g.opponent.accepted;
      neuralArrived += g.candidate.arrived;
      releaseArrived += g.opponent.arrived;
      neuralScoring += g.candidate.scoring;
      releaseScoring += g.opponent.scoring;
      tickSum += g.tick;
      finishReasons[g.reason] = (finishReasons[g.reason] ?? 0) + 1;

      const pts = g.points ? [Number(g.points[0].toFixed(1)), Number(g.points[1].toFixed(1))] : null;
      const diff = g.points ? g.points[g.side] - g.points[1 - g.side] : 0;
      neuralPointDiffSum += diff;

      rows.push({
        seed: pair.seed,
        neuralSeat: g.side,
        winner: g.winner,
        outcome: neuralWon ? 'neural' : releaseWon ? 'release-only' : 'draw',
        reason: g.reason,
        tick: g.tick,
        points: pts,
        neuralPointDiff: Number(diff.toFixed(1)),
        opening: g.opening,
        neuralAccepted: g.candidate.accepted,
        releaseAccepted: g.opponent.accepted,
        neuralArrived: g.candidate.arrived,
        releaseArrived: g.opponent.arrived,
        neuralScoring: g.candidate.scoring,
        releaseScoring: g.opponent.scoring,
        digest: g.digest,
      });
    }
    if (pairNeuralWins === 2) neuralSweeps++;
    else if (pairReleaseWins === 2) releaseSweeps++;
    else if (pairNeuralWins === 1 && pairReleaseWins === 1) splits++;
    else pairsWithDraw++;
  }

  const totalGames = rows.length;
  return {
    boardId,
    seedCount: pairs.length,
    totalGames,
    neuralWins,
    releaseWins,
    draws,
    neuralSweeps,
    releaseSweeps,
    splits,
    pairsWithDraw,
    seat0Wins,
    seat1Wins,
    neuralSeat0Wins,
    neuralSeat1Wins,
    meanNeuralPointDiff: Number((neuralPointDiffSum / Math.max(1, totalGames)).toFixed(1)),
    meanEndTick: Math.round(tickSum / Math.max(1, totalGames)),
    neuralAccepted,
    releaseAccepted,
    neuralArrived,
    releaseArrived,
    neuralScoring,
    releaseScoring,
    finishReasons,
    rows,
  };
}

/** Replay both games through the independent observer and retain all dispatches. */
export function verifyDuelPair(pair: PairResult) {
  const traces = pair.games.map((g) =>
    traceDuelMatch(pair.id, pair.seed, g.side, 'neural-v1', 'release-only', g),
  );
  assert.deepEqual(
    traces.map((t) => t.neuralSeat),
    [0, 1],
  );
  for (const side of [0, 1] as const) {
    const a = traces[0].sides[side],
      b = traces[1].sides[side];
    assert.deepEqual(a.initialHeldBackReserves, b.initialHeldBackReserves);
    assert.equal(a.tick20Plan, b.tick20Plan);
    assert.deepEqual(a.tick20Recipients, b.tick20Recipients);
  }
  return traces;
}
