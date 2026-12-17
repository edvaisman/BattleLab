import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ArmyId, GeneralMode, ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { playMatch, type Player } from '../neural/match.js';

export type MatchupKind = 'neural-vs-fair' | 'fair-vs-fair' | 'neural-vs-neural';
export type DivergenceStage =
  | 'fieldSight'
  | 'observation'
  | 'decision'
  | 'acceptedJob'
  | 'presence'
  | 'publicPoints';

export interface StageDivergence {
  stage: DivergenceStage;
  tick: number;
  groupId?: string;
  side?: ArmyId;
  summary: string;
  normal: unknown;
  reordered: unknown;
}

export interface AcceptedOrderRecord {
  tick: number;
  side: ArmyId;
  groupId: string;
  task: string;
  post: number;
  reason: string;
}

export interface DivergenceTrace {
  id: string;
  seed: number;
  generals: [GeneralMode, GeneralMode];
  weightsHash: string;
  earliest: StageDivergence | null;
  firstByStage: Record<DivergenceStage, StageDivergence | null>;
  precedesAcceptedOrder: boolean;
  outcome: {
    normal: {
      tick: number;
      winner: number;
      reason: string;
      points: [number, number] | null;
      controlTicks: [number, number] | null;
      digest: string;
      acceptedOrders: number;
    };
    reordered: {
      tick: number;
      winner: number;
      reason: string;
      points: [number, number] | null;
      controlTicks: [number, number] | null;
      digest: string;
      acceptedOrders: number;
    };
    timingChanged: boolean;
    scoreChanged: boolean;
    orderChanged: boolean;
    winnerChanged: boolean;
    nullFinding: boolean;
  };
  raw: {
    normalAcceptedOrders: AcceptedOrderRecord[];
    reorderedAcceptedOrders: AcceptedOrderRecord[];
  };
  reproducer: {
    command: string;
    note: string;
  };
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEIGHTS_PATH = path.resolve(HERE, '../../packages/simulation-core/src/v3/neural/weights.json');

export function getWeightsFingerprint(): { sha256: string; bytes: number; path: string } {
  const buf = fs.readFileSync(WEIGHTS_PATH);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    bytes: buf.byteLength,
    path: 'packages/simulation-core/src/v3/neural/weights.json',
  };
}

export function assertDevelopmentSeed(seed: number): void {
  assert(
    Number.isInteger(seed) && seed >= 15_000_000 && seed <= 15_999_999,
    'Use a development seed in 15000000-15999999 (leave 20000000+ test split untouched)',
  );
}

/** Reverse only team block ordering (army 1 block before army 0 block),
 * preserving exact within-side formation order, seed, terrain and setup. */
export function reverseTeamBlocks(game: ScenarioV1): ScenarioV1 {
  const reversed = structuredClone(game);
  const team1 = reversed.formations.filter((f) => f.armyId === 1);
  const team0 = reversed.formations.filter((f) => f.armyId === 0);
  reversed.formations = [...team1, ...team0];
  assert.deepEqual(
    game.formations.filter((f) => f.armyId === 0).map((f) => f.id),
    reversed.formations.filter((f) => f.armyId === 0).map((f) => f.id),
    'Within-side order for army 0 must remain unchanged',
  );
  assert.deepEqual(
    game.formations.filter((f) => f.armyId === 1).map((f) => f.id),
    reversed.formations.filter((f) => f.armyId === 1).map((f) => f.id),
    'Within-side order for army 1 must remain unchanged',
  );
  assert.notDeepEqual(game.formations, reversed.formations);
  return reversed;
}

/** Negative control: literal duplicate with identical roster order, seed and setup. */
export function makeNegativeControl(game: ScenarioV1): ScenarioV1 {
  return structuredClone(game);
}

/** Positive control: intentionally changed, legal setup (nudge first formation
 * by 4m along x within terrain bounds while keeping seed and roster order fixed). */
