import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  assertDevelopmentSeed,
  getWeightsFingerprint,
  reverseTeamBlocks,
} from '../neon-neural-transfer/control.js';
import { installQueryMode, type QueryMetrics, type VisibilityQueryMode } from './twoListGrid.js';

export interface SingleRunSummary {
  tick: number;
  winner: number;
  reason: string;
  points: [number, number] | null;
  controlTicks: [number, number] | null;
  digest: string;
  ms: number;
  metrics: QueryMetrics;
}

export interface PairCounterfactualResult {
  id: string;
  seed: number;
  mode: VisibilityQueryMode;
  normal: SingleRunSummary;
  reordered: SingleRunSummary;
  firstDivergenceTick: number | null;
  firstDivergenceStage: 'fieldSight' | 'presence' | 'publicPoints' | 'acceptedOrder' | 'none';
  firstDivergenceGroupId: string | null;
  timingChanged: boolean;
  scoreChanged: boolean;
  winnerChanged: boolean;
  identical: boolean;
}

function semanticSightHash(w: BattleSimulation, formIdx: number): string {
  const g = w.mission!.current.groups[formIdx];
  const v = g.field!;
  const aim = v.aim.map((p) => `${Math.round(p.x * 1e5)},${Math.round(p.z * 1e5)}`).join(';');
  const front = v.front
    ? `${Math.round(v.front.x * 1e5)},${Math.round(v.front.z * 1e5)},${v.front.count}`
    : 'none';
  return `${aim}|${front}`;
}

export function runPairCounterfactual(
  id: string,
  seed: number,
  mode: VisibilityQueryMode,
  options: { duplicateControl?: boolean } = {},
): PairCounterfactualResult {
  const base = loadGame(id);
  assert(base?.mission?.engine === 'command-v1', `Expected command-v1 scenario: ${id}`);
  assertDevelopmentSeed(seed);
  base.seed = seed;
  base.mission.generals = ['fair', 'fair'];

  const setupA = structuredClone(base);
  const setupB = options.duplicateControl ? structuredClone(base) : reverseTeamBlocks(base);

  const t0 = performance.now();
  const wA = new BattleSimulation(setupA, false);
  const wB = new BattleSimulation(setupB, false);
  const mA = installQueryMode(wA, mode);
  const mB = installQueryMode(wB, mode);

  const stableIds = wA.formations.map((f) => f.id);
  const idxA = new Map(wA.formations.map((f, i) => [f.id, i]));
  const idxB = new Map(wB.formations.map((f, i) => [f.id, i]));

  let firstDivergenceTick: number | null = null;
  let firstDivergenceStage: PairCounterfactualResult['firstDivergenceStage'] = 'none';
  let firstDivergenceGroupId: string | null = null;

  const limit = base.mission.seconds * 20;
  while ((wA.winnerArmyId < 0 || wB.winnerArmyId < 0) && Math.max(wA.tick, wB.tick) < limit) {
    const both = wA.winnerArmyId < 0 && wB.winnerArmyId < 0;
    if (wA.winnerArmyId < 0) wA.step();
    if (wB.winnerArmyId < 0) wB.step();
    if (!both || firstDivergenceTick !== null) continue;

    // 1. Check field sight
    for (const gid of stableIds) {
      if (semanticSightHash(wA, idxA.get(gid)!) !== semanticSightHash(wB, idxB.get(gid)!)) {
        firstDivergenceTick = wA.tick;
        firstDivergenceStage = 'fieldSight';
        firstDivergenceGroupId = gid;
        break;
      }
    }
    if (firstDivergenceTick !== null) continue;

    // 2. Check presence / alive / post
    for (const gid of stableIds) {
      const iA = idxA.get(gid)!;
      const iB = idxB.get(gid)!;
      const fA = wA.formations[iA];
      const fB = wB.formations[iB];
      const gA = wA.mission!.current.groups[iA];
      const gB = wB.mission!.current.groups[iB];
      if (
        fA.aliveCount !== fB.aliveCount ||
        fA.isRouting !== fB.isRouting ||
        gA.post !== gB.post ||
        (gA.field?.inside ?? 0) !== (gB.field?.inside ?? 0)
      ) {
        firstDivergenceTick = wA.tick;
        firstDivergenceStage = 'presence';
        firstDivergenceGroupId = gid;
        break;
      }
    }
    if (firstDivergenceTick !== null) continue;

    // 3. Check public points
    const ctA = wA.mission!.current.score.controlTicks;
    const ctB = wB.mission!.current.score.controlTicks;
    if (JSON.stringify(ctA) !== JSON.stringify(ctB)) {
      firstDivergenceTick = wA.tick;
      firstDivergenceStage = 'publicPoints';
      continue;
    }

    // 4. Check accepted orders
    for (const side of [0, 1] as const) {
      const rA = wA.mission!.current.generalDecision?.sides[side];
      const rB = wB.mission!.current.generalDecision?.sides[side];
      if (rA?.lastReviewTick === wA.tick || rB?.lastReviewTick === wB.tick) {
        const aAcc = (rA?.recipients ?? []).filter((r) => r.accepted).map((r) => `${r.groupId}:${r.task}:${r.post}`).sort();
        const bAcc = (rB?.recipients ?? []).filter((r) => r.accepted).map((r) => `${r.groupId}:${r.task}:${r.post}`).sort();
        if (JSON.stringify(aAcc) !== JSON.stringify(bAcc)) {
          firstDivergenceTick = wA.tick;
          firstDivergenceStage = 'acceptedOrder';
          break;
        }
      }
    }
  }
  const elapsed = Math.round((performance.now() - t0) * 100) / 100;

  const summarize = (w: BattleSimulation, metrics: QueryMetrics): SingleRunSummary => {
    const s = w.mission!.current.score;
    const ct = s.controlTicks ? ([s.controlTicks[0], s.controlTicks[1]] as [number, number]) : null;
    return {
      tick: w.tick,
      winner: w.winnerArmyId,
      reason: s.reason ?? '',
      points: ct ? (controlPoints(ct) as [number, number]) : null,
      controlTicks: ct,
      digest: w.getStateDigest(),
      ms: Math.round((elapsed / 2) * 100) / 100,
      metrics,
    };
  };

  const normal = summarize(wA, mA);
  const reordered = summarize(wB, mB);
  const timingChanged = normal.tick !== reordered.tick;
  const scoreChanged = JSON.stringify(normal.controlTicks) !== JSON.stringify(reordered.controlTicks);
  const winnerChanged = normal.winner !== reordered.winner;
  const identical = firstDivergenceTick === null && !timingChanged && !scoreChanged && !winnerChanged;

  return {
    id,
    seed,
    mode,
    normal,
    reordered,
    firstDivergenceTick,
    firstDivergenceStage,
    firstDivergenceGroupId,
    timingChanged,
    scoreChanged,
    winnerChanged,
    identical,
  };
}

