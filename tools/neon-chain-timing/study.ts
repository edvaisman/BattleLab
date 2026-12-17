import { BattleSimulation } from '@battlelab/simulation-core';
import { UNIT_CATALOG, type ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { DirectivePlan, TacticPlan } from '../../packages/simulation-core/src/v3/chain/types.js';
import { controlWindow, inZone } from '../../packages/simulation-core/src/v3/objective.js';

export const TIMING_BOARDS = [
  'v3_district',
  'neon_lantern_relay',
  'neon_north_market_peer_40v40',
  'neon_four_bells_standard',
] as const;

export type TimingBoardId = (typeof TIMING_BOARDS)[number];

export const TIMING_SEEDS = [17600000, 17600001, 17600002, 17600003] as const;
export const TIMING_SEATS: readonly ArmyId[] = [0, 1];
export const TICKS_PER_SECOND = 20;
export const STAY_THRESHOLD_TICKS = 20;

export type OrderCategory = 'already_there' | 'ordinary' | 'transfer';
export type TerminationReason =
  | 'replaced'
  | 'transferred'
  | 'withdrawn'
  | 'interrupted'
  | 'match_end';

export interface PreDecisionUnitInput {
  x: number;
  z: number;
  pace: number; // meters per second
  energy: number; // 0..1
  stress: number; // 0..1
  cohesion: number; // 0..1
  stalled: boolean;
  traffic: boolean;
  alreadyInsideTarget: boolean;
}

export interface TargetZoneInput {
  x: number;
  z: number;
  radius: number;
  goalX: number;
  goalZ: number;
}

export interface TimingEstimate {
  /** Euclidean distance from unit centroid to target zone center (meters). */
  centerDistanceM: number;
  /** Straight-line distance from unit centroid to target zone edge (meters). */
  edgeDistanceM: number;
  /** Straight-line distance from unit centroid to assigned goal spot (meters). */
  goalDistanceM: number;
  /** Unit nominal pace (meters/second) and pace per tick (meters/tick). */
  paceMps: number;
  pacePerTick: number;
  /**
   * Genuine straight-line lower bound in ticks for the unit centroid to reach
   * the objective zone edge at full nominal pace (0 if already inside).
   * Note: leading individual soldiers can cross slightly before the centroid.
   */
  lowerBoundEdgeTicks: number;
  /** Optimistic travel heuristic: straight-line to assigned spot at full nominal pace. */
  optimisticGoalTicks: number;
  /**
   * Readiness-adjusted pre-decision heuristic (strictly public friendly state:
   * stamina, stress, cohesion, stall/crowd flags) to reach zone edge.
   */
  readinessFactor: number;
  readinessAdjustedEdgeTicks: number;
  readinessAdjustedGoalTicks: number;
}

export interface ScreenDecision {
  /** Predicted reachable within window (arrival only). */
  arrivalReachable: boolean;
  /** Predicted reachable with >= 20 ticks to stay inside within window. */
  stay20Reachable: boolean;
  /** Slack = windowTicks - estimateTicks (negative means predicted too late). */
  arrivalSlackTicks: number;
  stay20SlackTicks: number;
}

export interface PublicScoreWindow {
  remainingClockTicks: number;
  requiredTicks: number;
  ownControlTicks: number;
  rivalControlTicks: number;
  ownClaims: number;
  rivalClaims: number;
  zoneCount: number;
  /** Public controlWindow from objective.ts (incorporates score gap & rival rate). */
  publicScoreGapWindowTicks: number;
  /** Minimum ticks until either side could hit control-target at max possible zone claims. */
  maxRateMinTargetTicks: number;
  /** Projected ticks until own side hits control-target at current own claims (null if ownClaims === 0). */
  ownCurrentRateTicks: number | null;
  /** Projected ticks until rival hits control-target at current rival claims (null if rivalClaims === 0). */
  rivalCurrentRateTicks: number | null;
  /** Symmetric public score-gap window: min(remainingClock, ownCurrentRate, rivalCurrentRate). */
  bothSidesCurrentRateTicks: number;
}

export interface TrackedObjectiveOrder {
  board: string;
  seed: number;
  seat: ArmyId;
  orderSeq: number;
  issueTick: number;
  groupIndex: number;
  groupId: string;
  role: string;
  drill: string;
  task: string;
  method: string | null;
  targetPost: number;
  category: OrderCategory;
  reason: string;
  estimate: TimingEstimate;
  scoreWindow: PublicScoreWindow;
  /** Pre-decision screens (no future leakage). */
  clockOnlyScreen: ScreenDecision;
  scoreGapScreen: ScreenDecision;
  readinessClockScreen: ScreenDecision;
  readinessScoreGapScreen: ScreenDecision;
  symmetricRateScreen: ScreenDecision;
  maxRateScreen: ScreenDecision;
  readinessMaxRateScreen: ScreenDecision;
  /** Post-hoc observed lifecycle (never used in pre-decision estimates). */
  actualRemainingTicks: number;
  matchEndTick: number;
  matchEndReason: string;
  matchWinner: number;
  terminationTick: number;
  terminationReason: TerminationReason;
  activeDurationTicks: number;
  firstInsideTick: number | null;
  firstCentroidInsideTick: number | null;
  actualArrivalTicks: number | null;
  actualCentroidArrivalTicks: number | null;
  totalInsideTicks: number;
  maxConsecutiveInsideTicks: number;
  crossedBriefly: boolean;
  stayed20Plus: boolean;
  /** Presence vs scoring/capture credit separation. */
  captureCreditTicks: number;
  earnedCaptureCredit: boolean;
  flippedZoneToOwn: boolean;
}

export interface IneligibleOrderCase {
  board: string;
  seed: number;
  seat: ArmyId;
  tick: number;
  groupIndex: number;
  groupId: string;
  role: string;
  task: string;
  post: number;
  accepted: boolean;
  ineligibleReason: 'rejected_order' | 'non_objective_post' | 'non_objective_task' | 'already_inside_target';
  reason: string;
}

export interface ScreenConfusion {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  total: number;
  precision: number;
  recall: number;
  accuracy: number;
}

export interface RunTimingSummary {
  board: string;
  seed: number;
  seat: ArmyId;
  endTick: number;
  endReason: string;
  winner: number;
  remainingAtEndTicks: number;
  endedEarly: boolean;
  totalReviews: number;
  acceptedObjectiveOrders: number;
  ineligibleCount: number;
  byCategory: Record<OrderCategory, number>;
}

export interface TimingStudyReport {
  boards: readonly string[];
  seeds: readonly number[];
  seats: readonly ArmyId[];
  runs: RunTimingSummary[];
  totals: {
    runs: number;
    endReasons: Record<string, number>;
    earlyEndings: number;
    clockExpiryEndings: number;
    acceptedObjectiveOrders: number;
    byCategory: Record<OrderCategory, number>;
    ineligibleByReason: Record<string, number>;
    outcomes: {
      arrivedAtAll: number;
      crossedBrieflyOnly: number;
      stayed20Plus: number;
      neverArrived: number;
      earnedCaptureCredit: number;
      arrivedWithoutCaptureCredit: number;
      stayed20WithoutCaptureCredit: number;
      flippedZoneToOwn: number;
    };
    byTermination: Record<TerminationReason, number>;
    /** Confusion matrices on non-already-there orders (ordinary + transfer). */
    screensOnEnRoute: {
      targetArrival: {
        clockOnlyOptimistic: ScreenConfusion;
        scoreGapOptimistic: ScreenConfusion;
        clockOnlyReadiness: ScreenConfusion;
        scoreGapReadiness: ScreenConfusion;
        symmetricRateOptimistic: ScreenConfusion;
        maxRateOptimistic: ScreenConfusion;
        maxRateReadiness: ScreenConfusion;
      };
      targetStay20: {
        clockOnlyOptimistic: ScreenConfusion;
        scoreGapOptimistic: ScreenConfusion;
        clockOnlyReadiness: ScreenConfusion;
        scoreGapReadiness: ScreenConfusion;
        symmetricRateOptimistic: ScreenConfusion;
        maxRateOptimistic: ScreenConfusion;
        maxRateReadiness: ScreenConfusion;
      };
    };
    /** Breakdown of false positives (screen predicted reachable, failed to stay 20+). */
    optimisticMissCauses: {
      clockOnlyStay20Fp: Record<string, number>;
      scoreGapStay20Fp: Record<string, number>;
    };
    /** Breakdown by category (ordinary vs transfer vs already_there). */
    categoryOutcomes: Record<
      OrderCategory,
      {
        count: number;
        arrivedAtAll: number;
        crossedBrieflyOnly: number;
        stayed20Plus: number;
        earnedCaptureCredit: number;
        medianActualArrivalTicks: number | null;
        medianLowerBoundTicks: number | null;
        medianArrivalRatio: number | null;
      }
    >;
  };
  witnesses: {
    succeedsDespitePoorEstimate: TrackedObjectiveOrder[];
    overlyOptimisticMisses: TrackedObjectiveOrder[];
    clockMissedEarlyEndingCaughtByScoreGap: TrackedObjectiveOrder[];
    presenceWithoutCaptureCredit: TrackedObjectiveOrder[];
    briefCrossingsUnder20Ticks: TrackedObjectiveOrder[];
    ineligibleExamples: IneligibleOrderCase[];
  };
  orders: TrackedObjectiveOrder[];
}

const NON_OBJECTIVE_TASKS = new Set(['rest', 'regroup', 'rally', 'withdraw']);

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function computeTimingEstimates(
  unit: PreDecisionUnitInput,
  target: TargetZoneInput,
): TimingEstimate {
  const centerDistanceM = Math.hypot(unit.x - target.x, unit.z - target.z);
  const edgeDistanceM = unit.alreadyInsideTarget
    ? 0
    : Math.max(0, centerDistanceM - target.radius);
  const goalDistanceM = Math.hypot(unit.x - target.goalX, unit.z - target.goalZ);
  const paceMps = Math.max(0.01, unit.pace);
  const pacePerTick = paceMps / TICKS_PER_SECOND;

  const lowerBoundEdgeTicks =
    edgeDistanceM <= 0 ? 0 : Math.ceil(edgeDistanceM / pacePerTick);
  const optimisticGoalTicks =
    goalDistanceM <= 0 ? 0 : Math.ceil(goalDistanceM / pacePerTick);

  const readinessFactor = clamp(
    (0.65 + 0.35 * clamp(unit.energy, 0, 1)) *
      (1 - 0.35 * clamp(unit.stress, 0, 1)) *
      (0.75 + 0.25 * clamp(unit.cohesion, 0, 1)) *
      (unit.stalled ? 0.7 : 1) *
      (unit.traffic ? 0.85 : 1),
    0.4,
    1.0,
  );
  const effectivePacePerTick = pacePerTick * readinessFactor;
  const readinessAdjustedEdgeTicks =
    edgeDistanceM <= 0 ? 0 : Math.ceil(edgeDistanceM / effectivePacePerTick);
  const readinessAdjustedGoalTicks =
    goalDistanceM <= 0 ? 0 : Math.ceil(goalDistanceM / effectivePacePerTick);

  return {
    centerDistanceM: round2(centerDistanceM),
    edgeDistanceM: round2(edgeDistanceM),
    goalDistanceM: round2(goalDistanceM),
    paceMps: round3(paceMps),
    pacePerTick: round4(pacePerTick),
    lowerBoundEdgeTicks,
    optimisticGoalTicks,
    readinessFactor: round3(readinessFactor),
    readinessAdjustedEdgeTicks,
    readinessAdjustedGoalTicks,
  };
}

export function evaluateTimingScreen(
  estimateTicks: number,
  windowTicks: number,
  stayThresholdTicks = STAY_THRESHOLD_TICKS,
): ScreenDecision {
  const arrivalSlackTicks = Math.floor(windowTicks - estimateTicks);
  const stay20SlackTicks = Math.floor(windowTicks - (estimateTicks + stayThresholdTicks));
  return {
    arrivalReachable: arrivalSlackTicks >= 0,
    stay20Reachable: stay20SlackTicks >= 0,
    arrivalSlackTicks,
    stay20SlackTicks,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}
function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : round2((sorted[mid - 1] + sorted[mid]) / 2);
}

function buildConfusion(pairs: Array<{ predicted: boolean; actual: boolean }>): ScreenConfusion {
  let tp = 0,
    fp = 0,
    fn = 0,
    tn = 0;
  for (const { predicted, actual } of pairs) {
    if (predicted && actual) tp++;
    else if (predicted && !actual) fp++;
    else if (!predicted && actual) fn++;
    else tn++;
  }
  const total = pairs.length;
  return {
    tp,
    fp,
    fn,
    tn,
    total,
    precision: tp + fp ? round3(tp / (tp + fp)) : 1,
    recall: tp + fn ? round3(tp / (tp + fn)) : 1,
    accuracy: total ? round3((tp + tn) / total) : 1,
  };
}

interface PreStepUnitSnap {
  x: number;
  z: number;
  pace: number;
  energy: number;
  stress: number;
  cohesion: number;
  stalled: boolean;
  traffic: boolean;
  inside: number;
  post: number;
  role: string;
  drill: string;
  aliveCount: number;
  isRouting: boolean;
}

interface ActiveTracker {
  order: TrackedObjectiveOrder;
  currentConsecutiveInside: number;
  sawZoneNotOwnWhileInside: boolean;
}

export function runTimingEpisode(
  board: string,
  seed: number,
  seat: ArmyId,
): {
  summary: RunTimingSummary;
  orders: TrackedObjectiveOrder[];
  ineligible: IneligibleOrderCase[];
} {
  const game = loadGame(board);
  if (!game || !game.mission) throw new Error(`Unknown board: ${board}`);
  game.seed = seed;
  game.mission.generals = seat === 0 ? ['command-rules', 'fair'] : ['fair', 'command-rules'];

  // Observe chosen TacticPlan/DirectivePlan from Council.pick without any intervention.
  // Note: 1-option reviews bypass Council.pick, so we also inspect mission.current.generalDecision
  // on every step where lastReviewTick === w.tick.
  const pickedOrdersByTick = new Map<
    number,
    Map<number, { method: string | null; handoff: boolean; goalX: number; goalZ: number }>
  >();
  const pickedTransfersByTick = new Map<number, Set<number>>();

  const council: Council = {
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, options, memory) {
      const result = scripted.pick(b, slot, duty, units, options, memory);
      if (b.v.side === seat) {
        const chosen = options[result.index];
        if (slot < 0) {
          const d = chosen as DirectivePlan;
          if (d.transfers?.length) {
            const s = pickedTransfersByTick.get(b.v.tick) ?? new Set<number>();
            for (const t of d.transfers) s.add(t.unit);
            pickedTransfersByTick.set(b.v.tick, s);
          }
        } else {
          const tp = chosen as TacticPlan;
          if (tp.orders?.length) {
            const m = pickedOrdersByTick.get(b.v.tick) ?? new Map();
            for (const o of tp.orders) {
              m.set(o.groupIndex, {
                method: o.method ?? null,
                handoff: !!o.handoff,
                goalX: o.x,
                goalZ: o.z,
              });
            }
            pickedOrdersByTick.set(b.v.tick, m);
          }
        }
      }
      return result;
    },
  };

  const w = new BattleSimulation(game, false, undefined, undefined, council);
  const activeByGroup = new Map<number, ActiveTracker>();
  const completedOrders: TrackedObjectiveOrder[] = [];
  const ineligible: IneligibleOrderCase[] = [];
  let orderSeq = 0;
  let lastSeenReviewTick = -1;
  let totalReviews = 0;

  const finalizeTracker = (
    tracker: ActiveTracker,
    tick: number,
    reason: TerminationReason,
  ) => {
    tracker.order.terminationTick = tick;
    tracker.order.terminationReason = reason;
    tracker.order.activeDurationTicks = Math.max(0, tick - tracker.order.issueTick);
    tracker.order.crossedBriefly =
      tracker.order.totalInsideTicks > 0 &&
      tracker.order.maxConsecutiveInsideTicks < STAY_THRESHOLD_TICKS;
    tracker.order.stayed20Plus =
      tracker.order.maxConsecutiveInsideTicks >= STAY_THRESHOLD_TICKS;
    tracker.order.earnedCaptureCredit = tracker.order.captureCreditTicks > 0;
    completedOrders.push(tracker.order);
  };

  while (w.winnerArmyId < 0) {
    const stateBefore = w.mission!.current;
    const scoreBefore = stateBefore.score;
    const missionSpec = w.scenario.mission!;
    const tickBefore = w.tick;

    // Lightweight pre-step snapshot for own-side units and public score state.
    const preUnits = new Map<number, PreStepUnitSnap>();
    for (const f of w.formations) {
      if (f.armyId !== seat) continue;
      const g = stateBefore.groups[f.index];
      const field = g.field!;
      preUnits.set(f.index, {
        x: f.centroidX,
        z: f.centroidZ,
        pace: field.gear.pace * UNIT_CATALOG[f.unitType].speed,
        energy: f.avgStamina,
        stress: field.stress,
        cohesion: f.cohesion,
        stalled: g.stuck,
        traffic: g.crowded > 0,
        inside: field.inside,
        post: g.post,
        role: g.profile.role,
        drill: g.profile.drill,
        aliveCount: f.aliveCount,
        isRouting: f.isRouting,
      });
    }

    const preRemaining =
      missionSpec.kind === 'deathmatch' ? 0 : missionSpec.seconds * TICKS_PER_SECOND - tickBefore;
    const preRequired = missionSpec.sustain * TICKS_PER_SECOND;
    const preOwnControl = scoreBefore.controlTicks ? scoreBefore.controlTicks[seat] : scoreBefore.held;
    const preRivalControl = scoreBefore.controlTicks
      ? scoreBefore.controlTicks[1 - seat]
      : 0;
    const preOwnClaims = scoreBefore.claims[seat];
    const preRivalClaims = scoreBefore.claims[1 - seat];
    const preZoneCount = scoreBefore.zones.length;
    const preScoreGapWindow = scoreBefore.controlTicks
      ? controlWindow(scoreBefore, missionSpec, seat, tickBefore)
      : preRemaining;
    const preMaxRateMinTarget = scoreBefore.controlTicks
      ? Math.max(
          0,
          Math.ceil(
            (preRequired - Math.max(preOwnControl, preRivalControl)) /
              Math.max(1, preZoneCount),
          ),
        )
      : preRemaining;
    const preOwnCurrentRate =
      scoreBefore.controlTicks && preOwnClaims > 0
        ? Math.max(0, Math.ceil((preRequired - preOwnControl) / preOwnClaims))
        : null;
    const preRivalCurrentRate =
      scoreBefore.controlTicks && preRivalClaims > 0
        ? Math.max(0, Math.ceil((preRequired - preRivalControl) / preRivalClaims))
        : null;
    const preBothSidesCurrentRate = Math.min(
      preRemaining,
      preOwnCurrentRate ?? Infinity,
      preRivalCurrentRate ?? Infinity,
    );

    w.step();

    const tickNow = w.tick;
    const stateNow = w.mission!.current;
    const scoreNow = stateNow.score;
    const mem = stateNow.generalDecision?.sides[seat];

    // 1. Check if a review completed on this tick.
    if (mem && mem.lastReviewTick === tickNow && mem.lastReviewTick !== lastSeenReviewTick) {
      lastSeenReviewTick = tickNow;
      totalReviews++;
      const chainTransfers = new Set<number>(
        (mem.chain?.transfers ?? []).map((t) => t.unit),
      );
      const pickedTransfers =
        pickedTransfersByTick.get(tickBefore) ??
        pickedTransfersByTick.get(tickNow) ??
        new Set<number>();
      for (const u of pickedTransfers) chainTransfers.add(u);

      const pickedOrders =
        pickedOrdersByTick.get(tickBefore) ??
        pickedOrdersByTick.get(tickNow) ??
        new Map();

      for (const r of mem.recipients) {
        const pre = preUnits.get(r.groupIndex);
        if (!r.accepted) {
          ineligible.push({
            board,
            seed,
            seat,
            tick: tickNow,
            groupIndex: r.groupIndex,
            groupId: r.groupId,
            role: pre?.role ?? 'unknown',
            task: r.task,
            post: r.post,
            accepted: false,
            ineligibleReason: 'rejected_order',
            reason: r.reason,
          });
          continue;
        }

        // If this group already has an active tracked order, close it first.
        const existing = activeByGroup.get(r.groupIndex);
        const isTransfer =
          chainTransfers.has(r.groupIndex) || !!pickedOrders.get(r.groupIndex)?.handoff;
        if (existing) {
          finalizeTracker(existing, tickNow, isTransfer ? 'transferred' : 'replaced');
          activeByGroup.delete(r.groupIndex);
        }

        const targetZone =
          r.post >= 0 && r.post < scoreNow.zones.length ? scoreNow.zones[r.post] : null;
        if (!targetZone) {
          ineligible.push({
            board,
            seed,
            seat,
            tick: tickNow,
            groupIndex: r.groupIndex,
            groupId: r.groupId,
            role: pre?.role ?? 'unknown',
            task: r.task,
            post: r.post,
            accepted: true,
            ineligibleReason: 'non_objective_post',
            reason: r.reason,
          });
          continue;
        }
        if (NON_OBJECTIVE_TASKS.has(r.task)) {
          ineligible.push({
            board,
            seed,
            seat,
            tick: tickNow,
            groupIndex: r.groupIndex,
            groupId: r.groupId,
            role: pre?.role ?? 'unknown',
            task: r.task,
            post: r.post,
            accepted: true,
            ineligibleReason: 'non_objective_task',
            reason: r.reason,
          });
          continue;
        }

        const fNow = w.formations[r.groupIndex];
        const gNow = stateNow.groups[r.groupIndex];
        const picked = pickedOrders.get(r.groupIndex);
        const unitSnap = pre ?? {
          x: fNow.centroidX,
          z: fNow.centroidZ,
          pace: gNow.field!.gear.pace * UNIT_CATALOG[fNow.unitType].speed,
          energy: fNow.avgStamina,
          stress: gNow.field!.stress,
          cohesion: fNow.cohesion,
          stalled: gNow.stuck,
          traffic: gNow.crowded > 0,
          inside: gNow.field!.inside,
          post: gNow.post,
          role: gNow.profile.role,
          drill: gNow.profile.drill,
          aliveCount: fNow.aliveCount,
          isRouting: fNow.isRouting,
        };

        const centroidAlreadyIn = inZone(targetZone, unitSnap.x, unitSnap.z);
        const soldiersAlreadyIn = unitSnap.post === r.post && unitSnap.inside > 0;
        const alreadyInsideTarget = centroidAlreadyIn || soldiersAlreadyIn;

        const category: OrderCategory = alreadyInsideTarget
          ? 'already_there'
          : isTransfer
            ? 'transfer'
            : 'ordinary';

        if (alreadyInsideTarget) {
          ineligible.push({
            board,
            seed,
            seat,
            tick: tickNow,
            groupIndex: r.groupIndex,
            groupId: r.groupId,
            role: unitSnap.role,
            task: r.task,
            post: r.post,
            accepted: true,
            ineligibleReason: 'already_inside_target',
            reason: r.reason,
          });
        }

        const goalX = picked?.goalX ?? gNow.goalX;
        const goalZ = picked?.goalZ ?? gNow.goalZ;
        const estimate = computeTimingEstimates(
          {
            x: unitSnap.x,
            z: unitSnap.z,
            pace: unitSnap.pace,
            energy: unitSnap.energy,
            stress: unitSnap.stress,
            cohesion: unitSnap.cohesion,
            stalled: unitSnap.stalled,
            traffic: unitSnap.traffic,
            alreadyInsideTarget,
          },
          {
            x: targetZone.x,
            z: targetZone.z,
            radius: targetZone.radius,
            goalX,
            goalZ,
          },
        );

        const scoreWindow: PublicScoreWindow = {
          remainingClockTicks: preRemaining,
          requiredTicks: preRequired,
          ownControlTicks: preOwnControl,
          rivalControlTicks: preRivalControl,
          ownClaims: preOwnClaims,
          rivalClaims: preRivalClaims,
          zoneCount: preZoneCount,
          publicScoreGapWindowTicks: preScoreGapWindow,
          maxRateMinTargetTicks: preMaxRateMinTarget,
          ownCurrentRateTicks: preOwnCurrentRate,
          rivalCurrentRateTicks: preRivalCurrentRate,
          bothSidesCurrentRateTicks: preBothSidesCurrentRate,
        };

        const tracked: TrackedObjectiveOrder = {
          board,
          seed,
          seat,
          orderSeq: ++orderSeq,
          issueTick: tickNow,
          groupIndex: r.groupIndex,
          groupId: r.groupId,
          role: unitSnap.role,
          drill: unitSnap.drill,
          task: r.task,
          method: picked?.method ?? null,
          targetPost: r.post,
          category,
          reason: r.reason,
          estimate,
          scoreWindow,
          clockOnlyScreen: evaluateTimingScreen(
            estimate.lowerBoundEdgeTicks,
            scoreWindow.remainingClockTicks,
          ),
          scoreGapScreen: evaluateTimingScreen(
            estimate.lowerBoundEdgeTicks,
            scoreWindow.publicScoreGapWindowTicks,
          ),
          readinessClockScreen: evaluateTimingScreen(
            estimate.readinessAdjustedEdgeTicks,
            scoreWindow.remainingClockTicks,
          ),
          readinessScoreGapScreen: evaluateTimingScreen(
            estimate.readinessAdjustedEdgeTicks,
            scoreWindow.publicScoreGapWindowTicks,
          ),
          symmetricRateScreen: evaluateTimingScreen(
            estimate.lowerBoundEdgeTicks,
            scoreWindow.bothSidesCurrentRateTicks,
          ),
          maxRateScreen: evaluateTimingScreen(
            estimate.lowerBoundEdgeTicks,
            scoreWindow.maxRateMinTargetTicks,
          ),
          readinessMaxRateScreen: evaluateTimingScreen(
            estimate.readinessAdjustedEdgeTicks,
            scoreWindow.maxRateMinTargetTicks,
          ),
          actualRemainingTicks: 0,
          matchEndTick: 0,
          matchEndReason: '',
          matchWinner: -1,
          terminationTick: tickNow,
          terminationReason: 'match_end',
          activeDurationTicks: 0,
          firstInsideTick: null,
          firstCentroidInsideTick: null,
          actualArrivalTicks: null,
          actualCentroidArrivalTicks: null,
          totalInsideTicks: 0,
          maxConsecutiveInsideTicks: 0,
          crossedBriefly: false,
          stayed20Plus: false,
          captureCreditTicks: 0,
          earnedCaptureCredit: false,
          flippedZoneToOwn: false,
        };

        activeByGroup.set(r.groupIndex, {
          order: tracked,
          currentConsecutiveInside: 0,
          sawZoneNotOwnWhileInside: targetZone.leader !== seat,
        });
      }
    }

    // 2. Update every active tracked order for this tick.
    for (const [groupIdx, tracker] of [...activeByGroup.entries()]) {
      const f = w.formations[groupIdx];
      const g = stateNow.groups[groupIdx];
      const z = scoreNow.zones[tracker.order.targetPost];
      const centroidIn = inZone(z, f.centroidX, f.centroidZ);
      const soldiersIn = g.post === tracker.order.targetPost ? g.field!.inside : 0;
      const isInside = soldiersIn > 0 || centroidIn;

      if (isInside) {
        if (tracker.order.firstInsideTick === null) {
          tracker.order.firstInsideTick = tickNow;
          tracker.order.actualArrivalTicks = tickNow - tracker.order.issueTick;
        }
        tracker.order.totalInsideTicks++;
        tracker.currentConsecutiveInside++;
        if (tracker.currentConsecutiveInside > tracker.order.maxConsecutiveInsideTicks) {
          tracker.order.maxConsecutiveInsideTicks = tracker.currentConsecutiveInside;
        }
        if (z.leader === seat) {
          tracker.order.captureCreditTicks++;
          if (tracker.sawZoneNotOwnWhileInside) {
            tracker.order.flippedZoneToOwn = true;
          }
        } else {
          tracker.sawZoneNotOwnWhileInside = true;
        }
      } else {
        tracker.currentConsecutiveInside = 0;
      }

      if (centroidIn && tracker.order.firstCentroidInsideTick === null) {
        tracker.order.firstCentroidInsideTick = tickNow;
        tracker.order.actualCentroidArrivalTicks = tickNow - tracker.order.issueTick;
      }

      if (f.aliveCount <= 0 || f.isRouting) {
        finalizeTracker(tracker, tickNow, 'withdrawn');
        activeByGroup.delete(groupIdx);
      } else if (g.rally?.phase === 'reforming' || g.lock !== null) {
        finalizeTracker(tracker, tickNow, 'interrupted');
        activeByGroup.delete(groupIdx);
      }
    }
  }

  // Finalize all still-active orders at match end.
  const endTick = w.tick;
  const endReason = w.mission!.current.score.reason || 'unknown';
  const winner = w.winnerArmyId;
  const missionSpec = w.scenario.mission!;
  const remainingAtEndTicks = Math.max(0, missionSpec.seconds * TICKS_PER_SECOND - endTick);

  for (const tracker of activeByGroup.values()) {
    finalizeTracker(tracker, endTick, 'match_end');
  }
  activeByGroup.clear();

  for (const o of completedOrders) {
    o.matchEndTick = endTick;
    o.matchEndReason = endReason;
    o.matchWinner = winner;
    o.actualRemainingTicks = Math.max(0, endTick - o.issueTick);
  }

  const byCategory: Record<OrderCategory, number> = {
    already_there: 0,
    ordinary: 0,
    transfer: 0,
  };
  for (const o of completedOrders) byCategory[o.category]++;

  return {
    summary: {
      board,
      seed,
      seat,
      endTick,
      endReason,
      winner,
      remainingAtEndTicks,
      endedEarly: remainingAtEndTicks > 0,
      totalReviews,
      acceptedObjectiveOrders: completedOrders.length,
      ineligibleCount: ineligible.length,
      byCategory,
    },
    orders: completedOrders,
    ineligible,
  };
}