export function makePositiveControl(game: ScenarioV1): ScenarioV1 {
  const modified = structuredClone(game);
  assert(modified.formations.length > 0, 'Scenario must contain at least one formation');
  const first = modified.formations[0];
  const halfW = 100;
  const delta = first.x + 4 <= halfW ? 4 : -4;
  first.x = Math.round((first.x + delta) * 100) / 100;
  return modified;
}

function playersForMatchup(matchup: MatchupKind): [Player, Player] {
  switch (matchup) {
    case 'neural-vs-fair':
      return ['neural-v1', 'fair'];
    case 'fair-vs-fair':
      return ['fair', 'fair'];
    case 'neural-vs-neural':
      return ['neural-v1', 'neural-v1'];
  }
}

export function generalsForSeat(matchup: MatchupKind, side: ArmyId): [GeneralMode, GeneralMode] {
  const [cand, opp] = playersForMatchup(matchup) as [GeneralMode, GeneralMode];
  return side === 0 ? [cand, opp] : [opp, cand];
}

/** Countercheck the assignment of a result to the proper player. Changing
 * the candidate seat and changing list order are independent operations. */
export function runControl(
  id: string,
  seed: number,
  matchup: MatchupKind = 'neural-vs-fair',
  seats: ArmyId[] = [0, 1],
) {
  const original = loadGame(id);
  assert(original?.mission?.scoring === 'cumulative', `Expected cumulative scoring map, got ${id}`);
  assertDevelopmentSeed(seed);
  original.seed = seed;
  const reverse = reverseTeamBlocks(original);
  const [candidate, opponent] = playersForMatchup(matchup);
  const weights = getWeightsFingerprint();
  const games = seats.map((side) => {
    const run = (s: typeof original) => playMatch(s, side, candidate, opponent);
    const a = run(original),
      b = run(reverse);
    // Digests include the roster listing itself. Retain both for replay.
    const result = (g: typeof a) => ({
      side: g.side,
      tick: g.tick,
      points: g.points,
      winner: g.winner,
      reason: g.reason,
      orders: g.orders,
      opponentOrders: g.opponentOrders,
      candidate: g.candidate,
      opponent: g.opponent,
    });
    return {
      normal: a,
      reordered: b,
      same: JSON.stringify(result(a)) === JSON.stringify(result(b)),
      timingChanged: a.tick !== b.tick,
      scoreChanged: JSON.stringify(a.points) !== JSON.stringify(b.points),
      // Counts alone miss a different recipient, post or dispatch tick.
      orderChanged: a.orders !== b.orders || a.opponentOrders !== b.opponentOrders,
      winnerChanged: a.winner !== b.winner,
    };
  });
  return { id, seed, matchup, weightsHash: weights.sha256, games };
}

function digestNumbers(values: number[] | undefined): string | null {
  if (!values || values.length === 0) return null;
  const h = crypto.createHash('sha256');
  const f64 = new Float64Array(values);
  h.update(Buffer.from(f64.buffer));
  return h.digest('hex').slice(0, 16);
}

/** Semantic snapshot of a formation's field sight (excludes storage indices). */
function semanticFieldSight(w: BattleSimulation, formIdx: number) {
  const m = w.mission!.current;
  const g = m.groups[formIdx];
  const v = g.field!;
  return {
    aim: v.aim.map((pt) => ({ x: Math.round(pt.x * 1e6) / 1e6, z: Math.round(pt.z * 1e6) / 1e6 })),
    front: v.front
      ? {
          x: Math.round(v.front.x * 1e6) / 1e6,
          z: Math.round(v.front.z * 1e6) / 1e6,
          count: v.front.count,
          firing: v.front.firing,
          distance: Math.round(v.front.distance * 1e6) / 1e6,
        }
      : null,
    contact: g.contact
      ? {
          groupId: w.formations[g.contact.group]?.id ?? null,
          seen: g.contact.seen,
          tick: g.contact.tick,
          x: Math.round(g.contact.x * 1e6) / 1e6,
          z: Math.round(g.contact.z * 1e6) / 1e6,
        }
      : null,
  };
}

