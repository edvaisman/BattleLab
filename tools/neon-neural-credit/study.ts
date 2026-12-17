/**
 * PR #104 — Four-Condition Matched Opening × Follow-Up Credit Assignment Study.
 *
 * Isolates opening reserve release vs frozen neural policy follow-up on the
 * unmodified Fair opponent across both seats, computing the exact same first
 * recurrent transition in all four arms:
 *   - keep_keep      : keep at tick 20, keep on all follow-up reviews
 *   - keep_policy    : keep at tick 20, frozen policy on follow-up reviews
 *   - release_keep   : legal opening reserve release at tick 20, keep on follow-up reviews
 *   - release_policy : legal opening reserve release at tick 20, frozen policy on follow-up reviews
 *
 * Diagnostic-only: never modifies production simulation files or frozen weights.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, zoneQuorum } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { GENERAL_INITIAL_REVIEW } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { greedy, parseModel, type Sampler } from '../../packages/simulation-core/src/v3/neural/network.js';
import { digestState } from '../../packages/simulation-core/src/digest.js';
import shipped from '../../packages/simulation-core/src/v3/neural/weights.json';

const model = parseModel(shipped);
const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export const CREDIT_ARMS = ['keep_keep', 'keep_policy', 'release_keep', 'release_policy'] as const;
export type CreditArm = (typeof CREDIT_ARMS)[number];

export interface AcceptedOrderRecord {
  tick: number;
  groupId: string;
  task: string;
  post: number;
  x: number;
  z: number;
  partner: string;
}

export interface CreditMatchResult {
  boardId: string;
  seed: number;
  seat: ArmyId;
  arm: CreditArm;
  winner: number;
  outcome: 'win' | 'draw' | 'loss' | 'unfinished';
  points: [number, number] | null;
  ownPoints: number;
  otherPoints: number;
  margin: number;
  endTick: number;
  reason: string;
  digest: string;
  comparisonDigest: string;
  firstMemoryDigest: string;
  openingPlan: string;
  openingReleaseAvailable: boolean;
  policyPreferredOpening: string;
  reviews: number;
  policyChoices: number;
  accepted: number;
  newOrders: number;
  arrived: number;
  scoring: number;
  acceptedOrders: AcceptedOrderRecord[];
}

export interface FirstDiffOrder {
  tick: number;
  baselineOrder: AcceptedOrderRecord | null;
  candidateOrder: AcceptedOrderRecord | null;
}

export interface SeedSeatComparison {
  boardId: string;
  seed: number;
  seat: ArmyId;
  openingReleaseAvailable: boolean;
  firstMemoryMatchedAllArms: boolean;
  naturalTwin: CreditArm | null;
  naturalDigest: string | null;
  arms: Record<CreditArm, CreditMatchResult>;
  firstDiffReleasePolicyVsReleaseKeep: FirstDiffOrder | null;
  firstDiffKeepPolicyVsKeepKeep: FirstDiffOrder | null;
  winnerChangedReleasePolicyVsReleaseKeep: boolean;
  winnerChangedKeepPolicyVsKeepKeep: boolean;
  winnerChangedReleaseKeepVsKeepKeep: boolean;
  followUpMarginDeltaAfterRelease: number;
  followUpMarginDeltaAfterKeep: number;
  interactionMargin: number;
  followUpWinDeltaAfterRelease: number;
  followUpWinDeltaAfterKeep: number;
  interactionWin: number;
}

export function getCreditWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

function makeCreditSampler(
  seat: ArmyId,
  arm: CreditArm,
  meta: {
    firstMemoryDigest: string;
    openingReleaseAvailable: boolean;
    policyPreferredOpening: string;
  },
): Sampler {
  const openingRelease = arm.startsWith('release_');
  const followUpPolicy = arm.endsWith('_policy');

  return (side, tick, obs, previous, ids) => {
    const g = greedy(model, obs, previous);
    if (side !== seat) return g;

    const keepIdx = ids.indexOf('keep');
    assert(keepIdx >= 0, 'keep plan must exist');

    if (tick === GENERAL_INITIAL_REVIEW) {
      meta.firstMemoryDigest = digestState(g.memory);
      meta.policyPreferredOpening = ids[g.index] ?? 'keep';
      const relIdx = ids.indexOf('reinforce');
      meta.openingReleaseAvailable = relIdx >= 0;
      const index = openingRelease && relIdx >= 0 ? relIdx : keepIdx;
      return { index, memory: g.memory, logits: g.logits };
    }

    const index = followUpPolicy ? g.index : keepIdx;
    return { index, memory: g.memory, logits: g.logits };
  };
}

export function runCreditMatch(
  boardId: string,
  seed: number,
  seat: ArmyId,
  arm: CreditArm,
  maxTicks?: number,
  deployed = false,
): CreditMatchResult {
  assert(Number.isSafeInteger(seed) && seed >= 15000000 && seed < 16000000, 'Expected development seed');
  assert(maxTicks === undefined || (Number.isSafeInteger(maxTicks) && maxTicks >= GENERAL_INITIAL_REVIEW));
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Unknown command-v1 board: ${boardId}`);
  game.seed = seed;
  game.mission.generals = seat === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];

  const meta = {
    firstMemoryDigest: '',
    openingReleaseAvailable: false,
    policyPreferredOpening: 'none',
  };
  const w = new BattleSimulation(
    game,
    false,
    undefined,
    deployed ? undefined : makeCreditSampler(seat, arm, meta),
  );
  const state = w.mission!.current;
  const score = state.score;

  let reviews = 0;
  let policyChoices = 0;
  let accepted = 0;
  let newOrders = 0;
  let arrived = 0;
  let scoring = 0;
  let openingPlan = 'none';
  const acceptedOrders: AcceptedOrderRecord[] = [];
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

  const limit =
    maxTicks !== undefined ? Math.min(maxTicks, game.mission.seconds * 20) : game.mission.seconds * 20;
  while (w.winnerArmyId === -1 && w.tick < limit) {
    w.step();
    const record = state.generalDecision?.sides[seat];
    if (record?.lastReviewTick === w.tick) {
      assert(!record.neuralFallback, 'Unexpected neural fallback');
      reviews++;
      if (record.neuralProposal) policyChoices++;
      if (reviews === 1) {
        openingPlan = record.planId;
        if (deployed && record.neuralMemory) meta.firstMemoryDigest = digestState(record.neuralMemory);
      }
      for (const order of record.recipients) {
        if (!order.accepted) continue;
        accepted++;
        acceptedOrders.push({
          tick: w.tick,
          groupId: order.groupId,
          task: order.task,
          post: order.post,
          x: state.groups[order.groupIndex].goalX,
          z: state.groups[order.groupIndex].goalZ,
          partner: w.formations[state.groups[order.groupIndex].field!.order.partner]?.id ?? '',
        });
        if (!score.controlTicks || (order.task !== 'secure' && order.task !== 'relieve')) continue;
        const idx = order.groupIndex;
        if (state.groups[idx].field!.inside) continue;
        newOrders++;
        pending.set(idx, {
          tick: w.tick,
          post: order.post,
          present: 0,
          leading: 0,
          arrived: false,
        });
      }
    }

    // Same 20-tick uninterrupted presence criterion as tools/neural/match.ts and v3:contest:check.
    for (const [idx, job] of pending) {
      const f = w.formations[idx];
      const g = state.groups[idx];
      if (
        f.isRouting ||
        !f.aliveCount ||
        g.post !== job.post ||
        g.assignedAt !== job.tick ||
        g.lock ||
        (g.rally && g.rally.phase !== 'none')
      ) {
        pending.delete(idx);
        continue;
      }
      if (job.tick === w.tick) continue;
      const here = g.field!.inside >= Math.min(zoneQuorum(score), Math.ceil(f.initialCount / 5));
      job.present = here ? job.present + 1 : 0;
      job.leading = here && score.zones[job.post].leader === f.armyId ? job.leading + 1 : 0;
      if (!job.arrived && job.present >= 20) {
        arrived++;
        job.arrived = true;
      }
      if (job.leading >= 20) {
        scoring++;
        pending.delete(idx);
      }
    }
  }

  if (maxTicks === undefined) assert(w.winnerArmyId >= 0 && score.reason, 'No official result by deadline');
  const pts = score.controlTicks ? (controlPoints(score.controlTicks) as [number, number]) : null;
  const ownPoints = pts ? pts[seat] : w.winnerArmyId === seat ? 1 : 0;
  const otherPoints = pts ? pts[1 - seat] : w.winnerArmyId === 1 - seat ? 1 : 0;
  // Fingerprints separate offline sampling from shipped saves. Normalize only
  // that tag in a copy so the deployed comparison includes the entire snapshot.
  const snapshot = w.captureSnapshot();
  const controller = snapshot.mission!.generalDecision!.sides[seat];
  assert.equal(controller.neuralFingerprint === 'offline', !deployed);
  if (deployed) assert(controller.neuralFingerprint && !controller.neuralFallback);
  delete controller.neuralFingerprint;
  const comparisonDigest = digestState({
    snapshot,
    scenario: w.scenario,
    formations: w.formations,
  });
  const outcome: CreditMatchResult['outcome'] =
    w.winnerArmyId < 0
      ? 'unfinished'
      : w.winnerArmyId === seat
        ? 'win'
        : w.winnerArmyId === 1 - seat
          ? 'loss'
          : 'draw';

  return {
    boardId,
    seed,
    seat,
    arm,
    winner: w.winnerArmyId,
    outcome,
    points: pts,
    ownPoints,
    otherPoints,
    margin: ownPoints - otherPoints,
    endTick: w.tick,
    reason: score.reason || 'truncated',
    digest: w.getStateDigest(),
    comparisonDigest,
    firstMemoryDigest: meta.firstMemoryDigest,
    openingPlan,
    openingReleaseAvailable: meta.openingReleaseAvailable,
    policyPreferredOpening: meta.policyPreferredOpening,
    reviews,
    policyChoices,
    accepted,
    newOrders,
    arrived,
    scoring,
    acceptedOrders,
  };
}

function findFirstDifferentOrder(
  base: AcceptedOrderRecord[],
  cand: AcceptedOrderRecord[],
): FirstDiffOrder | null {
  const n = Math.max(base.length, cand.length);
  for (let i = 0; i < n; i++) {
    const a = base[i] ?? null;
    const b = cand[i] ?? null;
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
      return {
        tick: Math.min(a?.tick ?? Infinity, b?.tick ?? Infinity),
        baselineOrder: a,
        candidateOrder: b,
      };
    }
  }
  return null;
}

export function compareSeedSeat(
  boardId: string,
  seed: number,
  seat: ArmyId,
  maxTicks?: number,
): SeedSeatComparison {
  const arms = {} as Record<CreditArm, CreditMatchResult>;
  for (const arm of CREDIT_ARMS) {
    arms[arm] = runCreditMatch(boardId, seed, seat, arm, maxTicks);
  }

  const mem0 = arms.keep_keep.firstMemoryDigest;
  const firstMemoryMatchedAllArms = CREDIT_ARMS.every(
    (arm) => arms[arm].firstMemoryDigest === mem0 && mem0.length > 0,
  );
  // A separate, non-sampled runtime should follow the matching intervention
  // throughout play. A third opening would have no matching arm here.
  const preferred = arms.keep_keep.policyPreferredOpening;
  const naturalTwin =
    preferred === 'reinforce' ? 'release_policy' : preferred === 'keep' ? 'keep_policy' : null;
  let naturalDigest: string | null = null;
  if (naturalTwin) {
    const natural = runCreditMatch(boardId, seed, seat, naturalTwin, maxTicks, true);
    const twin = arms[naturalTwin];
    assert.equal(natural.comparisonDigest, twin.comparisonDigest, 'Deployed state diverged from forced twin');
    assert.equal(natural.firstMemoryDigest, mem0);
    assert.deepEqual(natural.acceptedOrders, twin.acceptedOrders);
    naturalDigest = natural.digest;
  }
  const winNum = (arm: CreditArm) =>
    arms[arm].outcome === 'win' ? 1 : arms[arm].outcome === 'draw' ? 0.5 : 0;

  const followUpMarginDeltaAfterRelease = arms.release_policy.margin - arms.release_keep.margin;
  const followUpMarginDeltaAfterKeep = arms.keep_policy.margin - arms.keep_keep.margin;
  const followUpWinDeltaAfterRelease = winNum('release_policy') - winNum('release_keep');
  const followUpWinDeltaAfterKeep = winNum('keep_policy') - winNum('keep_keep');

  return {
    boardId,
    seed,
    seat,
    openingReleaseAvailable: arms.release_keep.openingReleaseAvailable,
    firstMemoryMatchedAllArms,
    naturalTwin,
    naturalDigest,
    arms,
    firstDiffReleasePolicyVsReleaseKeep: findFirstDifferentOrder(
      arms.release_keep.acceptedOrders,
      arms.release_policy.acceptedOrders,
    ),
    firstDiffKeepPolicyVsKeepKeep: findFirstDifferentOrder(
      arms.keep_keep.acceptedOrders,
      arms.keep_policy.acceptedOrders,
    ),
    winnerChangedReleasePolicyVsReleaseKeep: arms.release_policy.winner !== arms.release_keep.winner,
    winnerChangedKeepPolicyVsKeepKeep: arms.keep_policy.winner !== arms.keep_keep.winner,
    winnerChangedReleaseKeepVsKeepKeep: arms.release_keep.winner !== arms.keep_keep.winner,
    followUpMarginDeltaAfterRelease,
    followUpMarginDeltaAfterKeep,
    interactionMargin: followUpMarginDeltaAfterRelease - followUpMarginDeltaAfterKeep,
    followUpWinDeltaAfterRelease,
    followUpWinDeltaAfterKeep,
    interactionWin: followUpWinDeltaAfterRelease - followUpWinDeltaAfterKeep,
  };
}

export interface LockRegressionResult {
  boardId: string;
  seed: number;
  seat: ArmyId;
  arm: CreditArm;
  lockedGroupId: string;
  lockedGroupNeverAccepted: boolean;
  lockRemainedIntact: boolean;
  reviewsObserved: number;
}

export function runLockRegression(boardId = 'v3_district', seed = 15100000): LockRegressionResult[] {
  const results: LockRegressionResult[] = [];
  for (const seat of [0, 1] as const) {
    for (const arm of ['release_keep', 'release_policy'] as const) {
      const game = loadGame(boardId)!;
      game.seed = seed;
      game.mission!.generals = seat === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
      const meta = {
        firstMemoryDigest: '',
        openingReleaseAvailable: false,
        policyPreferredOpening: 'none',
      };
      const w = new BattleSimulation(game, false, undefined, makeCreditSampler(seat, arm, meta));
      const state = w.mission!.current;
      // Pick a reserve formation (heldBack = !released) on this seat and player-lock it before tick 20.
      const reserve = w.formations.find((f) => f.armyId === seat && !state.groups[f.index].released);
      assert(reserve, `No reserve formation found for seat ${seat} on ${boardId}`);
      const queued = w.mission!.queue(w, reserve.index, 'hold');
      assert.equal(queued, true, `Failed to queue hold lock on ${reserve.id}`);

      let lockedGroupNeverAccepted = true;
      let lockRemainedIntact = true;
      let reviewsObserved = 0;

      while (w.tick < 500 && w.winnerArmyId === -1) {
        w.step();
        if (w.tick >= 1 && state.groups[reserve.index].lock !== 'hold') {
          lockRemainedIntact = false;
        }
        const rec = state.generalDecision?.sides[seat];
        if (rec?.lastReviewTick === w.tick) {
          reviewsObserved++;
          if (rec.recipients.some((r) => r.accepted && r.groupId === reserve.id)) {
            lockedGroupNeverAccepted = false;
          }
        }
      }

      results.push({
        boardId,
        seed,
        seat,
        arm,
        lockedGroupId: reserve.id,
        lockedGroupNeverAccepted,
        lockRemainedIntact,
        reviewsObserved,
      });
    }
  }
  return results;
}

export interface NullControlResult {
  boardId: string;
  seed: number;
  seat: ArmyId;
  openingReleaseAvailable: boolean;
  firstMemoryMatchedAllArms: boolean;
  keepArmsBitwiseIdentical: boolean;
  policyArmsBitwiseIdentical: boolean;
}

export function runNullInterventionControl(seeds = [15100000, 15100001]): NullControlResult[] {
  const out: NullControlResult[] = [];
  for (const seed of seeds) {
    for (const seat of [0, 1] as const) {
      const cmp = compareSeedSeat('neon_salt_plain_standard', seed, seat);
      out.push({
        boardId: 'neon_salt_plain_standard',
        seed,
        seat,
        openingReleaseAvailable: cmp.openingReleaseAvailable,
        firstMemoryMatchedAllArms: cmp.firstMemoryMatchedAllArms,
        keepArmsBitwiseIdentical:
          cmp.arms.keep_keep.digest === cmp.arms.release_keep.digest &&
          digestState(cmp.arms.keep_keep.acceptedOrders) ===
            digestState(cmp.arms.release_keep.acceptedOrders),
        policyArmsBitwiseIdentical:
          cmp.arms.keep_policy.digest === cmp.arms.release_policy.digest &&
          digestState(cmp.arms.keep_policy.acceptedOrders) ===
            digestState(cmp.arms.release_policy.acceptedOrders),
      });
    }
  }
  return out;
}

export function summarizeComparisons(comparisons: SeedSeatComparison[]) {
  const byArm = {} as Record<
    CreditArm,
    {
      wins: number;
      draws: number;
      losses: number;
      winRate: number;
      meanOwnPoints: number;
      meanOtherPoints: number;
      meanMargin: number;
      meanArrived: number;
      meanScoring: number;
      meanAccepted: number;
      bySeat: Record<
        0 | 1,
        {
          wins: number;
          draws: number;
          losses: number;
          meanMargin: number;
          meanArrived: number;
          meanScoring: number;
        }
      >;
    }
  >;

  assert(
    comparisons.length > 0 && comparisons.every((c) => CREDIT_ARMS.every((arm) => c.arms[arm].winner >= 0)),
    'Only complete games can be summarized',
  );
  const n = comparisons.length;
  for (const arm of CREDIT_ARMS) {
    const rows = comparisons.map((c) => c.arms[arm]);
    const wins = rows.filter((r) => r.outcome === 'win').length;
    const draws = rows.filter((r) => r.outcome === 'draw').length;
    const losses = rows.filter((r) => r.outcome === 'loss').length;
    const seatSummary = (seat: 0 | 1) => {
      const sRows = rows.filter((r) => r.seat === seat);
      const sn = Math.max(1, sRows.length);
      return {
        wins: sRows.filter((r) => r.outcome === 'win').length,
        draws: sRows.filter((r) => r.outcome === 'draw').length,
        losses: sRows.filter((r) => r.outcome === 'loss').length,
        meanMargin: Number((sRows.reduce((s, r) => s + r.margin, 0) / sn).toFixed(2)),
        meanArrived: Number((sRows.reduce((s, r) => s + r.arrived, 0) / sn).toFixed(2)),
        meanScoring: Number((sRows.reduce((s, r) => s + r.scoring, 0) / sn).toFixed(2)),
      };
    };
    byArm[arm] = {
      wins,
      draws,
      losses,
      winRate: Number(((wins + 0.5 * draws) / n).toFixed(4)),
      meanOwnPoints: Number((rows.reduce((s, r) => s + r.ownPoints, 0) / n).toFixed(2)),
      meanOtherPoints: Number((rows.reduce((s, r) => s + r.otherPoints, 0) / n).toFixed(2)),
      meanMargin: Number((rows.reduce((s, r) => s + r.margin, 0) / n).toFixed(2)),
      meanArrived: Number((rows.reduce((s, r) => s + r.arrived, 0) / n).toFixed(2)),
      meanScoring: Number((rows.reduce((s, r) => s + r.scoring, 0) / n).toFixed(2)),
      meanAccepted: Number((rows.reduce((s, r) => s + r.accepted, 0) / n).toFixed(2)),
      bySeat: { 0: seatSummary(0), 1: seatSummary(1) },
    };
  }

  // Average the seat-level contrasts before any display rounding.
  const mean = (f: (c: SeedSeatComparison) => number, precision = 2) =>
    Number((comparisons.reduce((sum, c) => sum + f(c), 0) / n).toFixed(precision));
  const openingEffectMargin = mean(
    ({ arms: a }) =>
      (a.release_keep.margin - a.keep_keep.margin + (a.release_policy.margin - a.keep_policy.margin)) / 2,
  );
  const followUpEffectMargin = mean(
    (c) => (c.followUpMarginDeltaAfterKeep + c.followUpMarginDeltaAfterRelease) / 2,
  );
  const interactionMargin = mean((c) => c.interactionMargin);
  const interactionWinRate = mean((c) => c.interactionWin, 4);

  const changedWinners = comparisons
    .filter(
      (c) =>
        c.winnerChangedReleasePolicyVsReleaseKeep ||
        c.winnerChangedKeepPolicyVsKeepKeep ||
        c.winnerChangedReleaseKeepVsKeepKeep,
    )
    .map((c) => ({
      seed: c.seed,
      seat: c.seat,
      outcomes: {
        keep_keep: c.arms.keep_keep.outcome,
        keep_policy: c.arms.keep_policy.outcome,
        release_keep: c.arms.release_keep.outcome,
        release_policy: c.arms.release_policy.outcome,
      },
      margins: {
        keep_keep: c.arms.keep_keep.margin,
        keep_policy: c.arms.keep_policy.margin,
        release_keep: c.arms.release_keep.margin,
        release_policy: c.arms.release_policy.margin,
      },
      firstDiffReleasePolicyVsReleaseKeep: c.firstDiffReleasePolicyVsReleaseKeep,
    }));

  // Falsifying seeds: cases where frozen policy follow-up after release lost a match
  // that release_keep won, or reduced margin relative to release_keep.
  const falsifyingSeeds = comparisons
    .filter(
      (c) =>
        (c.arms.release_keep.outcome === 'win' && c.arms.release_policy.outcome !== 'win') ||
        c.followUpMarginDeltaAfterRelease < 0,
    )
    .map((c) => ({
      seed: c.seed,
      seat: c.seat,
      releaseKeepOutcome: c.arms.release_keep.outcome,
      releasePolicyOutcome: c.arms.release_policy.outcome,
      releaseKeepMargin: c.arms.release_keep.margin,
      releasePolicyMargin: c.arms.release_policy.margin,
      marginDelta: c.followUpMarginDeltaAfterRelease,
      firstDiffOrder: c.firstDiffReleasePolicyVsReleaseKeep,
    }));

  return {
    totalSeedSeats: comparisons.length,
    allFirstMemoryMatched: comparisons.every((c) => c.firstMemoryMatchedAllArms),
    byArm,
    factorial: {
      openingEffectMargin,
      followUpEffectMargin,
      interactionMargin,
      interactionWinRate,
      followUpGivenKeepMargin: mean((c) => c.followUpMarginDeltaAfterKeep),
      followUpGivenReleaseMargin: mean((c) => c.followUpMarginDeltaAfterRelease),
      followUpGivenKeepWinRate: mean((c) => c.followUpWinDeltaAfterKeep, 4),
      followUpGivenReleaseWinRate: mean((c) => c.followUpWinDeltaAfterRelease, 4),
    },
    changedWinners,
    falsifyingSeeds,
  };
}
