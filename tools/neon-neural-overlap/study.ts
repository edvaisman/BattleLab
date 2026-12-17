/**
 * PR #113 — Offline Counterfactual Harness for Stable Crowd-Separation Overlap Key.
 *
 * Copies `packages/simulation-core/src` into an isolated throwaway temp directory,
 * verifies exact source anchors (throwing on any unexpected engine change), patches
 * ONLY the near-overlap micro-nudge direction key in `BattleSimulation.ts` to use a
 * setup-computed dense A-then-B index (`overlapIdentity[i]`) preserving each team's
 * internal formation order, and evaluates normal vs team-block-reversed listings on
 * Market District (`15500001` both seats, plus `15500000` and `15500002` controls),
 * duplicate control, no-overlap negative control, and a 1e-4 threshold regression.
 *
 * Diagnostic-only: never modifies the repository engine, weights, or replay semantics.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ArmyId, ScenarioV1 } from '@battlelab/scenario-schema';
import {
  BattleSimulation as CurrentBattleSimulation,
  controlPoints,
  digestState,
} from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SIM_SRC_DIR = join(REPO_ROOT, 'packages/simulation-core/src');
const WEIGHTS_PATH = join(SIM_SRC_DIR, 'v3/neural/weights.json');

const FIELD_ANCHOR =
  '  readonly identityPacked: Uint32Array; // packed army/unit/formation/variant/lifecycle';
const SPAWN_ANCHOR = '    this.spawnFormations();';
const OVERLAP_ANCHOR = '                const ang = (((i * 2654435761) >>> 0) % 360) * (Math.PI / 180);';

export type SimCtor = typeof CurrentBattleSimulation;

export interface IsolatedEngineHandle {
  BattleSimulation: SimCtor;
  sourceSha256: string;
  tempDir: string;
  cleanup: () => void;
}

export function getOverlapWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

function replaceExactlyOnce(source: string, anchor: string, replacement: string, label: string): string {
  const first = source.indexOf(anchor);
  assert(first >= 0, `Source guard failed: missing anchor (${label})`);
  const second = source.indexOf(anchor, first + anchor.length);
  assert(second < 0, `Source guard failed: multiple matches for anchor (${label})`);
  return source.slice(0, first) + replacement + source.slice(first + anchor.length);
}

/** Patch a BattleSimulation.ts source string in memory with strict anchor guards. */
export function patchOverlapSource(source: string): string {
  let out = replaceExactlyOnce(
    source,
    FIELD_ANCHOR,
    `${FIELD_ANCHOR}\n  readonly overlapIdentity: Int32Array;\n  overlapTriggerCount = 0;`,
    'identityPacked field',
  );
  out = replaceExactlyOnce(
    out,
    SPAWN_ANCHOR,
    `${SPAWN_ANCHOR}
    this.overlapIdentity = new Int32Array(this.agentCount);
    let denseOverlapIdx = 0;
    for (const army of [0, 1] as const) {
      for (let fi = 0; fi < this.formations.length; fi++) {
        const form = this.formations[fi];
        if (form.armyId !== army) continue;
        for (let s = 0; s < form.initialCount; s++) {
          this.overlapIdentity[form.startAgentIdx + s] = denseOverlapIdx++;
        }
      }
    }`,
    'spawnFormations call',
  );
  out = replaceExactlyOnce(
    out,
    OVERLAP_ANCHOR,
    `                this.overlapTriggerCount++;
                const ang = (((this.overlapIdentity[i] * 2654435761) >>> 0) % 360) * (Math.PI / 180);`,
    'near-overlap micro-nudge angle',
  );
  return out;
}

