/** PR #124 diagnostic: independently reconstructs `tools/command-chain/rollout.ts`
 * temporal credit assignment vs boundary-closed attribution on identical live
 * `command-rules` trajectories (and synthetic controls) without editing the learner. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

export const CREDIT_BOARDS = [
  'neon_salt_plain_standard',
  'v3_court',
  'neon_north_market_peer_40v40',
  'v3_district',
] as const;

export const CREDIT_SEEDS = [17100000, 17100001, 17100002, 17100003] as const;

export interface SampledPickEvent {
  side: ArmyId;
  slot: number;
  duty: string;
  choice: string;
  optionsCount: number;
}

export interface CreditTickRecord {
  tick: number;
  prePotential: number;
  postPotential: number;
  winner: number;
  picks: SampledPickEvent[];
  forcedOpeningPicks: number;
}

export interface CreditTransition {
  tick: number;
  choice: string;
  reward: number;
}

export interface PathComparison {
  side: ArmyId;
  slot: number;
  level: 'general' | 'commander';
  steps: number;
  firstTick: number;
  lastTick: number;
  maxGapTicks: number;
  longGapCount: number;
  lateStart: boolean;
  currentSum: number;
  closedSum: number;
  expectedCurrentSum: number;
  expectedClosedSum: number;
  currentSumOk: boolean;
  closedSumOk: boolean;
  preFirstActionBleed: number;
  nonzeroShifts: number;
  sumSignedShift: number;
  sumAbsShift: number;
  maxAbsShift: number;
  firstDiff: {
    index: number;
    tick: number;
    currentReward: number;
    closedReward: number;
    shift: number;
  } | null;
}

export interface CreditReconstruction {
  totalTicks: number;
  winner: number;
  offCycleEnd: boolean;
  forcedOpeningPicks: number;
  paths: PathComparison[];
  totals: {
    pathCount: number;
    generalPaths: number;
    commanderPaths: number;
    totalTransitions: number;
    nonzeroShifts: number;
    sumSignedShift: number;
    sumAbsShift: number;
    maxAbsShift: number;
    allCurrentSumsValid: boolean;
    allClosedSumsValid: boolean;
    longGapPaths: number;
    lateStartPaths: number;
    duplicationFactorSide0: number;
    duplicationFactorSide1: number;
  };
  firstExactDiff: {
    side: ArmyId;
    slot: number;
    level: 'general' | 'commander';
    index: number;
    tick: number;
    currentReward: number;
    closedReward: number;
    shift: number;
  } | null;
}

function round(n: number, digits = 6): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Pure offline reconstructor comparing exact `rollout.ts` 20-tick credit
 * against boundary-closed attribution on the exact same tick stream. */
