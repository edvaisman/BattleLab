/**
 * PR #110 — Roster-Order Sensitivity Audit on Market District & Salt Plain.
 *
 * Reuses #102's tested helper (tools/neon-visibility/study.ts) to test whether
 * reversing team listing order affects the Neural vs Fair comparison on Market
 * District (v3_district) and Salt Plain (neon_salt_plain_standard) under both
 * `current` and `two-list` visibility modes.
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
import { playMatch } from '../neural/match.js';
import { reverseTeamBlocks } from '../neon-neural-transfer/control.js';
import { compact, runPairCounterfactual } from '../neon-visibility/study.js';

const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export const SENSITIVITY_LAYOUTS = ['v3_district', 'neon_salt_plain_standard'] as const;
export type SensitivityLayout = (typeof SENSITIVITY_LAYOUTS)[number];
export type SensitivityMode = 'current' | 'two-list';

export function getSensitivityWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

export function checkInitialPoseParity(id: string, seed: number, neuralSide: ArmyId): {
  poseMatched: boolean;
  normalDigest: string;
  reorderedDigest: string;
} {
  const setup = loadGame(id);
  assert(setup?.mission?.engine === 'command-v1', `Unknown board: ${id}`);
  setup.seed = seed;
  setup.mission.generals = ['fair', 'fair'];
  setup.mission.generals[neuralSide] = 'neural-v1';

  const pose = (game: typeof setup) => {
    const w = new BattleSimulation(game, false);
    return w.formations
      .map((f) => ({
        id: f.id,
        side: f.armyId,
        count: f.initialCount,
        start: digestState(
          w.kinematicsA.slice(4 * f.startAgentIdx, 4 * (f.startAgentIdx + f.initialCount)),
        ),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  };

  const normalDigest = digestState(pose(setup));
  const reorderedDigest = digestState(pose(reverseTeamBlocks(setup)));
  return { poseMatched: normalDigest === reorderedDigest, normalDigest, reorderedDigest };
}

export interface SensitivityRow {
  id: string;
  seed: number;
  neuralSide: ArmyId;
  mode: SensitivityMode;
  poseMatched: boolean;
  identical: boolean;
  firstTick: number | null;
  stage: string;
  group: string | null;
  ticks: number[];
  winners: number[];
  neuralOutcomes: ['win' | 'draw' | 'loss', 'win' | 'draw' | 'loss'];
  points: ([number, number] | null)[];
  reasons: string[];
  digests: string[];
  orders: string[][];
  winnerChanged: boolean;
  scoreChanged: boolean;
  timingChanged: boolean;
  maxScan: number;
}

function outcomeFor(winner: number, neuralSide: ArmyId): 'win' | 'draw' | 'loss' {
  return winner === neuralSide ? 'win' : winner === 1 - neuralSide ? 'loss' : 'draw';
}

export function runSensitivityRow(
  id: string,
  seed: number,
  neuralSide: ArmyId,
  mode: SensitivityMode,
  duplicateControl = false,
): SensitivityRow {
  const pose = duplicateControl
    ? { poseMatched: true }
    : checkInitialPoseParity(id, seed, neuralSide);
  const pair = runPairCounterfactual(id, seed, mode, { neuralSide, duplicateControl });
  const { sight, ...summary } = compact(pair);
  return {
    id,
    seed,
    neuralSide,
    mode,
    poseMatched: pose.poseMatched,
    identical: pair.identical,
    firstTick: summary.firstTick,
    stage: summary.stage,
    group: summary.group,
    ticks: summary.ticks,
    winners: summary.winners,
    neuralOutcomes: [
      outcomeFor(summary.winners[0], neuralSide),
      outcomeFor(summary.winners[1], neuralSide),
    ],
    points: summary.points,
    reasons: summary.reasons,
    digests: summary.digests,
    orders: summary.orders,
    winnerChanged: pair.winnerChanged,
    scoreChanged: pair.scoreChanged,
    timingChanged: pair.timingChanged,
    maxScan: Math.max(...sight.map((m) => m.maxCellScans)),
  };
}

/** Verify current normal-listing run matches ordinary playMatch exactly. */
export function verifyPlayMatchAgreement(id: string, seed: number, neuralSide: ArmyId) {
  const setup = loadGame(id)!;
  setup.seed = seed;
  const pm = playMatch(setup, neuralSide, 'neural-v1', 'fair');
  const row = runSensitivityRow(id, seed, neuralSide, 'current', false);
  const matches =
    pm.winner === row.winners[0] &&
    pm.tick === row.ticks[0] &&
    digestState(pm.points) === digestState(row.points[0]) &&
    pm.digest === row.digests[0] &&
    pm.orders === row.orders[0][neuralSide];
  return {
    id,
    seed,
    neuralSide,
    matchesPlayMatch: matches,
    playMatch: { winner: pm.winner, tick: pm.tick, points: pm.points, digest: pm.digest, orders: pm.orders },
    sensitivityCurrentNormal: {
      winner: row.winners[0],
      tick: row.ticks[0],
      points: row.points[0],
      digest: row.digests[0],
      orders: row.orders[0][neuralSide],
    },
  };
}

/** Compact opening regression: verify tick-20 opening plan and accepted orders match
 *  between normal and reversed team blocks. */
export function verifyOpeningUnchanged(id: string, seed: number, neuralSide: ArmyId) {
  const setup = loadGame(id)!;
  setup.seed = seed;
  setup.mission!.generals = ['fair', 'fair'];
  setup.mission!.generals[neuralSide] = 'neural-v1';

  const runOpening = (game: typeof setup) => {
    const w = new BattleSimulation(game, false);
    while (w.tick < 20) w.step();
    const rec = w.mission!.current.generalDecision!.sides[neuralSide];
    assert.equal(rec.lastReviewTick, 20);
    return {
      planId: rec.planId,
      accepted: rec.recipients
        .filter((r) => r.accepted)
        .map((r) => [r.groupId, r.task, r.post])
        .sort(),
    };
  };

  const normal = runOpening(structuredClone(setup));
  const reordered = runOpening(reverseTeamBlocks(setup));
  return {
    id,
    seed,
    neuralSide,
    openingMatched: digestState(normal) === digestState(reordered),
    normal,
    reordered,
  };
}
