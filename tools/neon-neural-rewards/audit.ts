/**
 * PR #108 — Self-Play Reward Timing & Terminal Credit Audit.
 *
 * Independently replays exact worker trajectories from tools/neural/rollout.ts,
 * verifies tick, action support, observation, logits, recurrent memory, finish
 * tick/reason/winner, and reconstructs every 20-tick and off-grid terminal
 * reward from raw world state (control progress + active fractions + prize).
 * Distinguishes undiscounted shaping from the learner's gap-dependent discount
 * (gamma = 0.995 ** ((t_{j+1} - t_j) / 100)).
 *
 * Diagnostic-only: never modifies production simulation, rollout, learner, or weights.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  parseModel,
  predict,
  type Observation,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';
import rawModel from '../../packages/simulation-core/src/v3/neural/weights.json';

const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);
const parsedModel = parseModel(rawModel);

export interface WorkerTransition {
  tick: number;
  obs: Observation;
  memory: number[];
  logits: number[];
  action: number;
  reward: number;
}

export interface WorkerRollout {
  id: string;
  seed: number;
  ticks: number;
  winner: number;
  reason: string;
  paths: [WorkerTransition[], WorkerTransition[]];
}

export interface ReplayMismatch {
  side: 0 | 1 | -1;
  index: number;
  tick: number;
  field: string;
  expected: unknown;
  actual: unknown;
}

export interface SeatCreditSummary {
  side: 0 | 1;
  decisions: number;
  emptyPath: boolean;
  firstTick: number | null;
  lastTick: number | null;
  maxGapTicks: number;
  undiscountedSum: number;
  uncreditedBeforeFirst: number;
  creditedAfterLast: number;
  discountedReturnFromFirst: number | null;
  expectedUndiscountedFromPotential: number;
}

export interface RolloutAuditResult {
  id: string;
  missionKind: string;
  pointScoring: boolean;
  seed: number;
  sampleSeed: number;
  winner: number;
  reason: string;
  endTick: number;
  terminalOffGrid: boolean;
  finalPotential: number;
  terminalPrize: number;
  exactMatch: boolean;
  firstMismatch: ReplayMismatch | null;
  maxRewardAbsError: number;
  maxLogitAbsError: number;
  maxMemoryAbsError: number;
  undiscountedZeroSumGap: number;
  discountedZeroSumGap: number | null;
  seats: [SeatCreditSummary, SeatCreditSummary];
  trajectoryDigest: string;
}

export function getRewardsWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

export function invokeRolloutWorker(
  id: string,
  seed: number,
  sampleSeed: number,
): WorkerRollout {
  assert(seed >= 15_400_000 && seed <= 15_409_999, `Seed ${seed} outside PR #108 range 15400000..15409999`);
  const request = { id, seed, sampleSeed, model: rawModel };
  const output = spawnSync(process.execPath, ['--import', 'tsx', 'tools/neural/rollout.ts'], {
    input: JSON.stringify(request) + '\n',
    encoding: 'utf8',
    maxBuffer: 32 * 1024 ** 2,
    timeout: 120_000,
  });
  assert.ifError(output.error);
  assert.equal(output.status, 0, output.stderr);
  return JSON.parse(output.stdout) as WorkerRollout;
}

function maxAbsDiff(a: number[], b: number[]): number {
  if (a.length !== b.length) return Infinity;
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > m) m = d;
  }
  return m;
}

/** Learner's gap-dependent discounted return at decision 0:
 *  G_j = r_j + (0.995 ** ((t_{j+1} - t_j) / 100)) * G_{j+1}  (tools/neural/train.py:111-112). */
function learnerDiscountedReturn(rows: WorkerTransition[]): number | null {
  if (rows.length === 0) return null;
  let g = 0;
  for (let j = rows.length - 1; j >= 0; j--) {
    if (j < rows.length - 1) {
      const elapsed = (rows[j + 1].tick - rows[j].tick) / 100;
      const gamma = 0.995 ** elapsed;
      g = rows[j].reward + gamma * g;
    } else {
      g = rows[j].reward;
    }
  }
  return g;
}

