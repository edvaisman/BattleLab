/**
 * PR #114 — Equal-Opening Comparison of Frozen Training Starts (173, 174, 175).
 *
 * Compares all three update-40 training starts (173 shipped, 174 & 175 offline)
 * on Market District (`v3_district`) across 8 fresh development seeds
 * (15700000..15700007), both seats vs reports-only `fair`, under two matched
 * tick-20 openings (`keep` and `reinforce`) = 96 games total.
 *
 * Each actor keeps its own ordinary first GRU transition at tick 20 and resumes
 * its own greedy policy and memory from tick 120 onward. Never shares hidden
 * state across actors. Never modifies actor files, ledger, or engine.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { sources as REPLICATION_SOURCES } from '../../benchmarks/v3/neural/replication.json';
import { GENERAL_INITIAL_REVIEW } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import {
  greedy,
  parseModel,
  type Model,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';
import { playMatch } from '../neural/match.js';

export const START_IDS = [173, 174, 175] as const;
export type StartId = (typeof START_IDS)[number];

export const OPENINGS = ['keep', 'reinforce'] as const;
export type ForcedOpening = (typeof OPENINGS)[number];

export const STARTS_BOARD = 'v3_district';
export const STARTS_FIRST_SEED = 15_700_000;
export const STARTS_SEED_COUNT = 8;

const ACTOR_URLS: Record<StartId, URL> = {
  173: new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
  174: new URL('./174-40.json', import.meta.url),
  175: new URL('./175-40.json', import.meta.url),
};

export interface LoadedActor {
  start: StartId;
  checksum: string;
  model: Model;
}

const actorCache = new Map<StartId, LoadedActor>();

export function loadVerifiedActors(): Record<StartId, LoadedActor> {
  for (const start of START_IDS) {
    if (actorCache.has(start)) continue;
    const bytes = readFileSync(ACTOR_URLS[start]);
    const checksum = createHash('sha256').update(bytes).digest('hex');
    const key = `${start}-40` as keyof typeof REPLICATION_SOURCES;
    assert.equal(
      checksum,
      REPLICATION_SOURCES[key],
      `Checksum mismatch for actor ${start}-40: got ${checksum}`,
    );
    const model = parseModel(JSON.parse(bytes.toString('utf8')));
    actorCache.set(start, { start, checksum, model });
  }
  return {
    173: actorCache.get(173)!,
    174: actorCache.get(174)!,
    175: actorCache.get(175)!,
  };
}

export interface DispatchEvent {
  tick: number;
  planId: string;
  goal: string;
  accepted: Array<{ groupId: string; task: string; post: number; x: number; z: number }>;
}

export interface StartGameResult {
  seed: number;
  side: ArmyId;
  start: StartId;
  forcedOpening: ForcedOpening;
  nativeOpening: string;
  missingForcedOption: boolean;
  winner: number;
  outcome: 'neural' | 'fair' | 'draw';
  reason: string;
  endTick: number;
  points: [number, number] | null;
  neuralPointDiff: number;
  acceptedOrders: number;
  fairAcceptedOrders: number;
  tick20Accepted: Array<{
    groupId: string;
    task: string;
    post: number;
    x: number;
    z: number;
    lock: string | null;
  }>;
  digest: string;
  normalizedDigest: string;
  dispatches: DispatchEvent[];
}

function normalizedSnapshotDigest(
  w: BattleSimulation,
  side: ArmyId,
): {
  rawDigest: string;
  normalizedDigest: string;
  fingerprint: string;
} {
  const rawDigest = w.getStateDigest();
  const snap = w.captureSnapshot();
  const rec = snap.mission?.generalDecision?.sides[side];
  const fp = rec?.neuralFingerprint ?? '';
  if (rec) rec.neuralFingerprint = '__NORMALIZED__';
  return { rawDigest, normalizedDigest: digestState(snap), fingerprint: fp };
}

export function runForcedOpeningGame(
  boardId: string,
  seed: number,
  side: ArmyId,
  start: StartId,
  forcedOpening: ForcedOpening,
): StartGameResult {
  const actors = loadVerifiedActors();
  const { model } = actors[start];
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Unknown board: ${boardId}`);
  game.seed = seed;
  game.mission.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];

  let nativeOpening = 'none';
  let missingForcedOption = false;

  const select: Sampler = (team, tick, obs, previous, plans) => {
    assert.equal(team, side);
    const pred = greedy(model, obs, previous);
    if (tick === GENERAL_INITIAL_REVIEW) {
      nativeOpening = plans[pred.index] ?? 'none';
      const forcedIdx = plans.indexOf(forcedOpening);
      if (forcedIdx < 0) {
        missingForcedOption = true;
        return pred;
      }
      // Preserve the actor's own ordinary first GRU transition (`pred.memory`).
      return { ...pred, index: forcedIdx };
    }
    return pred;
  };

  const w = new BattleSimulation(game, false, undefined, select);
  const state = w.mission!.current;
  const limit = game.mission.seconds * 20;

  let acceptedOrders = 0;
  let fairAcceptedOrders = 0;
  const tick20Accepted: StartGameResult['tick20Accepted'] = [];
  const dispatches: DispatchEvent[] = [];

  while (w.winnerArmyId === -1 && w.tick < limit) {
    w.step();
    for (const team of [0, 1] as const) {
      const rec = state.generalDecision?.sides[team];
      if (rec?.lastReviewTick !== w.tick) continue;
      if (team === side) {
        assert.equal(rec.neuralFallback, false);
        const acc = rec.recipients
          .filter((r) => r.accepted)
          .map((r) => {
            const g = state.groups[r.groupIndex];
            return {
              groupId: r.groupId,
              task: r.task,
              post: r.post,
              x: g.goalX,
              z: g.goalZ,
            };
          });
        acceptedOrders += acc.length;
        if (w.tick === GENERAL_INITIAL_REVIEW) {
          for (const r of rec.recipients) {
            if (!r.accepted) continue;
            const g = state.groups[r.groupIndex];
            tick20Accepted.push({
              groupId: r.groupId,
              task: r.task,
              post: r.post,
              x: g.goalX,
              z: g.goalZ,
              lock: g.lock ?? null,
            });
          }
        } else if (acc.length > 0) {
          dispatches.push({
            tick: w.tick,
            planId: rec.planId,
            goal: rec.neuralProposal?.goal ?? rec.planId,
            accepted: acc,
          });
        }
      } else {
        fairAcceptedOrders += rec.recipients.filter((r) => r.accepted).length;
      }
    }
  }

  assert(w.winnerArmyId >= 0 && state.score.reason, 'No official finish');
  const fin = normalizedSnapshotDigest(w, side);
  if (fin.fingerprint !== '') assert.equal(fin.fingerprint, 'offline');
  const pts = state.score.controlTicks ? controlPoints(state.score.controlTicks) : null;
  const roundedPts: [number, number] | null = pts
    ? [Number(pts[0].toFixed(1)), Number(pts[1].toFixed(1))]
    : null;
  const diff = roundedPts ? roundedPts[side] - roundedPts[1 - side] : 0;
  const outcome: StartGameResult['outcome'] =
    w.winnerArmyId === side ? 'neural' : w.winnerArmyId === 1 - side ? 'fair' : 'draw';

  return {
    seed,
    side,
    start,
    forcedOpening,
    nativeOpening,
    missingForcedOption,
    winner: w.winnerArmyId,
    outcome,
    reason: state.score.reason!,
    endTick: w.tick,
    points: roundedPts,
    neuralPointDiff: Number(diff.toFixed(1)),
    acceptedOrders,
    fairAcceptedOrders,
    tick20Accepted,
    digest: fin.rawDigest,
    normalizedDigest: fin.normalizedDigest,
    dispatches,
  };
}

/** Verify native arms against unmodified playMatch on given seeds, 173 vs deployment
 *  (allowing only sampler fingerprint), tick-20 no-lock eligibility, and Salt Plain no-release. */
