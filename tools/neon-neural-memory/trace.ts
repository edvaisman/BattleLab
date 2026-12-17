/**
 * PR #107 — Recurrent (GRU) Memory Decision Trace & Single-Review Reset Audit.
 *
 * Traces the exact causal chain from recurrent hidden state -> logits -> ranking
 * -> chosen plan -> accepted assignment -> realized group movement -> game result,
 * tests single-review reset, sham round-trip, and delayed-reset clock controls,
 * and evaluates a fresh development block (15201000+) separately from discovery.
 *
 * Diagnostic-only: never modifies production simulation files or frozen weights.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { digestState } from '../../packages/simulation-core/src/digest.js';
import {
  greedy,
  initialMemory,
  parseModel,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';
import rawWeights from '../../packages/simulation-core/src/v3/neural/weights.json';

const actor = parseModel(rawWeights);
const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export type MemoryMode =
  | 'deployed'
  | 'carried'
  | 'always-reset'
  | 'single-reset'
  | 'sham-roundtrip'
  | 'delayed-reset';

export interface ReviewTrace {
  tick: number;
  plans: string[];
  inputDigest: string;
  memoryInDigest: string;
  memoryOutDigest: string;
  logits: number[];
  ranking: number[];
  chosenIndex: number;
  chosenPlanId: string;
}

export interface AcceptedOrderTrace {
  tick: number;
  groupId: string;
  groupIndex: number;
  task: string;
  post: number;
  x: number;
  z: number;
  partner: string;
  startX: number;
  startZ: number;
  movedMeters: number;
  measuredAt: number;
}

export interface MemoryRunResult {
  boardId: string;
  seed: number;
  seat: ArmyId;
  mode: MemoryMode;
  interventionTick: number | null;
  reviews: ReviewTrace[];
  acceptedOrders: AcceptedOrderTrace[];
  ordersDigest: string;
  stateDigest: string;
  comparisonDigest: string;
  reviewDigest: string;
  resetTicks: number[];
  motion: { tick: number; positions: [string, number, number][]; points: number[] }[];
  endTick: number;
  winner: number;
  outcome: 'win' | 'draw' | 'loss';
  points: [number, number] | null;
  ownPoints: number;
  otherPoints: number;
  margin: number;
  reason: string;
}

export function getMemoryWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

function rankIndices(logits: number[]): number[] {
  return logits
    .map((v, i) => ({ v, i }))
    .sort((a, b) => b.v - a.v || a.i - b.i)
    .map((x) => x.i);
}

export function runMemoryTrace(
  boardId: string,
  seed: number,
  seat: ArmyId,
  mode: MemoryMode,
  interventionTick: number | null = null,
  trackMotion = false,
): MemoryRunResult {
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Unknown board: ${boardId}`);
  game.seed = seed;
  game.mission.generals = ['fair', 'fair'];
  game.mission.generals[seat] = 'neural-v1';

  const motion: MemoryRunResult['motion'] = [];
  const reviewRecords: string[] = [];
  const resetTicks: number[] = [];
  const reviews: ReviewTrace[] = [];
  const acceptedOrders: AcceptedOrderTrace[] = [];

  const sampler: Sampler | undefined =
    mode === 'deployed'
      ? undefined
      : (side, tick, input, previous, plans) => {
          assert.equal(side, seat);
          let memIn = previous;
          if (
            mode === 'always-reset' ||
            ((mode === 'single-reset' || mode === 'delayed-reset') && tick === interventionTick)
          ) {
            resetTicks.push(tick);
            memIn = initialMemory();
          } else if (mode === 'sham-roundtrip') {
            memIn = JSON.parse(JSON.stringify(previous)) as number[];
          }

          const decision = greedy(actor, input, memIn);
          reviews.push({
            tick,
            plans: [...plans],
            inputDigest: digestState(input),
            memoryInDigest: digestState(memIn),
            memoryOutDigest: digestState(decision.memory),
            logits: [...decision.logits],
            ranking: rankIndices(decision.logits),
            chosenIndex: decision.index,
            chosenPlanId: plans[decision.index] ?? '',
          });
          return decision;
        };

  const world = new BattleSimulation(game, false, undefined, sampler);
  const state = world.mission!.current;
  const score = state.score;
  const limit = game.mission.seconds * 20;

  while (world.winnerArmyId < 0 && world.tick < limit) {
    world.step();
    if (trackMotion) {
      motion.push({
        tick: world.tick,
        positions: world.formations.map((f) => [f.id, f.centroidX, f.centroidZ]),
        points: score.controlTicks ? controlPoints(score.controlTicks) : [],
      });
    }
    const rec = state.generalDecision?.sides[seat];
    if (rec?.lastReviewTick === world.tick) {
      assert(!rec.neuralFallback, 'Unexpected neural fallback');
      const { neuralFingerprint, ...decision } = rec;
      assert(neuralFingerprint && (neuralFingerprint === 'offline') === (mode !== 'deployed'));
      reviewRecords.push(digestState(decision));
      for (const r of rec.recipients) {
        if (!r.accepted) continue;
        const f = world.formations[r.groupIndex];
        const g = state.groups[r.groupIndex];
        acceptedOrders.push({
          tick: world.tick,
          groupId: r.groupId,
          groupIndex: r.groupIndex,
          task: r.task,
          post: r.post,
          x: g.goalX,
          z: g.goalZ,
          partner: world.formations[g.field!.order.partner]?.id ?? '',
          startX: f.centroidX,
          startZ: f.centroidZ,
          movedMeters: 0,
          measuredAt: 0,
        });
      }
    }
    for (const o of acceptedOrders) {
      if (world.tick === o.tick + 100) {
        const f = world.formations[o.groupIndex];
        o.measuredAt = world.tick;
        o.movedMeters = Number(Math.hypot(f.centroidX - o.startX, f.centroidZ - o.startZ).toFixed(2));
      }
    }
  }

  for (const o of acceptedOrders) {
    if (!o.measuredAt) {
      const f = world.formations[o.groupIndex];
      o.measuredAt = world.tick;
      o.movedMeters = Number(Math.hypot(f.centroidX - o.startX, f.centroidZ - o.startZ).toFixed(2));
    }
  }

  assert(world.winnerArmyId >= 0, 'Expected official result by deadline');
  const pts = score.controlTicks ? (controlPoints(score.controlTicks) as [number, number]) : null;
  const ownPoints = pts ? pts[seat] : world.winnerArmyId === seat ? 1 : 0;
  const otherPoints = pts ? pts[1 - seat] : world.winnerArmyId === 1 - seat ? 1 : 0;
  const outcome: 'win' | 'draw' | 'loss' =
    world.winnerArmyId === seat ? 'win' : world.winnerArmyId === 1 - seat ? 'loss' : 'draw';

  if (mode === 'single-reset' || mode === 'delayed-reset')
    assert.deepEqual(resetTicks, [interventionTick], 'Reset must fire at a real choice');
  const snapshot = world.captureSnapshot();
  delete snapshot.mission!.generalDecision!.sides[seat].neuralFingerprint;
  const comparisonDigest = digestState({
    scenario: world.scenario,
    maxHp: world.maxHp,
    snapshot,
    formations: world.formations,
  });
  return {
    boardId,
    seed,
    seat,
    mode,
    resetTicks,
    reviewDigest: digestState(reviewRecords),
    stateDigest: world.getStateDigest(),
    comparisonDigest,
    motion,
    interventionTick,
    reviews,
    acceptedOrders,
    ordersDigest: digestState(
      acceptedOrders.map((o) => [o.tick, o.groupId, o.task, o.post, o.x, o.z, o.partner]),
    ),
    endTick: world.tick,
    winner: world.winnerArmyId,
    outcome,
    points: pts,
    ownPoints,
    otherPoints,
    margin: ownPoints - otherPoints,
    reason: score.reason ?? '',
  };
}

export function analyzeMemoryCounterexample(
  boardId = 'neon_salt_plain_standard',
  seed = 15200030,
  seat: ArmyId = 0,
) {
  const deployed = runMemoryTrace(boardId, seed, seat, 'deployed');
  const carried = runMemoryTrace(boardId, seed, seat, 'carried', null, true);
  const duplicate = runMemoryTrace(boardId, seed, seat, 'carried');
  const alwaysReset = runMemoryTrace(boardId, seed, seat, 'always-reset', null, true);
  const sham = runMemoryTrace(boardId, seed, seat, 'sham-roundtrip');

  // Find first review where memoryIn, logits, ranking, and chosenIndex differ.
  let firstMemoryInDiffTick: number | null = null;
  let firstLogitDiffTick: number | null = null;
  let firstRankingDiffTick: number | null = null;
  let firstChoiceDiffTick: number | null = null;
  let firstChoiceDiffDetail: {
    tick: number;
    inputMatched: boolean;
    plansMatched: boolean;
    carried: ReviewTrace;
    alwaysReset: ReviewTrace;
  } | null = null;

  const nRev = Math.min(carried.reviews.length, alwaysReset.reviews.length);
  for (let i = 0; i < nRev; i++) {
    const a = carried.reviews[i];
    const b = alwaysReset.reviews[i];
    if (a.tick !== b.tick) break;
    if (firstMemoryInDiffTick === null && a.memoryInDigest !== b.memoryInDigest) {
      firstMemoryInDiffTick = a.tick;
    }
    if (firstLogitDiffTick === null && digestState(a.logits) !== digestState(b.logits)) {
      firstLogitDiffTick = a.tick;
    }
    if (firstRankingDiffTick === null && digestState(a.ranking) !== digestState(b.ranking)) {
      firstRankingDiffTick = a.tick;
    }
    if (firstChoiceDiffTick === null && a.chosenIndex !== b.chosenIndex) {
      firstChoiceDiffTick = a.tick;
      firstChoiceDiffDetail = {
        tick: a.tick,
        inputMatched: a.inputDigest === b.inputDigest,
        plansMatched: digestState(a.plans) === digestState(b.plans),
        carried: a,
        alwaysReset: b,
      };
      break;
    }
  }

  // Find first accepted order difference.
  let firstOrderDiff: {
    index: number;
    kind: 'different-group-same-tick' | 'same-group-different-tick' | 'different-order-or-missing';
    carriedOrder: AcceptedOrderTrace | null;
    alwaysResetOrder: AcceptedOrderTrace | null;
  } | null = null;
  const nOrd = Math.max(carried.acceptedOrders.length, alwaysReset.acceptedOrders.length);
  for (let i = 0; i < nOrd; i++) {
    const a = carried.acceptedOrders[i] ?? null;
    const b = alwaysReset.acceptedOrders[i] ?? null;
    if (
      !a ||
      !b ||
      a.tick !== b.tick ||
      a.groupId !== b.groupId ||
      a.task !== b.task ||
      a.post !== b.post ||
      a.x !== b.x ||
      a.z !== b.z ||
      a.partner !== b.partner
    ) {
      const kind =
        a && b && a.tick === b.tick && a.groupId !== b.groupId
          ? 'different-group-same-tick'
          : a && b && a.groupId === b.groupId && a.tick !== b.tick
            ? 'same-group-different-tick'
            : 'different-order-or-missing';
      firstOrderDiff = { index: i, kind, carriedOrder: a, alwaysResetOrder: b };
      break;
    }
  }

  // Single-review reset at firstChoiceDiffTick + delayed reset at next review after firstChoiceDiffTick.
  const singleReset =
    firstChoiceDiffTick !== null
      ? runMemoryTrace(boardId, seed, seat, 'single-reset', firstChoiceDiffTick, true)
      : null;

  const nextReviewAfterDiff =
    firstChoiceDiffTick !== null
      ? (carried.reviews.find((r) => r.tick > firstChoiceDiffTick)?.tick ?? null)
      : null;
  const delayedReset =
    nextReviewAfterDiff !== null
      ? runMemoryTrace(boardId, seed, seat, 'delayed-reset', nextReviewAfterDiff)
      : null;

  // Always resetting can change logits and memory earlier. Compare only the
  // observable inputs, available plans, actual selections and commands there.
  const prefix = (run: MemoryRunResult, tick: number) =>
    digestState({
      proposals: run.reviews
        .filter((r) => r.tick <= tick)
        .map((r) => [r.tick, r.inputDigest, r.plans, r.tick < tick ? r.chosenIndex : null]),
      orders: run.acceptedOrders
        .filter((o) => o.tick < tick)
        .map((o) => [o.tick, o.groupId, o.task, o.post, o.x, o.z, o.partner]),
    });
  const preInterventionIdentical =
    firstChoiceDiffTick !== null &&
    !!singleReset &&
    !!delayedReset &&
    [singleReset, alwaysReset, sham, duplicate, delayedReset].every(
      (r) => prefix(r, firstChoiceDiffTick) === prefix(carried, firstChoiceDiffTick),
    ) &&
    [singleReset, delayedReset].every(
      (r) =>
        digestState(r.reviews.filter((d) => d.tick < firstChoiceDiffTick)) ===
        digestState(carried.reviews.filter((d) => d.tick < firstChoiceDiffTick)),
    );
  function firstChange(a: MemoryRunResult, b: MemoryRunResult) {
    let movement = null,
      score = null;
    for (let i = 0; i < Math.min(a.motion.length, b.motion.length); i++) {
      const left = a.motion[i],
        right = b.motion[i];
      assert.equal(left.tick, right.tick);
      if (!movement) {
        const idx = left.positions.findIndex(([id, x, z], j) => {
          const [other, u, v] = right.positions[j];
          assert.equal(id, other);
          return x !== u || z !== v;
        });
        if (idx >= 0) movement = { tick: left.tick, left: left.positions[idx], right: right.positions[idx] };
      }
      if (!score && left.points.some((n, j) => n !== right.points[j]))
        score = { tick: left.tick, left: left.points, right: right.points };
      if (score && movement) break;
    }
    return { movement, score };
  }

  const singleResetReproducesFirstChoice =
    firstChoiceDiffTick !== null && singleReset !== null
      ? singleReset.reviews.find((r) => r.tick === firstChoiceDiffTick)?.chosenIndex ===
        alwaysReset.reviews.find((r) => r.tick === firstChoiceDiffTick)?.chosenIndex
      : false;

  const delayedResetMatchesCarriedAtDiffTick =
    firstChoiceDiffTick !== null && delayedReset !== null
      ? delayedReset.reviews.find((r) => r.tick === firstChoiceDiffTick)?.chosenIndex ===
        carried.reviews.find((r) => r.tick === firstChoiceDiffTick)?.chosenIndex
      : false;

  return {
    boardId,
    seed,
    seat,
    firstChange: firstChange(carried, alwaysReset),
    singleResetMotionMatchesAlwaysReset:
      !!singleReset && digestState(singleReset.motion) === digestState(alwaysReset.motion),
    singleResetStateMatchesAlwaysReset: singleReset?.stateDigest === alwaysReset.stateDigest,
    singleResetTicks: singleReset?.resetTicks,
    delayedResetTicks: delayedReset?.resetTicks,
    deployedDigest: deployed.stateDigest,
    comparisonDigest: deployed.comparisonDigest,
    deployedMatchesCarried:
      deployed.comparisonDigest === carried.comparisonDigest &&
      deployed.reviewDigest === carried.reviewDigest &&
      deployed.winner === carried.winner &&
      digestState(deployed.points) === digestState(carried.points) &&
      deployed.endTick === carried.endTick &&
      deployed.ordersDigest === carried.ordersDigest,
    duplicateMatchesCarried:
      duplicate.stateDigest === carried.stateDigest &&
      duplicate.endTick === carried.endTick &&
      duplicate.ordersDigest === carried.ordersDigest &&
      digestState(duplicate.reviews) === digestState(carried.reviews),
    shamRoundTripMatchesCarried:
      sham.stateDigest === carried.stateDigest &&
      sham.endTick === carried.endTick &&
      sham.ordersDigest === carried.ordersDigest &&
      digestState(sham.reviews) === digestState(carried.reviews),
    firstMemoryInDiffTick,
    firstLogitDiffTick,
    firstRankingDiffTick,
    firstChoiceDiffTick,
    firstChoiceDiffDetail,
    firstOrderDiff,
    preInterventionIdentical,
    singleResetReproducesFirstChoice,
    singleResetMatchesAlwaysResetFinal:
      singleReset !== null &&
      singleReset.winner === alwaysReset.winner &&
      singleReset.endTick === alwaysReset.endTick &&
      singleReset.ordersDigest === alwaysReset.ordersDigest &&
      digestState(singleReset.points) === digestState(alwaysReset.points),
    delayedResetTick: nextReviewAfterDiff,
    delayedResetMatchesCarriedAtDiffTick,
    outcomes: {
      carried: {
        tick: carried.endTick,
        winner: carried.winner,
        points: carried.points,
        orders: carried.acceptedOrders.length,
        ordersDigest: carried.ordersDigest,
        stateDigest: carried.stateDigest,
        reason: carried.reason,
      },
      alwaysReset: {
        tick: alwaysReset.endTick,
        winner: alwaysReset.winner,
        points: alwaysReset.points,
        orders: alwaysReset.acceptedOrders.length,
        ordersDigest: alwaysReset.ordersDigest,
        stateDigest: alwaysReset.stateDigest,
        reason: alwaysReset.reason,
      },
      singleReset: singleReset
        ? {
            tick: singleReset.endTick,
            winner: singleReset.winner,
            points: singleReset.points,
            orders: singleReset.acceptedOrders.length,
            ordersDigest: singleReset.ordersDigest,
            stateDigest: singleReset.stateDigest,
            reason: singleReset.reason,
          }
        : null,
      delayedReset: delayedReset
        ? {
            tick: delayedReset.endTick,
            winner: delayedReset.winner,
            points: delayedReset.points,
            orders: delayedReset.acceptedOrders.length,
            ordersDigest: delayedReset.ordersDigest,
            stateDigest: delayedReset.stateDigest,
            reason: delayedReset.reason,
          }
        : null,
    },
  };
}

export function runFreshBlock(boardId: string, firstSeed: number, count: number) {
  const rows: Array<{
    seed: number;
    seat: ArmyId;
    ordersDiffer: boolean;
    winnerChanged: boolean;
    firstChoiceDiffTick: number | null;
    carriedOutcome: string;
    resetOutcome: string;
    carriedMargin: number;
    resetMargin: number;
    marginDelta: number;
    carried: { tick: number; reason: string; points: number[] | null; digest: string; orders: string };
    reset: { tick: number; reason: string; points: number[] | null; digest: string; orders: string };
  }> = [];

  for (let i = 0; i < count; i++) {
    const seed = firstSeed + i;
    for (const seat of [0, 1] as const) {
      const carried = runMemoryTrace(boardId, seed, seat, 'carried');
      const reset = runMemoryTrace(boardId, seed, seat, 'always-reset');
      let firstChoiceDiffTick: number | null = null;
      const n = Math.min(carried.reviews.length, reset.reviews.length);
      for (let r = 0; r < n; r++) {
        if (
          carried.reviews[r].tick !== reset.reviews[r].tick ||
          carried.reviews[r].chosenIndex !== reset.reviews[r].chosenIndex
        ) {
          firstChoiceDiffTick = Math.min(carried.reviews[r].tick, reset.reviews[r].tick);
          break;
        }
      }
      rows.push({
        seed,
        seat,
        ordersDiffer: carried.ordersDigest !== reset.ordersDigest,
        winnerChanged: carried.winner !== reset.winner,
        firstChoiceDiffTick,
        carriedOutcome: carried.outcome,
        resetOutcome: reset.outcome,
        carriedMargin: carried.margin,
        resetMargin: reset.margin,
        marginDelta: carried.margin - reset.margin,
        carried: {
          tick: carried.endTick,
          reason: carried.reason,
          points: carried.points,
          digest: carried.stateDigest,
          orders: carried.ordersDigest,
        },
        reset: {
          tick: reset.endTick,
          reason: reset.reason,
          points: reset.points,
          digest: reset.stateDigest,
          orders: reset.ordersDigest,
        },
      });
    }
  }

  const n = Math.max(1, rows.length);
  return {
    boardId,
    firstSeed,
    count,
    totalSeedSeats: rows.length,
    orderDivergences: rows.filter((r) => r.ordersDiffer).length,
    winnerChanges: rows.filter((r) => r.winnerChanged).length,
    carriedWDL: [
      rows.filter((r) => r.carriedOutcome === 'win').length,
      rows.filter((r) => r.carriedOutcome === 'draw').length,
      rows.filter((r) => r.carriedOutcome === 'loss').length,
    ],
    resetWDL: [
      rows.filter((r) => r.resetOutcome === 'win').length,
      rows.filter((r) => r.resetOutcome === 'draw').length,
      rows.filter((r) => r.resetOutcome === 'loss').length,
    ],
    meanMarginDeltaCarriedMinusReset: Number((rows.reduce((s, r) => s + r.marginDelta, 0) / n).toFixed(2)),
    rows,
  };
}