function classifyMissCause(o: TrackedObjectiveOrder): string {
  if (o.terminationReason === 'replaced') return 'replaced_before_stay20';
  if (o.terminationReason === 'transferred') return 'transferred_before_stay20';
  if (o.terminationReason === 'withdrawn') return 'withdrawn_or_routed';
  if (o.terminationReason === 'interrupted') return 'interrupted_lock_or_reform';
  if (o.terminationReason === 'match_end') {
    if (o.matchEndReason === 'control-target') return 'early_end_control_target';
    if (o.matchEndReason === 'alone' || o.matchEndReason === 'disengaged') {
      return `early_end_${o.matchEndReason}`;
    }
    return `match_end_${o.matchEndReason}`;
  }
  return 'other';
}

export function runTimingStudy(
  boards: readonly string[] = TIMING_BOARDS,
  seeds: readonly number[] = TIMING_SEEDS,
  seats: readonly ArmyId[] = TIMING_SEATS,
): TimingStudyReport {
  const runs: RunTimingSummary[] = [];
  const allOrders: TrackedObjectiveOrder[] = [];
  const allIneligible: IneligibleOrderCase[] = [];

  for (const board of boards) {
    for (const seed of seeds) {
      for (const seat of seats) {
        const res = runTimingEpisode(board, seed, seat);
        runs.push(res.summary);
        allOrders.push(...res.orders);
        allIneligible.push(...res.ineligible);
      }
    }
  }

  const endReasons: Record<string, number> = {};
  let earlyEndings = 0;
  let clockExpiryEndings = 0;
  for (const r of runs) {
    endReasons[r.endReason] = (endReasons[r.endReason] ?? 0) + 1;
    if (r.endedEarly) earlyEndings++;
    else clockExpiryEndings++;
  }

  const byCategory: Record<OrderCategory, number> = {
    already_there: 0,
    ordinary: 0,
    transfer: 0,
  };
  const byTermination: Record<TerminationReason, number> = {
    replaced: 0,
    transferred: 0,
    withdrawn: 0,
    interrupted: 0,
    match_end: 0,
  };
  const ineligibleByReason: Record<string, number> = {};
  for (const x of allIneligible) {
    ineligibleByReason[x.ineligibleReason] = (ineligibleByReason[x.ineligibleReason] ?? 0) + 1;
  }

  let arrivedAtAll = 0,
    crossedBrieflyOnly = 0,
    stayed20Plus = 0,
    neverArrived = 0,
    earnedCaptureCredit = 0,
    arrivedWithoutCaptureCredit = 0,
    stayed20WithoutCaptureCredit = 0,
    flippedZoneToOwn = 0;

  for (const o of allOrders) {
    byCategory[o.category]++;
    byTermination[o.terminationReason]++;
    const arrived = o.totalInsideTicks > 0;
    if (arrived) arrivedAtAll++;
    else neverArrived++;
    if (o.crossedBriefly) crossedBrieflyOnly++;
    if (o.stayed20Plus) stayed20Plus++;
    if (o.earnedCaptureCredit) earnedCaptureCredit++;
    if (arrived && !o.earnedCaptureCredit) arrivedWithoutCaptureCredit++;
    if (o.stayed20Plus && !o.earnedCaptureCredit) stayed20WithoutCaptureCredit++;
    if (o.flippedZoneToOwn) flippedZoneToOwn++;
  }

  const enRoute = allOrders.filter((o) => o.category !== 'already_there');

  const screensOnEnRoute = {
    targetArrival: {
      clockOnlyOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.clockOnlyScreen.arrivalReachable,
          actual: o.totalInsideTicks > 0,
        })),
      ),
      scoreGapOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.scoreGapScreen.arrivalReachable,
          actual: o.totalInsideTicks > 0,
        })),
      ),
      clockOnlyReadiness: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.readinessClockScreen.arrivalReachable,
          actual: o.totalInsideTicks > 0,
        })),
      ),
      scoreGapReadiness: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.readinessScoreGapScreen.arrivalReachable,
          actual: o.totalInsideTicks > 0,
        })),
      ),
      symmetricRateOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.symmetricRateScreen.arrivalReachable,
          actual: o.totalInsideTicks > 0,
        })),
      ),
      maxRateOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.maxRateScreen.arrivalReachable,
          actual: o.totalInsideTicks > 0,
        })),
      ),
      maxRateReadiness: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.readinessMaxRateScreen.arrivalReachable,
          actual: o.totalInsideTicks > 0,
        })),
      ),
    },
    targetStay20: {
      clockOnlyOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.clockOnlyScreen.stay20Reachable,
          actual: o.stayed20Plus,
        })),
      ),
      scoreGapOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.scoreGapScreen.stay20Reachable,
          actual: o.stayed20Plus,
        })),
      ),
      clockOnlyReadiness: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.readinessClockScreen.stay20Reachable,
          actual: o.stayed20Plus,
        })),
      ),
      scoreGapReadiness: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.readinessScoreGapScreen.stay20Reachable,
          actual: o.stayed20Plus,
        })),
      ),
      symmetricRateOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.symmetricRateScreen.stay20Reachable,
          actual: o.stayed20Plus,
        })),
      ),
      maxRateOptimistic: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.maxRateScreen.stay20Reachable,
          actual: o.stayed20Plus,
        })),
      ),
      maxRateReadiness: buildConfusion(
        enRoute.map((o) => ({
          predicted: o.readinessMaxRateScreen.stay20Reachable,
          actual: o.stayed20Plus,
        })),
      ),
    },
  };

  const clockOnlyStay20Fp: Record<string, number> = {};
  const scoreGapStay20Fp: Record<string, number> = {};
  for (const o of enRoute) {
    if (o.clockOnlyScreen.stay20Reachable && !o.stayed20Plus) {
      const c = classifyMissCause(o);
      clockOnlyStay20Fp[c] = (clockOnlyStay20Fp[c] ?? 0) + 1;
    }
    if (o.scoreGapScreen.stay20Reachable && !o.stayed20Plus) {
      const c = classifyMissCause(o);
      scoreGapStay20Fp[c] = (scoreGapStay20Fp[c] ?? 0) + 1;
    }
  }

  const categoryOutcomes = (['already_there', 'ordinary', 'transfer'] as const).reduce(
    (acc, cat) => {
      const subset = allOrders.filter((o) => o.category === cat);
      const arrivalTimes = subset
        .map((o) => o.actualArrivalTicks)
        .filter((v): v is number => v !== null);
      const lbTimes = subset.map((o) => o.estimate.lowerBoundEdgeTicks);
      const ratios = subset
        .filter((o) => o.actualArrivalTicks !== null && o.estimate.lowerBoundEdgeTicks > 0)
        .map((o) => round2(o.actualArrivalTicks! / o.estimate.lowerBoundEdgeTicks));
      acc[cat] = {
        count: subset.length,
        arrivedAtAll: subset.filter((o) => o.totalInsideTicks > 0).length,
        crossedBrieflyOnly: subset.filter((o) => o.crossedBriefly).length,
        stayed20Plus: subset.filter((o) => o.stayed20Plus).length,
        earnedCaptureCredit: subset.filter((o) => o.earnedCaptureCredit).length,
        medianActualArrivalTicks: median(arrivalTimes),
        medianLowerBoundTicks: median(lbTimes),
        medianArrivalRatio: median(ratios),
      };
      return acc;
    },
    {} as TimingStudyReport['totals']['categoryOutcomes'],
  );

  // Witnesses
  const succeedsDespitePoorEstimate = enRoute
    .filter(
      (o) =>
        (!o.scoreGapScreen.stay20Reachable ||
          !o.readinessScoreGapScreen.stay20Reachable ||
          !o.readinessMaxRateScreen.stay20Reachable) &&
        o.stayed20Plus,
    )
    .sort(
      (a, b) =>
        a.readinessMaxRateScreen.stay20SlackTicks - b.readinessMaxRateScreen.stay20SlackTicks,
    )
    .slice(0, 5);

  const overlyOptimisticMisses = enRoute
    .filter((o) => o.scoreGapScreen.stay20Reachable && !o.stayed20Plus)
    .sort((a, b) => b.scoreGapScreen.stay20SlackTicks - a.scoreGapScreen.stay20SlackTicks)
    .slice(0, 5);

  const clockMissedEarlyEndingCaughtByScoreGap = enRoute
    .filter(
      (o) =>
        o.clockOnlyScreen.stay20Reachable &&
        (!o.symmetricRateScreen.stay20Reachable || !o.maxRateScreen.stay20Reachable) &&
        !o.stayed20Plus,
    )
    .sort((a, b) => a.maxRateScreen.stay20SlackTicks - b.maxRateScreen.stay20SlackTicks)
    .slice(0, 5);

  const presenceWithoutCaptureCredit = enRoute
    .filter((o) => o.stayed20Plus && !o.earnedCaptureCredit)
    .sort((a, b) => b.maxConsecutiveInsideTicks - a.maxConsecutiveInsideTicks)
    .slice(0, 5);

  const briefCrossingsUnder20Ticks = enRoute
    .filter((o) => o.crossedBriefly)
    .sort((a, b) => b.totalInsideTicks - a.totalInsideTicks)
    .slice(0, 5);

  return {
    boards,
    seeds,
    seats,
    runs,
    totals: {
      runs: runs.length,
      endReasons,
      earlyEndings,
      clockExpiryEndings,
      acceptedObjectiveOrders: allOrders.length,
      byCategory,
      ineligibleByReason,
      outcomes: {
        arrivedAtAll,
        crossedBrieflyOnly,
        stayed20Plus,
        neverArrived,
        earnedCaptureCredit,
        arrivedWithoutCaptureCredit,
        stayed20WithoutCaptureCredit,
        flippedZoneToOwn,
      },
      byTermination,
      screensOnEnRoute,
      optimisticMissCauses: {
        clockOnlyStay20Fp,
        scoreGapStay20Fp,
      },
      categoryOutcomes,
    },
    witnesses: {
      succeedsDespitePoorEstimate,
      overlyOptimisticMisses,
      clockMissedEarlyEndingCaughtByScoreGap,
      presenceWithoutCaptureCredit,
      briefCrossingsUnder20Ticks,
      ineligibleExamples: allIneligible.slice(0, 10),
    },
    orders: allOrders,
  };
}