export function runPerformanceSmoke(id: string, seed: number, ticks: number) {
  const base = loadGame(id);
  assert(base, `Unknown scenario: ${id}`);
  assertDevelopmentSeed(seed);
  base.seed = seed;
  const agents = base.formations.reduce((s, f) => s + f.count, 0);
  const modes: VisibilityQueryMode[] = ['current', 'filter-sight', 'two-list'];
  const results = modes.map((mode) => {
    const w = new BattleSimulation(structuredClone(base), false);
    const metrics = installQueryMode(w, mode);
    const t0 = performance.now();
    for (let t = 0; t < ticks && w.winnerArmyId < 0; t++) w.step();
    const ms = Math.round((performance.now() - t0) * 100) / 100;
    return { ticksRun: w.tick, ms, ...metrics };
  });
  return { id, seed, agents, ticksRequested: ticks, results };
}

export function runVisibilityStudy(options: {
  maps?: string[];
  startSeed?: number;
  count?: number;
} = {}) {
  const maps = options.maps ?? ['neon_reed_crossing', 'neon_valley_seals'];
  const startSeed = options.startSeed ?? 15_000_000;
  const count = options.count ?? 12;
  const seeds = Array.from({ length: count }, (_, i) => startSeed + i);
  for (const s of seeds) assertDevelopmentSeed(s);

  const weights = getWeightsFingerprint();
  const rows: {
    id: string;
    seed: number;
    current: PairCounterfactualResult;
    filterSight: PairCounterfactualResult;
    twoList: PairCounterfactualResult;
    filterSightEffect: 'vanished' | 'moved-later' | 'persisted' | 'already-equal';
    twoListEffect: 'vanished' | 'moved-later' | 'persisted' | 'already-equal';
  }[] = [];

  const classify = (
    base: PairCounterfactualResult,
    alt: PairCounterfactualResult,
  ): 'vanished' | 'moved-later' | 'persisted' | 'already-equal' => {
    if (base.identical && alt.identical) return 'already-equal';
    if (alt.identical) return 'vanished';
    if (
      base.firstDivergenceTick !== null &&
      alt.firstDivergenceTick !== null &&
      alt.firstDivergenceTick > base.firstDivergenceTick
    ) {
      return 'moved-later';
    }
    return 'persisted';
  };

  for (const mapId of maps) {
    for (const seed of seeds) {
      const current = runPairCounterfactual(mapId, seed, 'current');
      const filterSight = runPairCounterfactual(mapId, seed, 'filter-sight');
      const twoList = runPairCounterfactual(mapId, seed, 'two-list');
      rows.push({
        id: mapId,
        seed,
        current,
        filterSight,
        twoList,
        filterSightEffect: classify(current, filterSight),
        twoListEffect: classify(current, twoList),
      });
    }
  }

  const summary = Object.fromEntries(
    maps.map((mapId) => {
      const subset = rows.filter((r) => r.id === mapId);
      const countBy = (key: 'filterSightEffect' | 'twoListEffect') => ({
        vanished: subset.filter((r) => r[key] === 'vanished').length,
        movedLater: subset.filter((r) => r[key] === 'moved-later').length,
        persisted: subset.filter((r) => r[key] === 'persisted').length,
        alreadyEqual: subset.filter((r) => r[key] === 'already-equal').length,
      });
      return [
        mapId,
        {
          seeds: subset.length,
          currentWinnerFlips: subset.filter((r) => r.current.winnerChanged).length,
          filterSightWinnerFlips: subset.filter((r) => r.filterSight.winnerChanged).length,
          twoListWinnerFlips: subset.filter((r) => r.twoList.winnerChanged).length,
          filterSight: countBy('filterSightEffect'),
          twoList: countBy('twoListEffect'),
        },
      ];
    }),
  );

  const duplicateControl = runPairCounterfactual(maps[0], startSeed, 'two-list', { duplicateControl: true });
  const denseSmoke = runPerformanceSmoke('neon_reed_crossing', startSeed, 400);
  const tenKSmoke = runPerformanceSmoke('v3_grand', startSeed, 20);

  return {
    weights,
    maps,
    seeds,
    summary,
    duplicateControl: {
      identical: duplicateControl.identical,
      digestMatch: duplicateControl.normal.digest === duplicateControl.reordered.digest,
    },
    smokes: { denseSmoke, tenKSmoke },
    rows: rows.map((r) => ({
      id: r.id,
      seed: r.seed,
      filterSightEffect: r.filterSightEffect,
      twoListEffect: r.twoListEffect,
      current: {
        firstTick: r.current.firstDivergenceTick,
        stage: r.current.firstDivergenceStage,
        group: r.current.firstDivergenceGroupId,
        ticks: [r.current.normal.tick, r.current.reordered.tick],
        winners: [r.current.normal.winner, r.current.reordered.winner],
        points: [r.current.normal.points, r.current.reordered.points],
        wastedScans: r.current.normal.metrics.wastedScans,
      },
      filterSight: {
        firstTick: r.filterSight.firstDivergenceTick,
        stage: r.filterSight.firstDivergenceStage,
        group: r.filterSight.firstDivergenceGroupId,
        ticks: [r.filterSight.normal.tick, r.filterSight.reordered.tick],
        winners: [r.filterSight.normal.winner, r.filterSight.reordered.winner],
        points: [r.filterSight.normal.points, r.filterSight.reordered.points],
        wastedScans: r.filterSight.normal.metrics.wastedScans,
      },
      twoList: {
        firstTick: r.twoList.firstDivergenceTick,
        stage: r.twoList.firstDivergenceStage,
        group: r.twoList.firstDivergenceGroupId,
        ticks: [r.twoList.normal.tick, r.twoList.reordered.tick],
        winners: [r.twoList.normal.winner, r.twoList.reordered.winner],
        points: [r.twoList.normal.points, r.twoList.reordered.points],
        wastedScans: r.twoList.normal.metrics.wastedScans,
        extraBytes: r.twoList.normal.metrics.extraBytes,
      },
    })),
  };
}