export function verifyRolloutAgainstReplay(
  rollout: WorkerRollout,
  sampleSeed: number,
): RolloutAuditResult {
  const setup = loadGame(rollout.id);
  assert(setup?.mission?.engine === 'command-v1', `Unknown board: ${rollout.id}`);
  setup.mission.generals = ['neural-v1', 'neural-v1'];
  setup.seed = rollout.seed;

  const cursor: [number, number] = [0, 0];
  const reconstructedRewards: [number[], number[]] = [[], []];
  const uncreditedBeforeFirst: [number, number] = [0, 0];
  const creditedAfterLast: [number, number] = [0, 0];
  let firstMismatch: ReplayMismatch | null = null;
  let maxLogitAbsError = 0;
  let maxMemoryAbsError = 0;

  const recordMismatch = (m: ReplayMismatch) => {
    if (!firstMismatch) firstMismatch = m;
  };

  const replaySampler: Sampler = (side, tick, obs, memory, plans) => {
    const idx = cursor[side]++;
    const row = rollout.paths[side][idx];
    const result = predict(parsedModel, obs, memory);

    if (!row) {
      recordMismatch({ side, index: idx, tick, field: 'extraDecision', expected: null, actual: tick });
      reconstructedRewards[side].push(0);
      return { ...result, index: 0 };
    }

    if (row.tick !== tick) {
      recordMismatch({ side, index: idx, tick, field: 'tick', expected: row.tick, actual: tick });
    }
    if (plans.length !== row.logits.length) {
      recordMismatch({
        side,
        index: idx,
        tick,
        field: 'actionSupport',
        expected: row.logits.length,
        actual: plans.length,
      });
    }
    if (digestState(obs) !== digestState(row.obs)) {
      recordMismatch({
        side,
        index: idx,
        tick,
        field: 'obs',
        expected: digestState(row.obs),
        actual: digestState(obs),
      });
    }
    const logitErr = maxAbsDiff(result.logits, row.logits);
    if (logitErr > maxLogitAbsError) maxLogitAbsError = logitErr;
    if (logitErr > 1e-12) {
      recordMismatch({ side, index: idx, tick, field: 'logits', expected: row.logits, actual: result.logits });
    }
    const memErr = maxAbsDiff(memory, row.memory);
    if (memErr > maxMemoryAbsError) maxMemoryAbsError = memErr;
    if (memErr > 1e-12) {
      recordMismatch({ side, index: idx, tick, field: 'memory', expected: row.memory, actual: memory });
    }

    reconstructedRewards[side].push(0);
    return { ...result, index: row.action };
  };

  const w = new BattleSimulation(setup, false, undefined, replaySampler);
  const state = w.mission!.current;
  const score = state.score;
  const pointScoring = Boolean(score.controlTicks);

  function potential(): number {
    const points = score.controlTicks;
    const margin = points ? (points[0] - points[1]) / (setup!.mission!.sustain * 20) : 0;
    return 0.65 * margin + 0.45 * (score.present[0] / state.initial[0] - score.present[1] / state.initial[1]);
  }

  let last = 0;
  let finalPotential = 0;
  let terminalPrize = 0;
  const limit = setup.mission.seconds * 20;

  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (w.tick % 20 === 0 || w.winnerArmyId >= 0) {
      const next = potential();
      const prize = w.winnerArmyId === 0 ? 1 : w.winnerArmyId === 1 ? -1 : 0;
      const change = next - last + prize;
      finalPotential = next;
      if (w.winnerArmyId >= 0) terminalPrize = prize;

      for (const side of [0, 1] as const) {
        const signed = side === 0 ? change : -change;
        const len = reconstructedRewards[side].length;
        if (len === 0) {
          uncreditedBeforeFirst[side] += signed;
        } else {
          reconstructedRewards[side][len - 1] += signed;
          const lastTick = rollout.paths[side].at(-1)?.tick ?? -1;
          if (len === rollout.paths[side].length && w.tick >= lastTick) {
            creditedAfterLast[side] += signed;
          }
        }
      }
      last = next;
    }
  }

  if (w.tick !== rollout.ticks) {
    recordMismatch({ side: -1, index: -1, tick: w.tick, field: 'ticks', expected: rollout.ticks, actual: w.tick });
  }
  if (w.winnerArmyId !== rollout.winner) {
    recordMismatch({
      side: -1,
      index: -1,
      tick: w.tick,
      field: 'winner',
      expected: rollout.winner,
      actual: w.winnerArmyId,
    });
  }
  if ((score.reason ?? '') !== rollout.reason) {
    recordMismatch({
      side: -1,
      index: -1,
      tick: w.tick,
      field: 'reason',
      expected: rollout.reason,
      actual: score.reason,
    });
  }

  let maxRewardAbsError = 0;
  for (const side of [0, 1] as const) {
    if (cursor[side] !== rollout.paths[side].length) {
      recordMismatch({
        side,
        index: cursor[side],
        tick: w.tick,
        field: 'decisionCount',
        expected: rollout.paths[side].length,
        actual: cursor[side],
      });
    }
    for (let j = 0; j < rollout.paths[side].length; j++) {
      const expected = reconstructedRewards[side][j] ?? NaN;
      const actual = rollout.paths[side][j].reward;
      const err = Math.abs(expected - actual);
      if (err > maxRewardAbsError) maxRewardAbsError = err;
      if (err > 1e-12) {
        recordMismatch({
          side,
          index: j,
          tick: rollout.paths[side][j].tick,
          field: 'reward',
          expected,
          actual,
        });
      }
    }
  }

  const seats = ([0, 1] as const).map((side): SeatCreditSummary => {
    const rows = rollout.paths[side];
    let maxGap = 0;
    for (let j = 1; j < rows.length; j++) {
      const gap = rows[j].tick - rows[j - 1].tick;
      if (gap > maxGap) maxGap = gap;
    }
    const undiscountedSum = rows.reduce((s, r) => s + r.reward, 0);
    const totalSigned = side === 0 ? finalPotential + terminalPrize : -(finalPotential + terminalPrize);
    const disc = learnerDiscountedReturn(rows);
    return {
      side,
      decisions: rows.length,
      emptyPath: rows.length === 0,
      firstTick: rows[0]?.tick ?? null,
      lastTick: rows.at(-1)?.tick ?? null,
      maxGapTicks: maxGap,
      undiscountedSum: Number(undiscountedSum.toFixed(9)),
      uncreditedBeforeFirst: Number(uncreditedBeforeFirst[side].toFixed(9)),
      creditedAfterLast: Number(creditedAfterLast[side].toFixed(9)),
      discountedReturnFromFirst: disc === null ? null : Number(disc.toFixed(9)),
      expectedUndiscountedFromPotential: Number((totalSigned - uncreditedBeforeFirst[side]).toFixed(9)),
    };
  }) as [SeatCreditSummary, SeatCreditSummary];

  const undiscountedZeroSumGap = Number(
    (seats[0].undiscountedSum + seats[1].undiscountedSum).toFixed(9),
  );
  const discountedZeroSumGap =
    seats[0].discountedReturnFromFirst !== null && seats[1].discountedReturnFromFirst !== null
      ? Number((seats[0].discountedReturnFromFirst + seats[1].discountedReturnFromFirst).toFixed(9))
      : null;

  return {
    id: rollout.id,
    missionKind: setup.mission.kind,
    pointScoring,
    seed: rollout.seed,
    sampleSeed,
    winner: w.winnerArmyId,
    reason: score.reason ?? '',
    endTick: w.tick,
    terminalOffGrid: w.tick % 20 !== 0,
    finalPotential: Number(finalPotential.toFixed(9)),
    terminalPrize,
    exactMatch: firstMismatch === null,
    firstMismatch,
    maxRewardAbsError,
    maxLogitAbsError,
    maxMemoryAbsError,
    undiscountedZeroSumGap,
    discountedZeroSumGap,
    seats,
    trajectoryDigest: digestState(rollout.paths),
  };
}

