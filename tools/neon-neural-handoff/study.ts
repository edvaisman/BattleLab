/**
 * PR #115 — Offline Matched-Opening Handoff to the Original Fair General.
 *
 * Starts two normal greedy `neural-v1` controllers on Market District (`v3_district`)
 * and wooded Long Orchard (`neon_long_orchard_wooded`) across seeds 15750000..15750005.
 * After verifying every eligible reserve was released at tick 20 with identical opening
 * snapshots, switches one side (or both, in the both-Fair control) to `'fair'` in the
 * disposable world only — labeled explicitly as offline treatments, never exported as
 * ordinary replays or checkpoints.
 *
 * Also independently falsifies stale neural metadata (`neuralMemory`, `neuralProposal`,
 * `neuralFingerprint`, `neuralFallback`) on the Fair side, plus unmodified duplicate,
 * no-switch Neural self-match, both-Fair continuation, and Salt Plain no-reserve controls.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { GENERAL_INITIAL_REVIEW } from '../../packages/simulation-core/src/v3/armyGeneral.js';

const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export const HANDOFF_LAYOUTS = ['v3_district', 'neon_long_orchard_wooded'] as const;
export type HandoffLayout = (typeof HANDOFF_LAYOUTS)[number];

export const HANDOFF_FIRST_SEED = 15_750_000;
export const HANDOFF_SEED_COUNT = 6;

export type HandoffTreatment =
  | 'offline-handoff-fair-seat0'
  | 'offline-handoff-fair-seat1'
  | 'offline-handoff-both-fair'
  | 'no-switch-neural-selfplay';

export function getHandoffWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

export interface AcceptedJobRecord {
  tick: number;
  side: ArmyId;
  mode: string;
  planId: string;
  groupId: string;
  task: string;
  post: number;
  x: number;
  z: number;
  lockAfter: string | null;
}

export interface DecisionLogRecord {
  tick: number;
  side: ArmyId;
  mode: string;
  vision: string;
  planId: string;
  acceptedGroups: string[];
}

export interface HandoffRunResult {
  treatment: HandoffTreatment;
  boardId: string;
  seed: number;
  fairSides: ArmyId[];
  strippedStaleMetadata: boolean;
  openingSnapshotDigest: string;
  initialHeldBackCounts: [number, number];
  tick20AcceptedCounts: [number, number];
  allReservesReleasedAt20: boolean;
  winner: number;
  outcomeForNeural: 'neural' | 'fair' | 'draw' | 'symmetric';
  isDraw: boolean;
  reason: string;
  endTick: number;
  points: [number, number] | null;
  neuralPointDiff: number | null;
  fairRetainedReportsVision: boolean;
  fairObservedLock: boolean;
  activeNeuralNormalInference: boolean;
  acceptedBySide: [number, number];
  acceptedJobs: AcceptedJobRecord[];
  decisionsAfter20: DecisionLogRecord[];
  finalMotionDigest: string;
  finalStateDigest: string;
}

/** Run one offline handoff (or control) match to official finish. */
export function runHandoffMatch(
  boardId: string,
  seed: number,
  treatment: HandoffTreatment,
  options: { stripStaleMetadata?: boolean } = {},
): HandoffRunResult {
  const stripStale = options.stripStaleMetadata ?? false;
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Unknown board: ${boardId}`);
  game.seed = seed;
  game.mission.generals = ['neural-v1', 'neural-v1'];

  const fairSides: ArmyId[] =
    treatment === 'offline-handoff-fair-seat0'
      ? [0]
      : treatment === 'offline-handoff-fair-seat1'
        ? [1]
        : treatment === 'offline-handoff-both-fair'
          ? [0, 1]
          : [];

  const w = new BattleSimulation(structuredClone(game), false);
  const state = w.mission!.current;
  const initialIds = w.formations.filter((f) => !state.groups[f.index].released).map((f) => f.index);
  const initialHeldBack: [number, number] = [0, 0];
  for (const f of w.formations) {
    if (!state.groups[f.index].released) initialHeldBack[f.armyId]++;
  }

  const acceptedJobs: AcceptedJobRecord[] = [];
  const decisionsAfter20: DecisionLogRecord[] = [];
  const acceptedBySide: [number, number] = [0, 0];

  while (w.tick < GENERAL_INITIAL_REVIEW && w.winnerArmyId === -1) {
    w.step();
  }
  assert.equal(w.tick, GENERAL_INITIAL_REVIEW);
  const openingSnapshotDigest = digestState(w.captureSnapshot());

  const reviews = state.generalDecision!.sides;
  const tick20AcceptedCounts: [number, number] = [0, 0];
  let activeNeuralNormalInference = true;

  for (const side of [0, 1] as const) {
    const rec = reviews[side];
    assert.equal(rec.lastReviewTick, GENERAL_INITIAL_REVIEW);
    assert(!rec.neuralFallback, `Unexpected neural fallback on side ${side} at tick 20`);
    const acc = rec.recipients.filter((r) => r.accepted);
    tick20AcceptedCounts[side] = acc.length;
    acceptedBySide[side] += acc.length;
    for (const r of acc) {
      const g = state.groups[r.groupIndex];
      acceptedJobs.push({
        tick: w.tick,
        side,
        mode: rec.mode,
        planId: rec.planId,
        groupId: r.groupId,
        task: r.task,
        post: r.post,
        x: g.goalX,
        z: g.goalZ,
        lockAfter: g.lock ?? null,
      });
    }
  }

  const allReservesReleasedAt20 =
    initialHeldBack[0] > 0 &&
    initialHeldBack[1] > 0 &&
    reviews[0].planId === 'reinforce' &&
    reviews[1].planId === 'reinforce' &&
    tick20AcceptedCounts[0] === initialHeldBack[0] &&
    tick20AcceptedCounts[1] === initialHeldBack[1] &&
    initialIds.every(
      (i) =>
        state.groups[i].released &&
        reviews[w.formations[i].armyId].recipients.some((r) => r.groupIndex === i && r.accepted),
    );

  // Offline treatment switch at end of tick 20 in this disposable world only.
  for (const fairSide of fairSides) {
    w.mission!.spec.generals![fairSide] = 'fair';
    if (stripStale) {
      // Clear ONLY stale neural metadata on the Fair side; never touch shared expectations or counters.
      const rec = reviews[fairSide] as unknown as Record<string, unknown>;
      delete rec.neuralMemory;
      delete rec.neuralProposal;
      delete rec.neuralFingerprint;
      delete rec.neuralFallback;
    }
  }

  let fairRetainedReportsVision = true;
  let fairObservedLock = false;
  const limit = game.mission.seconds * 20;

  while (w.winnerArmyId === -1 && w.tick < limit) {
    w.step();
    for (const side of [0, 1] as const) {
      const rec = state.generalDecision!.sides[side];
      if (rec.lastReviewTick !== w.tick) continue;
      const isFair = fairSides.includes(side);
      if (isFair) {
        if (rec.mode !== 'fair' || rec.vision !== 'fair-reports') {
          fairRetainedReportsVision = false;
        }
        for (const f of w.formations) {
          if (f.armyId === side && state.groups[f.index].lock) {
            fairObservedLock = true;
          }
        }
      } else {
        if (
          rec.mode !== 'neural-v1' ||
          rec.neuralFallback ||
          !rec.neuralFingerprint ||
          rec.neuralFingerprint === 'offline'
        ) {
          activeNeuralNormalInference = false;
        }
      }
      const acc = rec.recipients.filter((r) => r.accepted);
      acceptedBySide[side] += acc.length;
      decisionsAfter20.push({
        tick: w.tick,
        side,
        mode: rec.mode,
        vision: rec.vision,
        planId: rec.planId,
        acceptedGroups: acc.map((r) => r.groupId),
      });
      for (const r of acc) {
        const g = state.groups[r.groupIndex];
        acceptedJobs.push({
          tick: w.tick,
          side,
          mode: rec.mode,
          planId: rec.planId,
          groupId: r.groupId,
          task: r.task,
          post: r.post,
          x: g.goalX,
          z: g.goalZ,
          lockAfter: g.lock ?? null,
        });
      }
    }
  }

  assert(w.winnerArmyId >= 0 && state.score.reason, 'No official finish');
  const isDraw = w.winnerArmyId === 2;
  const pts = state.score.controlTicks ? controlPoints(state.score.controlTicks) : null;
  const roundedPts: [number, number] | null = pts
    ? [Number(pts[0].toFixed(1)), Number(pts[1].toFixed(1))]
    : null;

  let outcomeForNeural: HandoffRunResult['outcomeForNeural'] = 'symmetric';
  let neuralPointDiff: number | null = null;
  if (fairSides.length === 1) {
    const neuralSide = (1 - fairSides[0]) as ArmyId;
    if (isDraw) outcomeForNeural = 'draw';
    else if (w.winnerArmyId === neuralSide) outcomeForNeural = 'neural';
    else outcomeForNeural = 'fair';
    if (roundedPts) {
      neuralPointDiff = Number((roundedPts[neuralSide] - roundedPts[fairSides[0]]).toFixed(1));
    }
  }

  return {
    treatment,
    boardId,
    seed,
    fairSides,
    strippedStaleMetadata: stripStale,
    openingSnapshotDigest,
    initialHeldBackCounts: initialHeldBack,
    tick20AcceptedCounts,
    allReservesReleasedAt20,
    winner: w.winnerArmyId,
    outcomeForNeural,
    isDraw,
    reason: state.score.reason!,
    endTick: w.tick,
    points: roundedPts,
    neuralPointDiff,
    fairRetainedReportsVision,
    fairObservedLock,
    activeNeuralNormalInference,
    acceptedBySide,
    acceptedJobs,
    decisionsAfter20,
    finalMotionDigest: digestState([...w.kinematicsA]),
    finalStateDigest: w.getStateDigest(),
  };
}

/** Find the first differing accepted command after tick 20 between two runs (e.g. switched vs self-play). */
export function findFirstDifferingCommand(a: HandoffRunResult, b: HandoffRunResult) {
  const ja = a.acceptedJobs.filter((j) => j.tick > GENERAL_INITIAL_REVIEW);
  const jb = b.acceptedJobs.filter((j) => j.tick > GENERAL_INITIAL_REVIEW);
  const maxLen = Math.max(ja.length, jb.length);
  for (let i = 0; i < maxLen; i++) {
    const x = ja[i] ?? null;
    const y = jb[i] ?? null;
    // A controller label can change while its order is identical.
    const order = (j: AcceptedJobRecord | null) => j && [j.tick, j.side, j.groupId, j.task, j.post, j.x, j.z];
    if (digestState(order(x)) !== digestState(order(y))) {
      return { index: i, a: x, b: y };
    }
  }
  return null;
}

/** Falsify stale neural metadata effect on Fair + verify duplicate, no-switch self-play, and both-Fair controls. */
export function runHandoffControlsForSeed(boardId: HandoffLayout, seed: number) {
  const selfPlay = runHandoffMatch(boardId, seed, 'no-switch-neural-selfplay');
  const bothFair = runHandoffMatch(boardId, seed, 'offline-handoff-both-fair');
  const bothFairStripped = runHandoffMatch(boardId, seed, 'offline-handoff-both-fair', {
    stripStaleMetadata: true,
  });

  const fair0Keep = runHandoffMatch(boardId, seed, 'offline-handoff-fair-seat0', {
    stripStaleMetadata: false,
  });
  const fair0Strip = runHandoffMatch(boardId, seed, 'offline-handoff-fair-seat0', {
    stripStaleMetadata: true,
  });
  const fair0Dup = runHandoffMatch(boardId, seed, 'offline-handoff-fair-seat0', {
    stripStaleMetadata: false,
  });

  const fair1Keep = runHandoffMatch(boardId, seed, 'offline-handoff-fair-seat1', {
    stripStaleMetadata: false,
  });
  const fair1Strip = runHandoffMatch(boardId, seed, 'offline-handoff-fair-seat1', {
    stripStaleMetadata: true,
  });

  const allOpeningsIdentical =
    new Set([
      selfPlay.openingSnapshotDigest,
      bothFair.openingSnapshotDigest,
      bothFairStripped.openingSnapshotDigest,
      fair0Keep.openingSnapshotDigest,
      fair0Strip.openingSnapshotDigest,
      fair0Dup.openingSnapshotDigest,
      fair1Keep.openingSnapshotDigest,
      fair1Strip.openingSnapshotDigest,
    ]).size === 1;

  const compareKeepVsStrip = (k: HandoffRunResult, s: HandoffRunResult) => ({
    decisionsIdentical: digestState(k.decisionsAfter20) === digestState(s.decisionsAfter20),
    ordersIdentical: digestState(k.acceptedJobs) === digestState(s.acceptedJobs),
    motionIdentical: k.finalMotionDigest === s.finalMotionDigest,
    winnerIdentical: k.winner === s.winner,
    tickIdentical: k.endTick === s.endTick,
    pointsIdentical: JSON.stringify(k.points) === JSON.stringify(s.points),
  });

  return {
    boardId,
    seed,
    openingSnapshotDigest: selfPlay.openingSnapshotDigest,
    allOpeningsIdentical,
    allReservesReleasedAt20: selfPlay.allReservesReleasedAt20,
    duplicateMatches: fair0Keep.finalStateDigest === fair0Dup.finalStateDigest,
    staleMetadataFalsification: {
      fairSeat0: compareKeepVsStrip(fair0Keep, fair0Strip),
      fairSeat1: compareKeepVsStrip(fair1Keep, fair1Strip),
      bothFair: compareKeepVsStrip(bothFair, bothFairStripped),
    },
    selfPlay: {
      winner: selfPlay.winner,
      reason: selfPlay.reason,
      endTick: selfPlay.endTick,
      points: selfPlay.points,
      acceptedBySide: selfPlay.acceptedBySide,
    },
    bothFair: {
      winner: bothFair.winner,
      reason: bothFair.reason,
      endTick: bothFair.endTick,
      points: bothFair.points,
      acceptedBySide: bothFair.acceptedBySide,
    },
    firstDiffFairSeat0VsSelfPlay: findFirstDifferingCommand(selfPlay, fair0Keep),
    firstDiffFairSeat1VsSelfPlay: findFirstDifferingCommand(selfPlay, fair1Keep),
  };
}

/** Near-by no-reserve negative control on Salt Plain 15750000. */
export function runNoReserveHandoffControl(seed = HANDOFF_FIRST_SEED) {
  const keep = runHandoffMatch('neon_salt_plain_standard', seed, 'offline-handoff-fair-seat0', {
    stripStaleMetadata: false,
  });
  const strip = runHandoffMatch('neon_salt_plain_standard', seed, 'offline-handoff-fair-seat0', {
    stripStaleMetadata: true,
  });
  return {
    boardId: 'neon_salt_plain_standard',
    seed,
    initialHeldBackCounts: keep.initialHeldBackCounts,
    tick20AcceptedCounts: keep.tick20AcceptedCounts,
    allReservesReleasedAt20: keep.allReservesReleasedAt20,
    fairRetainedReportsVision: keep.fairRetainedReportsVision,
    activeNeuralNormalInference: keep.activeNeuralNormalInference,
    staleMetadataIdentical:
      digestState(keep.decisionsAfter20) === digestState(strip.decisionsAfter20) &&
      digestState(keep.acceptedJobs) === digestState(strip.acceptedJobs) &&
      keep.finalMotionDigest === strip.finalMotionDigest &&
      keep.winner === strip.winner &&
      keep.endTick === strip.endTick,
    winner: keep.winner,
    endTick: keep.endTick,
    points: keep.points,
  };
}