export function reconstructCredit(records: CreditTickRecord[]): CreditReconstruction {
  type StreamState = {
    side: ArmyId;
    slot: number;
    firstTick: number;
    lastPotentialBeforeFirstPick: number;
    prePotentialAtFirstPick: number;
    current: CreditTransition[];
    closed: CreditTransition[];
  };

  const streams = new Map<string, StreamState>();
  const keyOf = (side: ArmyId, slot: number) => `${side}:${slot}`;

  let last = 0;
  let forcedOpeningPicks = 0;
  let lastTick = 0;
  let finalWinner = -1;
  let finalPotential = 0;

  for (const rec of records) {
    lastTick = rec.tick;
    finalWinner = rec.winner;
    finalPotential = rec.postPotential;
    forcedOpeningPicks += rec.forcedOpeningPicks;

    const pickedKeysThisTick = new Set<string>();

    // Process picks that occurred during this tick's review
    for (const pick of rec.picks) {
      const k = keyOf(pick.side, pick.slot);
      pickedKeysThisTick.add(k);
      const sign = pick.side === 0 ? 1 : -1;
      let st = streams.get(k);
      if (!st) {
        st = {
          side: pick.side,
          slot: pick.slot,
          firstTick: rec.tick,
          lastPotentialBeforeFirstPick: last,
          prePotentialAtFirstPick: rec.prePotential,
          current: [],
          closed: [],
        };
        streams.set(k, st);
      } else {
        // Boundary-closed attribution: close previous decision just before pushing new action
        const prevClosed = st.closed.at(-1);
        if (prevClosed) {
          prevClosed.reward += sign * (rec.prePotential - last);
        }
      }
      st.current.push({ tick: rec.tick, choice: pick.choice, reward: 0 });
      st.closed.push({ tick: rec.tick, choice: pick.choice, reward: 0 });
    }

    // Exact rollout.ts boundary condition: w.tick % 20 === 0 || w.winnerArmyId >= 0
    if (rec.tick % 20 === 0 || rec.winner >= 0) {
      const prize = rec.winner === 0 ? 1 : rec.winner === 1 ? -1 : 0;
      for (const [k, st] of streams.entries()) {
        const sign = st.side === 0 ? 1 : -1;
        // Current rollout.ts: credits full (postPotential - last + prize) to path.at(-1)
        st.current.at(-1)!.reward += sign * (rec.postPotential - last + prize);

        // Boundary-closed: if this slot sampled on this tick, previous action already got (prePotential - last),
        // so the newly pushed action gets only (postPotential - prePotential + prize).
        if (pickedKeysThisTick.has(k)) {
          st.closed.at(-1)!.reward += sign * (rec.postPotential - rec.prePotential + prize);
        } else {
          st.closed.at(-1)!.reward += sign * (rec.postPotential - last + prize);
        }
      }
      last = rec.postPotential;
    }
  }

  const finalPrize = finalWinner === 0 ? 1 : finalWinner === 1 ? -1 : 0;
  const paths: PathComparison[] = [];
  let firstExactDiff: CreditReconstruction['firstExactDiff'] = null;

  for (const st of streams.values()) {
    const sign = st.side === 0 ? 1 : -1;
    const n = st.current.length;
    let maxGapTicks = 0;
    let longGapCount = 0;
    for (let i = 1; i < n; i++) {
      const gap = st.current[i].tick - st.current[i - 1].tick;
      if (gap > maxGapTicks) maxGapTicks = gap;
      if (gap > 100) longGapCount++;
    }

    let currentSum = 0;
    let closedSum = 0;
    let nonzeroShifts = 0;
    let sumSignedShift = 0;
    let sumAbsShift = 0;
    let maxAbsShift = 0;
    let firstDiff: PathComparison['firstDiff'] = null;

    for (let i = 0; i < n; i++) {
      const rc = st.current[i].reward;
      const rb = st.closed[i].reward;
      currentSum += rc;
      closedSum += rb;
      const shift = rc - rb;
      if (Math.abs(shift) > 1e-12) {
        nonzeroShifts++;
        sumSignedShift += shift;
        sumAbsShift += Math.abs(shift);
        if (Math.abs(shift) > maxAbsShift) maxAbsShift = Math.abs(shift);
        if (!firstDiff) {
          firstDiff = {
            index: i,
            tick: st.current[i].tick,
            currentReward: round(rc),
            closedReward: round(rb),
            shift: round(shift),
          };
        }
        if (
          !firstExactDiff ||
          st.current[i].tick < firstExactDiff.tick ||
          (st.current[i].tick === firstExactDiff.tick &&
            (st.side < firstExactDiff.side ||
              (st.side === firstExactDiff.side && st.slot < firstExactDiff.slot)))
        ) {
          firstExactDiff = {
            side: st.side,
            slot: st.slot,
            level: st.slot < 0 ? 'general' : 'commander',
            index: i,
            tick: st.current[i].tick,
            currentReward: round(rc),
            closedReward: round(rb),
            shift: round(shift),
          };
        }
      }
    }

    const expectedCurrentSum = sign * (finalPotential - st.lastPotentialBeforeFirstPick + finalPrize);
    const expectedClosedSum = sign * (finalPotential - st.prePotentialAtFirstPick + finalPrize);
    const preFirstActionBleed = sign * (st.prePotentialAtFirstPick - st.lastPotentialBeforeFirstPick);

    paths.push({
      side: st.side,
      slot: st.slot,
      level: st.slot < 0 ? 'general' : 'commander',
      steps: n,
      firstTick: st.firstTick,
      lastTick: st.current.at(-1)!.tick,
      maxGapTicks,
      longGapCount,
      lateStart: st.firstTick > 20,
      currentSum: round(currentSum),
      closedSum: round(closedSum),
      expectedCurrentSum: round(expectedCurrentSum),
      expectedClosedSum: round(expectedClosedSum),
      currentSumOk: Math.abs(currentSum - expectedCurrentSum) < 1e-9,
      closedSumOk: Math.abs(closedSum - expectedClosedSum) < 1e-9,
      preFirstActionBleed: round(preFirstActionBleed),
      nonzeroShifts,
      sumSignedShift: round(sumSignedShift),
      sumAbsShift: round(sumAbsShift),
      maxAbsShift: round(maxAbsShift),
      firstDiff,
    });
  }

  paths.sort((a, b) => a.side - b.side || a.slot - b.slot);

  return {
    totalTicks: lastTick,
    winner: finalWinner,
    offCycleEnd: lastTick % 20 !== 0,
    forcedOpeningPicks,
    paths,
    totals: {
      pathCount: paths.length,
      generalPaths: paths.filter((p) => p.level === 'general').length,
      commanderPaths: paths.filter((p) => p.level === 'commander').length,
      totalTransitions: paths.reduce((s, p) => s + p.steps, 0),
      nonzeroShifts: paths.reduce((s, p) => s + p.nonzeroShifts, 0),
      sumSignedShift: round(paths.reduce((s, p) => s + p.sumSignedShift, 0)),
      sumAbsShift: round(paths.reduce((s, p) => s + p.sumAbsShift, 0)),
      maxAbsShift: round(Math.max(0, ...paths.map((p) => p.maxAbsShift))),
      allCurrentSumsValid: paths.every((p) => p.currentSumOk),
      allClosedSumsValid: paths.every((p) => p.closedSumOk),
      longGapPaths: paths.filter((p) => p.longGapCount > 0).length,
      lateStartPaths: paths.filter((p) => p.lateStart).length,
      duplicationFactorSide0: paths.filter((p) => p.side === 0).length,
      duplicationFactorSide1: paths.filter((p) => p.side === 1).length,
    },
    firstExactDiff,
  };
}