/** Build and load an isolated throwaway copy of simulation-core with the overlap remedy. */
export async function loadCounterfactualEngine(): Promise<IsolatedEngineHandle> {
  // Stay inside this worktree for the Vite loader, even when dependencies
  // are symlinked into a separate checkout. Reuse the package's own resolution.
  const cacheBase = join(REPO_ROOT, 'packages/simulation-core/.vite');
  mkdirSync(cacheBase, { recursive: true });
  const tempDir = mkdtempSync(join(cacheBase, 'battlelab-neon-overlap-'));
  const cleanup = () => rmSync(tempDir, { recursive: true, force: true });
  try {
    const srcCopy = join(tempDir, 'src');
    cpSync(SIM_SRC_DIR, srcCopy, { recursive: true });

    const simPath = join(srcCopy, 'BattleSimulation.ts');
    const originalSource = readFileSync(simPath, 'utf8');
    const sourceSha256 = createHash('sha256').update(originalSource).digest('hex');
    assert.equal(
      sourceSha256,
      '5c1ad419766f1fda40cbe86dc38d4dded3f085f94cc772e8e76ec907691bd5d3',
      'Unexpected BattleSimulation source',
    );
    const patched = patchOverlapSource(originalSource);
    writeFileSync(simPath, patched, 'utf8');

    const modUrl = pathToFileURL(simPath).href;
    const mod = (await import(/* @vite-ignore */ modUrl)) as { BattleSimulation: SimCtor };
    return {
      BattleSimulation: mod.BattleSimulation,
      sourceSha256,
      tempDir,
      cleanup,
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export function buildScenario(
  boardId: string,
  seed: number,
  neuralSeat: ArmyId,
  reversed: boolean,
): ScenarioV1 {
  assert(
    Number.isSafeInteger(seed) && seed >= 15_500_000 && seed <= 15_500_005,
    'Expected a #110 development seed',
  );
  assert(boardId === 'v3_district' || boardId === 'neon_salt_plain_standard');
  assert(neuralSeat === 0 || neuralSeat === 1);
  const setup = loadGame(boardId);
  assert(setup?.mission?.engine === 'command-v1', `Unknown board: ${boardId}`);
  setup.seed = seed;
  setup.mission.generals = neuralSeat === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
  if (reversed) {
    setup.formations.sort((a, b) => b.armyId - a.armyId);
  }
  return setup;
}

export interface ResidualDiscrepancy {
  tick: number;
  kind: 'pose' | 'order' | 'finish';
  groupId?: string;
  ordinal?: number;
  maxDelta?: number;
  detail: string;
}

export interface SingleRunSummary {
  winner: number;
  reason: string;
  endTick: number;
  points: [number, number] | null;
  rawDigest: string;
  acceptedOrderCount: number;
  ordersDigest: string;
  overlapTriggerCount: number | null;
}

export interface PairedListingComparison {
  boardId: string;
  seed: number;
  neuralSeat: ArmyId;
  mode: 'current' | 'counterfactual';
  normal: SingleRunSummary;
  swapped: SingleRunSummary;
  winnerMatches: boolean;
  pointsMatch: boolean;
  endTickMatches: boolean;
  ordersMatch: boolean;
  posesMatchedThroughout: boolean;
  firstResidualDiscrepancy: ResidualDiscrepancy | null;
}

function collectAcceptedOrders(w: CurrentBattleSimulation, out: (string | number)[][]) {
  const state = w.mission?.current;
  if (!state?.generalDecision) return;
  for (const side of [0, 1] as const) {
    const rec = state.generalDecision.sides[side];
    if (rec?.lastReviewTick !== w.tick) continue;
    for (const r of rec.recipients) {
      if (!r.accepted) continue;
      const g = state.groups[r.groupIndex];
      out.push([w.tick, side, r.groupId, r.task, r.post, g.goalX, g.goalZ]);
    }
  }
}

function comparePosesByStableGroup(
  normal: CurrentBattleSimulation,
  swapped: CurrentBattleSimulation,
): ResidualDiscrepancy | null {
  const swapById = new Map(swapped.formations.map((f) => [f.id, f]));
  for (const nf of normal.formations) {
    const sf = swapById.get(nf.id);
    assert(sf && sf.initialCount === nf.initialCount, `Missing formation ${nf.id}`);
    for (let s = 0; s < nf.initialCount; s++) {
      const ni = (nf.startAgentIdx + s) * 4;
      const si = (sf.startAgentIdx + s) * 4;
      for (let k = 0; k < 4; k++) {
        const a = normal.kinematicsA[ni + k];
        const b = swapped.kinematicsA[si + k];
        if (a !== b) {
          return {
            tick: normal.tick,
            kind: 'pose',
            groupId: nf.id,
            ordinal: s,
            maxDelta: Math.abs(a - b),
            detail: `kinematicsA[${k}] ${a} vs ${b}`,
          };
        }
      }
    }
  }
  return null;
}

/** Run normal and team-block-reversed simulations side-by-side to official finish,
 *  checking per-tick poses by (groupId, ordinal) and accepted orders. */
export function runPairedComparison(
  SimClass: SimCtor,
  mode: 'current' | 'counterfactual',
  boardId: string,
  seed: number,
  neuralSeat: ArmyId,
): PairedListingComparison {
  const sNorm = buildScenario(boardId, seed, neuralSeat, false);
  const sSwap = buildScenario(boardId, seed, neuralSeat, true);
  const wNorm = new SimClass(sNorm, false);
  const wSwap = new SimClass(sSwap, false);

  const normOrders: (string | number)[][] = [];
  const swapOrders: (string | number)[][] = [];
  const limit = sNorm.mission!.seconds * 20;
  let firstResidual: ResidualDiscrepancy | null = comparePosesByStableGroup(wNorm, wSwap);
  let posesAgree = firstResidual === null;

  while ((wNorm.winnerArmyId < 0 && wNorm.tick < limit) || (wSwap.winnerArmyId < 0 && wSwap.tick < limit)) {
    const priorCount = normOrders.length;
    if (wNorm.winnerArmyId < 0 && wNorm.tick < limit) {
      wNorm.step();
      collectAcceptedOrders(wNorm, normOrders);
    }
    if (wSwap.winnerArmyId < 0 && wSwap.tick < limit) {
      wSwap.step();
      collectAcceptedOrders(wSwap, swapOrders);
    }
    if (wNorm.tick === wSwap.tick) {
      if (posesAgree) {
        const mismatch = comparePosesByStableGroup(wNorm, wSwap);
        if (mismatch) {
          firstResidual ??= mismatch;
          posesAgree = false;
        }
      }
      if (
        firstResidual === null &&
        (normOrders.length !== swapOrders.length ||
          (priorCount !== normOrders.length &&
            digestState(normOrders.slice(priorCount)) !== digestState(swapOrders.slice(priorCount))))
      ) {
        firstResidual = { tick: wNorm.tick, kind: 'order', detail: 'Accepted recipients or targets differ' };
      }
    }
  }

  const summarize = (w: CurrentBattleSimulation, orders: (string | number)[][]): SingleRunSummary => {
    const score = w.mission!.current.score;
    assert(w.winnerArmyId >= 0 && score.reason, 'Expected an official finish');
    const pts = score.controlTicks ? controlPoints(score.controlTicks) : null;
    const tc = (w as unknown as { overlapTriggerCount?: number }).overlapTriggerCount;
    return {
      winner: w.winnerArmyId,
      reason: score.reason ?? 'unknown',
      endTick: w.tick,
      points: pts ? [Number(pts[0].toFixed(1)), Number(pts[1].toFixed(1))] : null,
      rawDigest: w.getStateDigest(),
      acceptedOrderCount: orders.length,
      ordersDigest: digestState(orders),
      overlapTriggerCount: typeof tc === 'number' ? tc : null,
    };
  };

  const normal = summarize(wNorm, normOrders);
  const swapped = summarize(wSwap, swapOrders);

  if (
    firstResidual === null &&
    (normal.winner !== swapped.winner ||
      normal.endTick !== swapped.endTick ||
      normal.reason !== swapped.reason ||
      normal.ordersDigest !== swapped.ordersDigest ||
      JSON.stringify(normal.points) !== JSON.stringify(swapped.points))
  ) {
    firstResidual = {
      tick: Math.min(normal.endTick, swapped.endTick),
      kind: 'finish',
      detail: `winner ${normal.winner}/${swapped.winner}, tick ${normal.endTick}/${swapped.endTick}, pts ${JSON.stringify(normal.points)}/${JSON.stringify(swapped.points)}`,
    };
  }

  return {
    boardId,
    seed,
    neuralSeat,
    mode,
    normal,
    swapped,
    winnerMatches: normal.winner === swapped.winner,
    pointsMatch: JSON.stringify(normal.points) === JSON.stringify(swapped.points),
    endTickMatches: normal.endTick === swapped.endTick,
    ordersMatch: normal.ordersDigest === swapped.ordersDigest,
    posesMatchedThroughout: posesAgree && normal.endTick === swapped.endTick,
    firstResidualDiscrepancy: firstResidual,
  };
}

/** Focused tick-673 regression on District 15500001 B (distance 0.00009757 m <= 1e-4)
 *  plus a synthetic coincident-pair (d = 0) regression under team-block reversal. */
export function runThresholdRegressions(CounterfactualSim: SimCtor) {
  function runTick673(SimClass: SimCtor, reversed: boolean) {
    const setup = buildScenario('v3_district', 15_500_001, 1, reversed);
    const w = new SimClass(setup, false);
    const f = w.formations.find((g) => g.id === 'side0_2')!;
    const i = f.startAgentIdx + 3;
    const j = f.startAgentIdx + 6;
    const pose = (m: number) => [...w.kinematicsA.slice(m * 4, m * 4 + 4)];
    while (w.tick < 672) w.step();
    const start = pose(i);
    const other = pose(j);
    const distance = Math.hypot(start[0] - other[0], start[1] - other[1]);
    w.step();
    return { i, j, distance, end: pose(i) };
  }

  const curNorm = runTick673(CurrentBattleSimulation, false);
  const curSwap = runTick673(CurrentBattleSimulation, true);
  const cfNorm = runTick673(CounterfactualSim, false);
  const cfSwap = runTick673(CounterfactualSim, true);

  // Synthetic coincident-pair (d = 0) regression on Salt Plain with forced exact overlap on tick 0.
  function runCoincidentPair(SimClass: SimCtor, reversed: boolean) {
    const setup = buildScenario('neon_salt_plain_standard', 15_500_000, 0, reversed);
    const w = new SimClass(setup, false);
    const f = w.formations.find((g) => g.armyId === 0)!;
    const i = f.startAgentIdx + 0;
    const j = f.startAgentIdx + 1;
    // Place member j exactly coincident with member i (distance = 0 <= 1e-4) and rebuild grid.
    w.kinematicsA[j * 4] = w.kinematicsA[i * 4];
    w.kinematicsA[j * 4 + 1] = w.kinematicsA[i * 4 + 1];
    w.grid.rebuild(w.kinematicsA, w.identityPacked, w.agentCount, w.mission?.carried);
    w.step();
    return {
      i,
      end: [...w.kinematicsA.slice(i * 4, i * 4 + 4)],
      overlapTriggers: (w as unknown as { overlapTriggerCount?: number }).overlapTriggerCount ?? null,
    };
  }

  const synCurNorm = runCoincidentPair(CurrentBattleSimulation, false);
  const synCurSwap = runCoincidentPair(CurrentBattleSimulation, true);
  const synCfNorm = runCoincidentPair(CounterfactualSim, false);
  const synCfSwap = runCoincidentPair(CounterfactualSim, true);

  return {
    districtTick673: {
      distance: curNorm.distance,
      currentNormalVsSwappedEqual: digestState(curNorm.end) === digestState(curSwap.end),
      counterfactualPreservesNormal: digestState(cfNorm.end) === digestState(curNorm.end),
      counterfactualNormalVsSwappedEqual: digestState(cfNorm.end) === digestState(cfSwap.end),
      curNormEnd: curNorm.end,
      curSwapEnd: curSwap.end,
      cfNormEnd: cfNorm.end,
      cfSwapEnd: cfSwap.end,
    },
    syntheticCoincidentPair: {
      currentNormalVsSwappedEqual: digestState(synCurNorm.end) === digestState(synCurSwap.end),
      counterfactualPreservesNormal: digestState(synCfNorm.end) === digestState(synCurNorm.end),
      counterfactualNormalVsSwappedEqual: digestState(synCfNorm.end) === digestState(synCfSwap.end),
      counterfactualOverlapTriggers: synCfNorm.overlapTriggers,
    },
  };
}