export function runStartsVerificationControls(seeds: number[] = [15_700_000, 15_700_001]) {
  const actors = loadVerifiedActors();
  const nativeChecks = [];

  for (const seed of seeds) {
    for (const side of [0, 1] as const) {
      const baseGame = loadGame(STARTS_BOARD)!;
      baseGame.seed = seed;

      // Deployment check for 173
      const depSetup = structuredClone(baseGame);
      depSetup.mission!.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
      const depSim = new BattleSimulation(depSetup, false);
      const limit = depSetup.mission!.seconds * 20;
      while (depSim.winnerArmyId === -1 && depSim.tick < limit) depSim.step();
      const depFin = normalizedSnapshotDigest(depSim, side);
      assert(depFin.fingerprint && depFin.fingerprint !== 'offline');

      for (const start of START_IDS) {
        const nativeArm: ForcedOpening = start === 173 ? 'reinforce' : 'keep';
        const run = runForcedOpeningGame(STARTS_BOARD, seed, side, start, nativeArm);
        const pm = playMatch(baseGame, side, actors[start].model, 'fair');
        const matchesPlayMatch = run.digest === pm.digest && run.winner === pm.winner;
        const matchesDeployment = start === 173 ? run.normalizedDigest === depFin.normalizedDigest : null;
        nativeChecks.push({
          seed,
          side,
          start,
          nativeArm,
          observedNativeOpening: run.nativeOpening,
          matchesPlayMatch,
          matchesDeployment,
          tick20AcceptedCount: run.tick20Accepted.length,
          allTick20Unlocked: run.tick20Accepted.every((r) => r.lock === null),
        });
      }
    }
  }

  // Salt Plain negative control: no eligible reinforce at tick 20.
  const saltKeep = runForcedOpeningGame('neon_salt_plain_standard', 15_700_000, 0, 173, 'reinforce');
  return {
    checksums: {
      173: actors[173].checksum,
      174: actors[174].checksum,
      175: actors[175].checksum,
    },
    allNativeMatchPlayMatch: nativeChecks.every((c) => c.matchesPlayMatch),
    all173MatchDeployment: nativeChecks
      .filter((c) => c.start === 173)
      .every((c) => c.matchesDeployment === true),
    allTick20Unlocked: nativeChecks.every((c) => c.allTick20Unlocked),
    nativeChecks,
    saltPlainNoReleaseControl: {
      boardId: 'neon_salt_plain_standard',
      seed: 15_700_000,
      missingForcedOption: saltKeep.missingForcedOption,
      nativeOpening: saltKeep.nativeOpening,
      tick20AcceptedCount: saltKeep.tick20Accepted.length,
    },
  };
}