export interface LiveCreditAuditResult {
  board: string;
  seed: number;
  sameOpening: boolean;
  completed: boolean;
  reason: string;
  skippedSingleOptionReviews: number;
  reconstruction: CreditReconstruction;
}

export function runLiveCreditAudit(
  board: string,
  seed: number,
  opts: { sameOpening?: boolean; maxTicks?: number } = {},
): LiveCreditAuditResult {
  const sameOpening = opts.sameOpening ?? false;
  const game = loadGame(board);
  assert(game, `Unknown board: ${board}`);
  game.seed = seed;
  game.mission!.generals = ['command-rules', 'command-rules'];

  let tickPicks: SampledPickEvent[] = [];
  let tickForced = 0;

  const council: Council = {
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, options, memory) {
      const { tick, side } = b.v;
      if (sameOpening && tick === 20) {
        tickForced++;
        const index =
          slot < 0
            ? Math.max(
                0,
                options.findIndex((p) => p.id === 'deploy'),
              )
            : 0;
        return { index, logits: options.map(() => 0) };
      }
      const res = scripted.pick(b, slot, duty, units, options, memory);
      tickPicks.push({
        side: side as ArmyId,
        slot,
        duty,
        choice: options[res.index].id,
        optionsCount: options.length,
      });
      return res;
    },
  };

  const w = new BattleSimulation(game, false, undefined, undefined, council);
  const s = w.mission!.current;
  const fullLimit = w.mission!.spec.seconds * 20;
  const limit = opts.maxTicks !== undefined ? Math.min(opts.maxTicks, fullLimit) : fullLimit;

  function potential() {
    const score = s.score;
    const p = score.controlTicks;
    const margin = p ? (p[0] - p[1]) / (game!.mission!.sustain * 20) : 0;
    return 0.65 * margin + 0.45 * (score.present[0] / s.initial[0] - score.present[1] / s.initial[1]);
  }

  const records: CreditTickRecord[] = [];
  let skippedSingleOptionReviews = 0;

  while (w.winnerArmyId < 0 && w.tick < limit) {
    tickPicks = [];
    tickForced = 0;
    const prePotential = potential();
    w.step();
    const postPotential = potential();

    if (w.tick % 100 === 20 && !(sameOpening && w.tick === 20)) {
      for (const side of [0, 1] as const) {
        const chain = s.generalDecision?.sides[side].chain;
        if (!chain) continue;
        // Active non-empty commanders that did NOT invoke Council.pick had only 1 legal option (review.ts:50)
        for (let slot = 0; slot < chain.commanders.length; slot++) {
          if (
            chain.commanders[slot].members.length > 0 &&
            !tickPicks.some((p) => p.side === side && p.slot === slot)
          ) {
            skippedSingleOptionReviews++;
          }
        }
      }
    }

    records.push({
      tick: w.tick,
      prePotential,
      postPotential,
      winner: w.winnerArmyId,
      picks: tickPicks,
      forcedOpeningPicks: tickForced,
    });
  }

  return {
    board,
    seed,
    sameOpening,
    completed: w.winnerArmyId >= 0,
    reason: s.score.reason ?? '',
    skippedSingleOptionReviews,
    reconstruction: reconstructCredit(records),
  };
}
