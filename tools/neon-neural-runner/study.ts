/**
 * PR #112 — First Later Command vs Runner-Up Counterfactual Study on Salt Plain.
 *
 * For each seed-seat on Salt Plain (`neon_salt_plain_standard`) vs `fair`, finds
 * the first scored review strictly after tick 20 where frozen `neural-v1` ranks a
 * non-`keep` option first, then replays deployment, greedy, duplicate, and a
 * single forced runner-up action through the offline sampler to the official
 * finish — preserving the network's own GRU state transition and verifying exact
 * prefix/dispatch/inspector parity.
 *
 * Diagnostic-only: never modifies production simulation files or frozen weights.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';
import {
  greedy,
  parseModel,
  type Observation,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';
import shipped from '../../packages/simulation-core/src/v3/neural/weights.json';
import { inspectReview } from '../neural/decision.js';

const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);
const trained = parseModel(shipped);

export const RUNNER_BOARD = 'neon_salt_plain_standard';
export const CONTROL_SEED = 15_200_030;
export const STUDY_FIRST_SEED = 15_650_000;
export const STUDY_SEED_COUNT = 24;

export function getRunnerWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

export interface RecipientRecord {
  group: string;
  task: string;
  post: number;
  accepted: boolean;
  reason: string;
}

export interface RankedOption {
  index: number;
  plan: string;
  logit: number;
}

export interface ReplayOutcome {
  winner: number;
  reason: string;
  endTick: number;
  points: [number, number] | null;
  digest: string;
  normalizedDigest: string;
  targetPlan: string | null;
  targetGoal: string | null;
  targetRecipients: RecipientRecord[];
  acceptedGroups: string[];
  declinedGroups: string[];
  preTargetNormalizedDigest: string | null;
  postTargetMemory: number[] | null;
}

export interface SeatRunnerResult {
  seed: number;
  side: ArmyId;
  hasChoice: boolean;
  targetTick: number | null;
  optionCount: number;
  top1: RankedOption | null;
  top2: RankedOption | null;
  logitGap: number | null;
  isTie: boolean;
  deploymentMatchesGreedy: boolean;
  duplicateMatchesGreedy: boolean;
  prefixInputsMatched: boolean;
  gruTransitionPreserved: boolean;
  inspectorRecipientsMatched: boolean;
  sameAcceptedRecipients: boolean;
  top1ZeroAccepted: boolean;
  top2ZeroAccepted: boolean;
  top1HadDeclined: boolean;
  top2HadDeclined: boolean;
  greedy: ReplayOutcome;
  runnerUp: ReplayOutcome | null;
  pointsChanged: boolean;
  pointDiffDelta: number;
  winnerChanged: boolean;
  winnerDirection: 'none' | 'helped' | 'hurt' | 'other';
}

function rankLogits(plans: readonly string[], logits: readonly number[]): RankedOption[] {
  return plans
    .map((plan, index) => ({ index, plan, logit: logits[index] }))
    .sort((a, b) => b.logit - a.logit || a.index - b.index);
}

function normalizedSnapshotDigest(
  w: BattleSimulation,
  side: ArmyId,
): { rawDigest: string; normalizedDigest: string; fingerprint: string } {
  const rawDigest = w.getStateDigest();
  const snap = w.captureSnapshot();
  const rec = snap.mission?.generalDecision?.sides[side];
  const fp = rec?.neuralFingerprint ?? '';
  if (rec) {
    rec.neuralFingerprint = '__NORMALIZED__';
  }
  return { rawDigest, normalizedDigest: digestState(snap), fingerprint: fp };
}

function extractRecipients(w: BattleSimulation, side: ArmyId): RecipientRecord[] {
  const rec = w.mission!.current.generalDecision!.sides[side];
  return rec.recipients.map((r) => ({
    group: r.groupId,
    task: r.task,
    post: r.post,
    accepted: r.accepted,
    reason: r.reason,
  }));
}

interface ProbeCapture {
  tick: number;
  obs: Observation;
  previous: number[];
  plans: readonly string[];
  logits: number[];
  memory: number[];
}

function replayWithSampler(
  seed: number,
  side: ArmyId,
  discoverFirstLater: boolean,
  targetTick: number | null,
  forcedIndex?: number,
): { outcome: ReplayOutcome; capture: ProbeCapture | null } {
  const game = loadGame(RUNNER_BOARD);
  assert(game?.mission?.engine === 'command-v1');
  game.seed = seed;
  game.mission.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];

  let discoveredTick: number | null = targetTick;
  let capture: ProbeCapture | null = null;
  let preTargetNormalizedDigest: string | null = null;
  let postTargetMemory: number[] | null = null;
  let targetPlan: string | null = null;
  let targetGoal: string | null = null;
  let targetRecipients: RecipientRecord[] = [];
  let lastPreStepNormDigest: string | null = null;

  const select: Sampler = (team, tick, obs, previous, plans) => {
    assert.equal(team, side);
    const pred = greedy(trained, obs, previous);
    const ranked = rankLogits(plans, pred.logits);
    if (
      discoverFirstLater &&
      discoveredTick === null &&
      tick > GENERAL_INITIAL_REVIEW &&
      ranked[0].plan !== 'keep'
    ) {
      discoveredTick = tick;
    }
    if (discoveredTick !== null && tick === discoveredTick) {
      capture = {
        tick,
        obs: structuredClone(obs),
        previous: [...previous],
        plans: [...plans],
        logits: [...pred.logits],
        memory: [...pred.memory],
      };
      if (forcedIndex !== undefined) {
        return { ...pred, index: forcedIndex };
      }
    }
    return pred;
  };

  const w = new BattleSimulation(game, false, undefined, select);
  const limit = game.mission.seconds * 20;

  while (w.winnerArmyId === -1 && w.tick < limit) {
    // Before discovery, a candidate can only be chosen on a scheduled review.
    // Keep the exact tick-before snapshot without hashing every combat tick.
    const next = w.tick + 1;
    const needPre =
      (discoverFirstLater &&
        discoveredTick === null &&
        next > GENERAL_INITIAL_REVIEW &&
        (next - GENERAL_INITIAL_REVIEW) % GENERAL_REVIEW_INTERVAL === 0) ||
      (discoveredTick !== null && w.tick === discoveredTick - 1);
    if (needPre) {
      lastPreStepNormDigest = normalizedSnapshotDigest(w, side).normalizedDigest;
    }
    w.step();
    if (discoveredTick !== null && w.tick === discoveredTick) {
      preTargetNormalizedDigest = lastPreStepNormDigest;
      const rec = w.mission!.current.generalDecision!.sides[side];
      assert.equal(rec.lastReviewTick, discoveredTick);
      assert.equal(rec.neuralFallback, false);
      targetPlan = rec.planId;
      targetGoal = rec.neuralProposal?.goal ?? null;
      targetRecipients = extractRecipients(w, side);
      postTargetMemory = [...(rec.neuralMemory ?? [])];
    }
  }

  assert(w.winnerArmyId >= 0 && w.mission!.current.score.reason, 'No official finish');
  const fin = normalizedSnapshotDigest(w, side);
  if (fin.fingerprint !== '') {
    assert.equal(fin.fingerprint, 'offline');
  }
  const score = w.mission!.current.score;
  const pts = score.controlTicks ? controlPoints(score.controlTicks) : null;

  return {
    capture,
    outcome: {
      winner: w.winnerArmyId,
      reason: score.reason!,
      endTick: w.tick,
      points: pts ? ([Number(pts[0].toFixed(1)), Number(pts[1].toFixed(1))] as [number, number]) : null,
      digest: fin.rawDigest,
      normalizedDigest: fin.normalizedDigest,
      targetPlan,
      targetGoal,
      targetRecipients,
      acceptedGroups: targetRecipients.filter((r) => r.accepted).map((r) => r.group),
      declinedGroups: targetRecipients.filter((r) => !r.accepted).map((r) => r.group),
      preTargetNormalizedDigest,
      postTargetMemory,
    },
  };
}

function runDeployment(seed: number, side: ArmyId, targetTick: number | null) {
  const game = loadGame(RUNNER_BOARD);
  assert(game?.mission?.engine === 'command-v1');
  game.seed = seed;
  game.mission.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];

  const live = new BattleSimulation(game, false);
  const limit = game.mission.seconds * 20;
  let preTargetNormalizedDigest: string | null = null;

  while (live.winnerArmyId === -1 && live.tick < limit) {
    if (targetTick !== null && live.tick === targetTick - 1) {
      preTargetNormalizedDigest = normalizedSnapshotDigest(live, side).normalizedDigest;
    }
    live.step();
  }
  assert(live.winnerArmyId >= 0 && live.mission!.current.score.reason, 'No official finish');
  const fin = normalizedSnapshotDigest(live, side);
  if (fin.fingerprint !== '') {
    assert.notEqual(fin.fingerprint, 'offline');
  }
  return {
    finalNormalizedDigest: fin.normalizedDigest,
    preTargetNormalizedDigest,
  };
}

/** Run the full verification & runner-up counterfactual for a single Salt Plain seed-seat. */
export function evaluateRunnerSeat(seed: number, side: ArmyId, explicitTick?: number): SeatRunnerResult {
  assert(
    Number.isSafeInteger(seed) &&
      (seed === CONTROL_SEED || (seed >= STUDY_FIRST_SEED && seed < STUDY_FIRST_SEED + STUDY_SEED_COUNT)),
  );
  assert(side === 0 || side === 1);
  const greedyRun = replayWithSampler(seed, side, explicitTick === undefined, explicitTick ?? null);
  const targetTick = greedyRun.capture?.tick ?? null;
  const dep = runDeployment(seed, side, targetTick);
  const dupRun = replayWithSampler(seed, side, false, targetTick);

  const deploymentMatchesGreedy = greedyRun.outcome.normalizedDigest === dep.finalNormalizedDigest;
  const duplicateMatchesGreedy = dupRun.outcome.digest === greedyRun.outcome.digest;

  if (targetTick === null || !greedyRun.capture) {
    return {
      seed,
      side,
      hasChoice: false,
      targetTick: null,
      optionCount: 0,
      top1: null,
      top2: null,
      logitGap: null,
      isTie: false,
      deploymentMatchesGreedy,
      duplicateMatchesGreedy,
      prefixInputsMatched: true,
      gruTransitionPreserved: true,
      inspectorRecipientsMatched: true,
      sameAcceptedRecipients: true,
      top1ZeroAccepted: false,
      top2ZeroAccepted: false,
      top1HadDeclined: false,
      top2HadDeclined: false,
      greedy: greedyRun.outcome,
      runnerUp: null,
      pointsChanged: false,
      pointDiffDelta: 0,
      winnerChanged: false,
      winnerDirection: 'none',
    };
  }

  const ranked = rankLogits(greedyRun.capture.plans, greedyRun.capture.logits);
  assert(ranked.length >= 2, 'Expected at least 2 options at scored review');
  const top1 = ranked[0];
  const top2 = ranked[1];
  assert(top1.plan !== 'keep', `Expected non-keep top1 at tick ${targetTick}`);

  const runnerRun = replayWithSampler(seed, side, false, targetTick, top2.index);
  assert(runnerRun.capture, 'Expected capture on runner-up replay');

  const prefixInputsMatched =
    dep.preTargetNormalizedDigest !== null &&
    greedyRun.outcome.preTargetNormalizedDigest === dep.preTargetNormalizedDigest &&
    runnerRun.outcome.preTargetNormalizedDigest === dep.preTargetNormalizedDigest &&
    digestState(greedyRun.capture.obs) === digestState(runnerRun.capture.obs) &&
    digestState(greedyRun.capture.previous) === digestState(runnerRun.capture.previous) &&
    digestState(greedyRun.capture.plans) === digestState(runnerRun.capture.plans);

  const gruTransitionPreserved =
    digestState(greedyRun.outcome.postTargetMemory) === digestState(greedyRun.capture.memory) &&
    digestState(runnerRun.outcome.postTargetMemory) === digestState(greedyRun.capture.memory);

  const insp = inspectReview(RUNNER_BOARD, seed, side, targetTick);
  assert.equal(insp.kind, 'choice');
  const inspTop1 = insp.options.find((o) => o.index === top1.index)!;
  const inspTop2 = insp.options.find((o) => o.index === top2.index)!;
  const inspectorRecipientsMatched =
    digestState(greedyRun.outcome.targetRecipients) === digestState(inspTop1.recipients) &&
    digestState(runnerRun.outcome.targetRecipients) === digestState(inspTop2.recipients);

  const gPts = greedyRun.outcome.points;
  const rPts = runnerRun.outcome.points;
  const gDiff = gPts ? gPts[side] - gPts[1 - side] : 0;
  const rDiff = rPts ? rPts[side] - rPts[1 - side] : 0;
  const pointsChanged = Boolean(gPts && rPts && (gPts[0] !== rPts[0] || gPts[1] !== rPts[1]));
  const winnerChanged = greedyRun.outcome.winner !== runnerRun.outcome.winner;

  let winnerDirection: SeatRunnerResult['winnerDirection'] = 'none';
  if (winnerChanged) {
    const score = (winner: number) => (winner === 2 ? 0.5 : winner === side ? 1 : 0);
    winnerDirection = score(runnerRun.outcome.winner) > score(greedyRun.outcome.winner) ? 'helped' : 'hurt';
  }

  return {
    seed,
    side,
    hasChoice: true,
    targetTick,
    optionCount: ranked.length,
    top1,
    top2,
    logitGap: top1.logit - top2.logit,
    isTie: top1.logit === top2.logit,
    deploymentMatchesGreedy,
    duplicateMatchesGreedy,
    prefixInputsMatched,
    gruTransitionPreserved,
    inspectorRecipientsMatched,
    sameAcceptedRecipients:
      digestState(greedyRun.outcome.acceptedGroups) === digestState(runnerRun.outcome.acceptedGroups),
    top1ZeroAccepted: greedyRun.outcome.acceptedGroups.length === 0,
    top2ZeroAccepted: runnerRun.outcome.acceptedGroups.length === 0,
    top1HadDeclined: greedyRun.outcome.declinedGroups.length > 0,
    top2HadDeclined: runnerRun.outcome.declinedGroups.length > 0,
    greedy: greedyRun.outcome,
    runnerUp: runnerRun.outcome,
    pointsChanged,
    pointDiffDelta: Number((rDiff - gDiff).toFixed(1)),
    winnerChanged,
    winnerDirection,
  };
}