/** Semantic snapshot of legal fair general observation (excludes storage indices). */
function semanticObservation(w: BattleSimulation, side: ArmyId) {
  const view = fairGeneralView(w, side);
  const idOf = (idx: number) => w.formations[idx]?.id ?? `unknown:${idx}`;
  return {
    tick: view.tick,
    remaining: view.remaining,
    own: view.own,
    other: view.other,
    contest: view.contest ?? null,
    leader: view.leader,
    zones: view.zones,
    groups: view.groups
      .map((g) => {
        const { index: _storageIdx, ...rest } = g as Record<string, unknown>;
        const rawId = typeof rest.id === 'string' ? rest.id : idOf(Number(_storageIdx));
        const reportMatch = /^report-(\d+)-(\d+)$/.exec(rawId);
        const stableId = reportMatch ? `report-${idOf(Number(reportMatch[1]))}-${reportMatch[2]}` : rawId;
        return {
          ...rest,
          id: stableId,
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id)),
    dispatches: view.dispatches
      .map((r) => ({
        ...r,
        source: idOf(r.source),
      }))
      .sort((a, b) => a.source.localeCompare(b.source) || a.observed - b.observed),
  };
}

/** Semantic snapshot of a side's general decision (excludes storage indices). */
function semanticDecision(w: BattleSimulation, side: ArmyId) {
  const rec = w.mission!.current.generalDecision?.sides[side];
  if (!rec) return null;
  return {
    mode: rec.mode,
    vision: rec.vision,
    planId: rec.planId,
    goal: rec.goal,
    reason: rec.reason,
    runnerUp: rec.runnerUp,
    chosenScore: Math.round(rec.chosenScore * 1e6) / 1e6,
    runnerUpScore: Math.round(rec.runnerUpScore * 1e6) / 1e6,
    replanCount: rec.replanCount,
    stayedCount: rec.stayedCount,
    memoryDigest: digestNumbers(rec.neuralMemory),
    recipients: rec.recipients
      .map((r) => ({
        groupId: r.groupId,
        task: r.task,
        post: r.post,
        accepted: r.accepted,
        reason: r.reason,
      }))
      .sort((a, b) => a.groupId.localeCompare(b.groupId)),
  };
}

function semanticPresence(w: BattleSimulation, formIdx: number) {
  const f = w.formations[formIdx];
  const g = w.mission!.current.groups[formIdx];
  return {
    alive: f.aliveCount,
    routing: f.isRouting,
    post: g.post,
    assignedAt: g.assignedAt,
    inside: g.field?.inside ?? 0,
  };
}

/** Trace the earliest divergence between two setups by stable group ID across
 * field sight, legal observations, decisions, accepted jobs, actual presence
 * and public points. Storage indices are excluded from semantic comparisons. */
export function traceDivergence(
  setupA: ScenarioV1,
  setupB: ScenarioV1,
  generals: [GeneralMode, GeneralMode],
  label?: { id?: string; seed?: number; matchup?: MatchupKind; side?: ArmyId },
): DivergenceTrace {
  const aSetup = structuredClone(setupA);
  const bSetup = structuredClone(setupB);
  assert(aSetup.mission?.engine === 'command-v1' && bSetup.mission?.engine === 'command-v1');
  aSetup.mission.generals = [...generals];
  bSetup.mission.generals = [...generals];

  const wA = new BattleSimulation(aSetup, false);
  const wB = new BattleSimulation(bSetup, false);
  const weights = getWeightsFingerprint();

  const stableIds = wA.formations.map((f) => f.id);
  const idxA = new Map(wA.formations.map((f, i) => [f.id, i]));
  const idxB = new Map(wB.formations.map((f, i) => [f.id, i]));
  for (const gid of stableIds) {
    assert(idxB.has(gid), `Missing stable group ID ${gid} in comparison setup`);
  }

  const firstByStage: Record<DivergenceStage, StageDivergence | null> = {
    fieldSight: null,
    observation: null,
    decision: null,
    acceptedJob: null,
    presence: null,
    publicPoints: null,
  };
  let earliest: StageDivergence | null = null;
  const recordStage = (div: StageDivergence) => {
    if (!firstByStage[div.stage]) firstByStage[div.stage] = div;
    if (!earliest || div.tick < earliest.tick) earliest = div;
  };

  const normalAcceptedOrders: AcceptedOrderRecord[] = [];
  const reorderedAcceptedOrders: AcceptedOrderRecord[] = [];

  const limit = aSetup.mission.seconds * 20;
  while ((wA.winnerArmyId === -1 || wB.winnerArmyId === -1) && Math.max(wA.tick, wB.tick) < limit) {
    const activeA = wA.winnerArmyId === -1,
      activeB = wB.winnerArmyId === -1;
    const bothActive = activeA && activeB;
    if (wA.winnerArmyId === -1) wA.step();
    if (wB.winnerArmyId === -1) wB.step();

    // Collect accepted orders for both runs regardless of whether one finished earlier.
    for (const side of [0, 1] as const) {
      const recA = wA.mission!.current.generalDecision?.sides[side];
      if (activeA && recA && recA.lastReviewTick === wA.tick) {
        for (const r of recA.recipients) {
          if (r.accepted) {
            normalAcceptedOrders.push({
              tick: wA.tick,
              side,
              groupId: r.groupId,
              task: r.task,
              post: r.post,
              reason: r.reason,
            });
          }
        }
      }
      const recB = wB.mission!.current.generalDecision?.sides[side];
      if (activeB && recB && recB.lastReviewTick === wB.tick) {
        for (const r of recB.recipients) {
          if (r.accepted) {
            reorderedAcceptedOrders.push({
              tick: wB.tick,
              side,
              groupId: r.groupId,
              task: r.task,
              post: r.post,
              reason: r.reason,
            });
          }
        }
      }
    }

    if (!bothActive) continue;
    const tick = wA.tick;

    // 1. Field sight (observeFront -> aim/front/contact)
    if (!firstByStage.fieldSight) {
      for (const gid of stableIds) {
        const sA = semanticFieldSight(wA, idxA.get(gid)!);
        const sB = semanticFieldSight(wB, idxB.get(gid)!);
        if (JSON.stringify(sA) !== JSON.stringify(sB)) {
          recordStage({
            stage: 'fieldSight',
            tick,
            groupId: gid,
            summary: `Group ${gid} observed front or aim changed`,
            normal: sA,
            reordered: sB,
          });
          break;
        }
      }
    }

    // 2. Actual presence by stable group ID and public zone leaders
    if (!firstByStage.presence) {
      for (const gid of stableIds) {
        const pA = semanticPresence(wA, idxA.get(gid)!);
        const pB = semanticPresence(wB, idxB.get(gid)!);
        if (JSON.stringify(pA) !== JSON.stringify(pB)) {
          recordStage({
            stage: 'presence',
            tick,
            groupId: gid,
            summary: `Group ${gid} presence/status diverged (alive ${pA.alive} vs ${pB.alive}, inside ${pA.inside} vs ${pB.inside})`,
            normal: pA,
            reordered: pB,
          });
          break;
        }
      }
    }

    // 3. Public points
    if (!firstByStage.publicPoints) {
      const ctA = wA.mission!.current.score.controlTicks;
      const ctB = wB.mission!.current.score.controlTicks;
      if (JSON.stringify(ctA) !== JSON.stringify(ctB)) {
        recordStage({
          stage: 'publicPoints',
          tick,
          summary: `Public control ticks diverged (${JSON.stringify(ctA)} vs ${JSON.stringify(ctB)})`,
          normal: { controlTicks: ctA ? [...ctA] : null, points: ctA ? controlPoints(ctA) : null },
          reordered: { controlTicks: ctB ? [...ctB] : null, points: ctB ? controlPoints(ctB) : null },
        });
      }
    }

    // 4-6. General legal observations, decisions and accepted jobs at review ticks
    for (const side of [0, 1] as const) {
      const recA = wA.mission!.current.generalDecision?.sides[side];
      const recB = wB.mission!.current.generalDecision?.sides[side];
      if (!recA || !recB || (recA.lastReviewTick !== tick && recB.lastReviewTick !== tick)) continue;

      if (!firstByStage.observation) {
        const oA = semanticObservation(wA, side);
        const oB = semanticObservation(wB, side);
        if (JSON.stringify(oA) !== JSON.stringify(oB)) {
          recordStage({
            stage: 'observation',
            tick,
            side,
            summary: `Side ${side} post-step fair view diverged at review tick ${tick}`,
            normal: oA,
            reordered: oB,
          });
        }
      }

      if (!firstByStage.decision) {
        const dA = semanticDecision(wA, side);
        const dB = semanticDecision(wB, side);
        if (JSON.stringify(dA) !== JSON.stringify(dB)) {
          recordStage({
            stage: 'decision',
            tick,
            side,
            summary: `Side ${side} general decision diverged at review tick ${tick}`,
            normal: dA,
            reordered: dB,
          });
        }
      }

      if (!firstByStage.acceptedJob) {
        const accA = recA.recipients
          .filter((r) => r.accepted)
          .map((r) => ({ groupId: r.groupId, task: r.task, post: r.post }))
          .sort((a, b) => a.groupId.localeCompare(b.groupId));
        const accB = recB.recipients
          .filter((r) => r.accepted)
          .map((r) => ({ groupId: r.groupId, task: r.task, post: r.post }))
          .sort((a, b) => a.groupId.localeCompare(b.groupId));
        if (JSON.stringify(accA) !== JSON.stringify(accB)) {
          recordStage({
            stage: 'acceptedJob',
            tick,
            side,
            summary: `Side ${side} accepted jobs diverged at review tick ${tick}`,
            normal: accA,
            reordered: accB,
          });
        }
      }
    }
  }

  assert(wA.winnerArmyId >= 0 && wB.winnerArmyId >= 0, 'Both games need an official result');
  const sA = wA.mission!.current.score;
  const sB = wB.mission!.current.score;
  const pointsA = sA.controlTicks ? (controlPoints(sA.controlTicks) as [number, number]) : null;
  const pointsB = sB.controlTicks ? (controlPoints(sB.controlTicks) as [number, number]) : null;
  const ctA = sA.controlTicks ? ([sA.controlTicks[0], sA.controlTicks[1]] as [number, number]) : null;
  const ctB = sB.controlTicks ? ([sB.controlTicks[0], sB.controlTicks[1]] as [number, number]) : null;

  const timingChanged = wA.tick !== wB.tick;
  const scoreChanged =
    JSON.stringify(pointsA) !== JSON.stringify(pointsB) || JSON.stringify(ctA) !== JSON.stringify(ctB);
  const orderChanged = JSON.stringify(normalAcceptedOrders) !== JSON.stringify(reorderedAcceptedOrders);
  const winnerChanged = wA.winnerArmyId !== wB.winnerArmyId;
  const nullFinding = !earliest && !timingChanged && !scoreChanged && !orderChanged && !winnerChanged;

  const earliestStage = earliest as StageDivergence | null;
  const precedesAcceptedOrder =
    earliestStage !== null &&
    (firstByStage.acceptedJob === null || earliestStage.tick < firstByStage.acceptedJob.tick);

  const mapId = label?.id ?? aSetup.id ?? 'custom';
  const seed = label?.seed ?? aSetup.seed;
  const matchup = label?.matchup ?? 'fair-vs-fair';

  return {
    id: mapId,
    seed,
    generals,
    weightsHash: weights.sha256,
    earliest: earliestStage,
    firstByStage,
    precedesAcceptedOrder,
    outcome: {
      normal: {
        tick: wA.tick,
        winner: wA.winnerArmyId,
        reason: sA.reason ?? '',
        points: pointsA,
        controlTicks: ctA,
        digest: wA.getStateDigest(),
        acceptedOrders: normalAcceptedOrders.length,
      },
      reordered: {
        tick: wB.tick,
        winner: wB.winnerArmyId,
        reason: sB.reason ?? '',
        points: pointsB,
        controlTicks: ctB,
        digest: wB.getStateDigest(),
        acceptedOrders: reorderedAcceptedOrders.length,
      },
      timingChanged,
      scoreChanged,
      orderChanged,
      winnerChanged,
      nullFinding,
    },
    raw: {
      normalAcceptedOrders,
      reorderedAcceptedOrders,
    },
    reproducer: {
      command: `node --import tsx tools/neon-neural-transfer/run.ts --trace ${mapId} ${seed} ${matchup} ${label?.side ?? 0}`,
      note: precedesAcceptedOrder
        ? `Earliest divergence (${earliestStage?.stage} at tick ${earliestStage?.tick}) precedes any differing accepted order (${firstByStage.acceptedJob ? `tick ${firstByStage.acceptedJob.tick}` : 'none'}).`
        : earliestStage
          ? `Earliest divergence at tick ${earliestStage.tick} (${earliestStage.stage}).`
          : 'No semantic divergence detected between the compared runs.',
    },
  };
}

export interface StudySeedRow {
  id: string;
  seed: number;
  matchup: MatchupKind;
  side: ArmyId;
  normalTick: number;
  reorderedTick: number;
  tickDelta: number;
  normalWinner: number;
  reorderedWinner: number;
  normalPoints: [number, number] | null;
  reorderedPoints: [number, number] | null;
  timingChanged: boolean;
  scoreChanged: boolean;
  orderChanged: boolean;
  winnerChanged: boolean;
  nullFinding: boolean;
  normalDigest: string;
  reorderedDigest: string;
  normalOrders: string[];
  reorderedOrders: string[];
}

export function runTransferStudy(
  options: {
    maps?: string[];
    startSeed?: number;
    count?: number;
    matchups?: MatchupKind[];
  } = {},
) {
  const maps = options.maps ?? ['neon_reed_crossing', 'neon_valley_seals'];
  const startSeed = options.startSeed ?? 15_000_000;
  const count = options.count ?? 12;
  const matchups: MatchupKind[] = options.matchups ?? ['neural-vs-fair', 'fair-vs-fair', 'neural-vs-neural'];
  assert(
    Number.isSafeInteger(count) && count >= 1 && startSeed + count <= 16000000,
    'Use a valid development range',
  );
  assert(maps.length && new Set(maps).size === maps.length, 'Study maps must be distinct');

  const seeds = Array.from({ length: count }, (_, i) => startSeed + i);
  for (const s of seeds) assertDevelopmentSeed(s);

  const weights = getWeightsFingerprint();
  const rows: StudySeedRow[] = [];
  const summary: Record<
    string,
    Record<
      MatchupKind,
      {
        trials: number;
        nullFindings: number;
        timingChanges: number;
        scoreChanges: number;
        orderChanges: number;
        winnerChanges: number;
        maxAbsTickDelta: number;
      }
    >
  > = {};

  for (const mapId of maps) {
    summary[mapId] = {
      'neural-vs-fair': {
        trials: 0,
        nullFindings: 0,
        timingChanges: 0,
        scoreChanges: 0,
        orderChanges: 0,
        winnerChanges: 0,
        maxAbsTickDelta: 0,
      },
      'fair-vs-fair': {
        trials: 0,
        nullFindings: 0,
        timingChanges: 0,
        scoreChanges: 0,
        orderChanges: 0,
        winnerChanges: 0,
        maxAbsTickDelta: 0,
      },
      'neural-vs-neural': {
        trials: 0,
        nullFindings: 0,
        timingChanges: 0,
        scoreChanges: 0,
        orderChanges: 0,
        winnerChanges: 0,
        maxAbsTickDelta: 0,
      },
    };
    for (const matchup of matchups) {
      const seats: ArmyId[] = matchup === 'neural-vs-fair' ? [0, 1] : [0];
      for (const seed of seeds) {
        const res = runControl(mapId, seed, matchup, seats);
        for (const seat of seats) {
          const g = res.games[seat];
          const nullFinding = !g.timingChanged && !g.scoreChanged && !g.orderChanged && !g.winnerChanged;
          const tickDelta = g.reordered.tick - g.normal.tick;
          rows.push({
            id: mapId,
            seed,
            matchup,
            side: seat,
            normalTick: g.normal.tick,
            reorderedTick: g.reordered.tick,
            tickDelta,
            normalWinner: g.normal.winner,
            reorderedWinner: g.reordered.winner,
            normalPoints: g.normal.points
              ? ([g.normal.points[0], g.normal.points[1]] as [number, number])
              : null,
            reorderedPoints: g.reordered.points
              ? ([g.reordered.points[0], g.reordered.points[1]] as [number, number])
              : null,
            timingChanged: g.timingChanged,
            scoreChanged: g.scoreChanged,
            orderChanged: g.orderChanged,
            winnerChanged: g.winnerChanged,
            nullFinding,
            normalDigest: g.normal.digest,
            reorderedDigest: g.reordered.digest,
            normalOrders: [g.normal.orders, g.normal.opponentOrders],
            reorderedOrders: [g.reordered.orders, g.reordered.opponentOrders],
          });
          const bucket = summary[mapId][matchup];
          bucket.trials++;
          if (nullFinding) bucket.nullFindings++;
          if (g.timingChanged) bucket.timingChanges++;
          if (g.scoreChanged) bucket.scoreChanges++;
          if (g.orderChanged) bucket.orderChanges++;
          if (g.winnerChanged) bucket.winnerChanges++;
          bucket.maxAbsTickDelta = Math.max(bucket.maxAbsTickDelta, Math.abs(tickDelta));
        }
      }
    }
  }

  // Controls on first map and startSeed
  const controlGame = loadGame(maps[0])!;
  controlGame.seed = startSeed;
  const negativeControl = traceDivergence(
    controlGame,
    makeNegativeControl(controlGame),
    ['neural-v1', 'fair'],
    { id: maps[0], seed: startSeed, matchup: 'neural-vs-fair' },
  );
  const positiveControl = traceDivergence(
    controlGame,
    makePositiveControl(controlGame),
    ['neural-v1', 'fair'],
    { id: maps[0], seed: startSeed, matchup: 'neural-vs-fair' },
  );

  return {
    weights,
    maps,
    seeds,
    matchups,
    summary,
    controls: {
      negative: {
        nullFinding: negativeControl.outcome.nullFinding,
        digestMatch: negativeControl.outcome.normal.digest === negativeControl.outcome.reordered.digest,
        earliest: negativeControl.earliest,
      },
      positive: {
        nullFinding: positiveControl.outcome.nullFinding,
        earliest: positiveControl.earliest,
        timingChanged: positiveControl.outcome.timingChanged,
        scoreChanged: positiveControl.outcome.scoreChanged,
        orderChanged: positiveControl.outcome.orderChanged,
        winnerChanged: positiveControl.outcome.winnerChanged,
      },
    },
    rows,
  };
}