/** Find the first differing dispatch after tick 20 between two runs under a matched opening. */
export function findFirstDifferingDispatch(a: StartGameResult, b: StartGameResult) {
  const maxLen = Math.max(a.dispatches.length, b.dispatches.length);
  for (let i = 0; i < maxLen; i++) {
    const da = a.dispatches[i] ?? null;
    const db = b.dispatches[i] ?? null;
    const key = (d: DispatchEvent | null) => d && [d.tick, d.accepted];
    if (digestState(key(da)) !== digestState(key(db))) {
      return { index: i, a: da, b: db };
    }
  }
  return null;
}

export function runStartsStudy(firstSeed = STARTS_FIRST_SEED, count = STARTS_SEED_COUNT) {
  assert(firstSeed >= 15_700_000 && firstSeed + count - 1 <= 15_999_999, 'Seeds outside dev split');
  const results: StartGameResult[] = [];
  for (let i = 0; i < count; i++) {
    const seed = firstSeed + i;
    for (const side of [0, 1] as const) {
      for (const opening of OPENINGS) {
        const rows = START_IDS.map((start) => runForcedOpeningGame(STARTS_BOARD, seed, side, start, opening));
        for (const row of rows) {
          assert(!row.missingForcedOption && row.tick20Accepted.every((a) => a.lock === null));
          assert.equal(row.tick20Accepted.length, opening === 'reinforce' ? 4 : 0);
          assert.deepEqual(row.tick20Accepted, rows[0].tick20Accepted);
        }
        results.push(...rows);
      }
    }
  }
  return results;
}

/** Fast tick-20 opening verification (no full game): verifies native openings,
 *  forced keep/reinforce assignments, targets, and no-lock eligibility for both seats. */
export function verifyTick20Openings(seed: number) {
  const actors = loadVerifiedActors();
  const rows = [];
  for (const side of [0, 1] as const) {
    for (const start of START_IDS) {
      for (const forcedOpening of OPENINGS) {
        const game = loadGame(STARTS_BOARD)!;
        game.seed = seed;
        game.mission!.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
        let nativeOpening = 'none';
        const select: Sampler = (team, tick, obs, previous, plans) => {
          assert.equal(team, side);
          const pred = greedy(actors[start].model, obs, previous);
          if (tick === GENERAL_INITIAL_REVIEW) {
            nativeOpening = plans[pred.index] ?? 'none';
            const idx = plans.indexOf(forcedOpening);
            assert(idx >= 0, `Missing ${forcedOpening}`);
            return { ...pred, index: idx };
          }
          return pred;
        };
        const w = new BattleSimulation(game, false, undefined, select);
        while (w.tick < GENERAL_INITIAL_REVIEW) w.step();
        const state = w.mission!.current;
        const rec = state.generalDecision!.sides[side];
        const accepted = rec.recipients
          .filter((r) => r.accepted)
          .map((r) => {
            const g = state.groups[r.groupIndex];
            return {
              groupId: r.groupId,
              task: r.task,
              post: r.post,
              x: g.goalX,
              z: g.goalZ,
              lock: g.lock ?? null,
            };
          });
        rows.push({ side, start, forcedOpening, nativeOpening, accepted });
      }
    }
  }
  return rows;
}