/** Verify the 15200030 side 0 tick 1220 control, including the zero-accepted option (index 2). */
export function runControl15200030() {
  const seat = evaluateRunnerSeat(CONTROL_SEED, 0, 1220);
  const zeroOptionReplay = replayWithSampler(CONTROL_SEED, 0, false, seat.targetTick, 2);
  const insp = inspectReview(RUNNER_BOARD, CONTROL_SEED, 0, seat.targetTick!);
  assert.equal(insp.kind, 'choice');
  const inspOpt2 = insp.options.find((o) => o.index === 2)!;
  return {
    seat,
    zeroOptionIndex: 2,
    zeroOptionAccepted: zeroOptionReplay.outcome.acceptedGroups,
    zeroOptionDeclined: zeroOptionReplay.outcome.declinedGroups,
    zeroOptionMatchesInspector:
      digestState(zeroOptionReplay.outcome.targetRecipients) === digestState(inspOpt2.recipients),
  };
}

function summarizeGaps(gaps: number[]) {
  if (gaps.length === 0) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const mean = sorted.reduce((s, x) => s + x, 0) / sorted.length;
  return {
    count: sorted.length,
    min: Number(sorted[0].toFixed(6)),
    median: Number(median.toFixed(6)),
    mean: Number(mean.toFixed(6)),
    max: Number(sorted[sorted.length - 1].toFixed(6)),
  };
}