/** Negative control: swap or shift a nonzero reward and prove the verifier catches it. */
export function runNegativeRewardControl(rollout: WorkerRollout, sampleSeed: number) {
  const mutated = structuredClone(rollout);
  let targetSide: 0 | 1 = 0;
  let targetIdx = -1;
  for (const s of [0, 1] as const) {
    const idx = mutated.paths[s].findIndex((r) => Math.abs(r.reward) > 1e-6);
    if (idx >= 0) {
      targetSide = s;
      targetIdx = idx;
      break;
    }
  }
  assert(targetIdx >= 0, 'Expected at least one nonzero reward for negative control');
  // Shift the nonzero reward to a neighbor (or perturb by +0.01 if single-step).
  const rows = mutated.paths[targetSide];
  if (rows.length > 1) {
    const other = targetIdx === rows.length - 1 ? targetIdx - 1 : targetIdx + 1;
    const tmp = rows[targetIdx].reward;
    rows[targetIdx].reward = rows[other].reward;
    rows[other].reward = tmp;
    if (Math.abs(rows[targetIdx].reward - tmp) < 1e-9) {
      rows[targetIdx].reward += 0.01;
      rows[other].reward -= 0.01;
    }
  } else {
    rows[targetIdx].reward += 0.01;
  }
  const check = verifyRolloutAgainstReplay(mutated, sampleSeed);
  return {
    caughtMutation: !check.exactMatch && check.firstMismatch?.field === 'reward',
    firstMismatch: check.firstMismatch,
  };
}
