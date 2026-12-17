import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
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
  orders: string[];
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
  const aim = v.aim.map((p) => [p.x, p.z]);
  const f = v.front,
    c = g.contact;
  const front = f && [f.x, f.z, f.count, f.firing, f.distance];
  const contact = c && [w.formations[c.group]?.id, c.seen, c.tick, c.x, c.z];
  return JSON.stringify([aim, front, contact]);
}

// Match the order identity used by #100, including destinations and partners.
type History = (string | number)[][][];
function accepted(w: BattleSimulation, history: History) {
  const jobs: (string | number)[][] = [];
  for (const side of [0, 1] as const) {
    const review = w.mission!.current.generalDecision?.sides[side];
    if (review?.lastReviewTick !== w.tick) continue;
    assert(!review.neuralFallback);
    for (const r of review.recipients) {
      if (!r.accepted) continue;
      const g = w.mission!.current.groups[r.groupIndex];
      const job = [
        w.tick,
        r.groupId,
        r.task,
        r.post,
        g.goalX,
        g.goalZ,
        w.formations[g.field!.order.partner]?.id ?? '',
      ];
      history[side].push(job);
      jobs.push([side, ...job]);
    }
  }
  return jobs;
}

export function runPairCounterfactual(
  id: string,
  seed: number,
  mode: VisibilityQueryMode,
  options: { duplicateControl?: boolean; neuralSide?: 0 | 1 | 'both' } = {},
): PairCounterfactualResult {
  const base = loadGame(id);
  assert(base?.mission?.engine === 'command-v1', `Expected command-v1 scenario: ${id}`);
  assertDevelopmentSeed(seed);
  base.seed = seed;
  base.mission.generals = ['fair', 'fair'];
  if (options.neuralSide === 'both') base.mission.generals = ['neural-v1', 'neural-v1'];
  else if (options.neuralSide !== undefined) base.mission.generals[options.neuralSide] = 'neural-v1';

  const setupA = structuredClone(base);
  const setupB = options.duplicateControl ? structuredClone(base) : reverseTeamBlocks(base);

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

  const ordersA: History = [[], []],
    ordersB: History = [[], []];
  const limit = base.mission.seconds * 20;
  while ((wA.winnerArmyId < 0 || wB.winnerArmyId < 0) && Math.max(wA.tick, wB.tick) < limit) {
    const advancingA = wA.winnerArmyId < 0,
      advancingB = wB.winnerArmyId < 0;
    const both = advancingA && advancingB;
    if (advancingA) wA.step();
    if (advancingB) wB.step();
    const aJobs = advancingA ? accepted(wA, ordersA) : [];
    const bJobs = advancingB ? accepted(wB, ordersB) : [];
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

    // 4. Compare all accepted jobs at the exact dispatch tick.
    if (JSON.stringify(aJobs) !== JSON.stringify(bJobs)) {
      firstDivergenceTick = wA.tick;
      firstDivergenceStage = 'acceptedOrder';
    }
  }

  const summarize = (w: BattleSimulation, metrics: QueryMetrics, orders: History): SingleRunSummary => {
    assert(w.winnerArmyId >= 0 && w.mission!.current.score.reason, 'Missing official result');
    assert.equal(metrics.entriesScanned, metrics.entriesDelivered + metrics.wastedScans);
    if (mode !== 'filter-sight') assert(metrics.maxCellScans <= 6);
    const s = w.mission!.current.score;
    const ct = s.controlTicks ? ([s.controlTicks[0], s.controlTicks[1]] as [number, number]) : null;
    return {
      tick: w.tick,
      winner: w.winnerArmyId,
      reason: s.reason ?? '',
      points: ct ? (controlPoints(ct) as [number, number]) : null,
      controlTicks: ct,
      digest: w.getStateDigest(),
      orders: orders.map((jobs) => digestState(jobs)),
      metrics,
    };
  };

  const normal = summarize(wA, mA, ordersA);
  const reordered = summarize(wB, mB, ordersB);
  const timingChanged = normal.tick !== reordered.tick;
  const scoreChanged = JSON.stringify(normal.controlTicks) !== JSON.stringify(reordered.controlTicks);
  const winnerChanged = normal.winner !== reordered.winner;
  const identical =
    firstDivergenceTick === null &&
    normal.reason === reordered.reason &&
    JSON.stringify(normal.orders) === JSON.stringify(reordered.orders) &&
    !timingChanged &&
    !scoreChanged &&
    !winnerChanged;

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
  assert(Number.isSafeInteger(ticks) && ticks > 0, 'Expected positive smoke tick count');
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

export function compact(pair: PairCounterfactualResult) {
  const worlds = [pair.normal, pair.reordered];
  return {
    firstTick: pair.firstDivergenceTick,
    stage: pair.firstDivergenceStage,
    group: pair.firstDivergenceGroupId,
    ticks: worlds.map((w) => w.tick),
    winners: worlds.map((w) => w.winner),
    points: worlds.map((w) => w.points),
    reasons: worlds.map((w) => w.reason),
    digests: worlds.map((w) => w.digest),
    orders: worlds.map((w) => w.orders),
    sight: worlds.map((w) => w.metrics),
  };
}

export function runVisibilityStudy(
  options: {
    maps?: string[];
    startSeed?: number;
    count?: number;
  } = {},
) {
  const maps = options.maps ?? ['neon_reed_crossing', 'neon_valley_seals'];
  const startSeed = options.startSeed ?? 15_000_000;
  const count = options.count ?? 12;
  assert(maps.length > 0 && new Set(maps).size === maps.length);
  assert(Number.isInteger(count) && count > 0 && count <= 1000000);
  assertDevelopmentSeed(startSeed);
  assertDevelopmentSeed(startSeed + count - 1);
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
      for (const key of ['normal', 'reordered'] as const) {
        assert.equal(
          filterSight[key].digest,
          twoList[key].digest,
          'Sight treatments disagree for the same roster',
        );
        assert.deepEqual(filterSight[key].orders, twoList[key].orders);
      }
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
      current: compact(r.current),
      filterSight: compact(r.filterSight),
      twoList: compact(r.twoList),
    })),
  };
}