export function runRunnerStudy(firstSeed = STUDY_FIRST_SEED, count = STUDY_SEED_COUNT) {
  assert(
    Number.isSafeInteger(firstSeed) &&
      Number.isSafeInteger(count) &&
      count > 0 &&
      firstSeed >= STUDY_FIRST_SEED &&
      firstSeed + count <= STUDY_FIRST_SEED + STUDY_SEED_COUNT,
    'Seeds outside dev split',
  );
  const results: SeatRunnerResult[] = [];
  for (let i = 0; i < count; i++) {
    const seed = firstSeed + i;
    for (const side of [0, 1] as const) {
      results.push(evaluateRunnerSeat(seed, side));
    }
  }

  return summarizeRunner(results, firstSeed, count);
}

export function summarizeRunner(results: SeatRunnerResult[], firstSeed: number, count: number) {
  const withChoice = results.filter((r) => r.hasChoice);
  const noChoice = results.filter((r) => !r.hasChoice);
  const flipped = withChoice.filter((r) => r.winnerChanged);
  const nonFlipped = withChoice.filter((r) => !r.winnerChanged);

  const greedyWins = results.filter((r) => r.greedy.winner === r.side).length;
  const greedyDraws = results.filter((r) => r.greedy.winner === 2).length;
  const runnerWins = results.filter((r) => (r.runnerUp ?? r.greedy).winner === r.side).length;
  const runnerDraws = results.filter((r) => (r.runnerUp ?? r.greedy).winner === 2).length;

  return {
    boardId: RUNNER_BOARD,
    firstSeed,
    seedCount: count,
    totalSeats: results.length,
    allDeploymentMatched: results.every((r) => r.deploymentMatchesGreedy),
    allDuplicatesMatched: results.every((r) => r.duplicateMatchesGreedy),
    allPrefixInputsMatched: results.every((r) => r.prefixInputsMatched),
    allGruPreserved: results.every((r) => r.gruTransitionPreserved),
    allInspectorMatched: results.every((r) => r.inspectorRecipientsMatched),
    withChoiceCount: withChoice.length,
    noChoiceCount: noChoice.length,
    tieCount: withChoice.filter((r) => r.isTie).length,
    sameAcceptedRecipientsCount: withChoice.filter((r) => r.sameAcceptedRecipients).length,
    changedRecipientsCount: withChoice.filter((r) => !r.sameAcceptedRecipients).length,
    top1ZeroAcceptedCount: withChoice.filter((r) => r.top1ZeroAccepted).length,
    top2ZeroAcceptedCount: withChoice.filter((r) => r.top2ZeroAccepted).length,
    top1HadDeclinedCount: withChoice.filter((r) => r.top1HadDeclined).length,
    top2HadDeclinedCount: withChoice.filter((r) => r.top2HadDeclined).length,
    pointsChangedCount: withChoice.filter((r) => r.pointsChanged).length,
    winnerChangedCount: flipped.length,
    helpedCount: flipped.filter((r) => r.winnerDirection === 'helped').length,
    hurtCount: flipped.filter((r) => r.winnerDirection === 'hurt').length,
    greedyWins,
    greedyDraws,
    greedyLosses: results.length - greedyWins - greedyDraws,
    runnerWins,
    runnerDraws,
    runnerLosses: results.length - runnerWins - runnerDraws,
    logitGapsAll: summarizeGaps(withChoice.map((r) => r.logitGap!)),
    logitGapsWinnerFlipped: summarizeGaps(flipped.map((r) => r.logitGap!)),
    logitGapsNoWinnerFlip: summarizeGaps(nonFlipped.map((r) => r.logitGap!)),
    results,
  };
}
