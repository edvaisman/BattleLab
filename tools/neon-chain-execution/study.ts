/**
 * Execution-trace comparison study for PR #118 (Command 3).
 * Compares Fair and Neural v1 in both seats on v3_district and neon_salt_plain_standard
 * across 16000000-16000003, cross-checks independent counts against tools/neural/match.ts,
 * includes a null control + manual-lock interruption check, and extracts concrete examples
 * of accepted orders with and without physical effect.
 */
import assert from 'node:assert/strict';
import { BattleSimulation, zoneQuorum } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { playMatch } from '../neural/match.js';
import {
  OrderExecutionTracker,
  type Side,
  type SideExecutionSummary,
  type TrackedOrderRecord,
  type UnitTickState,
} from './tracker.js';

export const DEV_SEEDS = [16000000, 16000001, 16000002, 16000003] as const;
export const STUDY_BOARDS = ['v3_district', 'neon_salt_plain_standard'] as const;
export type StudyBoardId = (typeof STUDY_BOARDS)[number];

function snapshotUnits(world: BattleSimulation): Map<number, UnitTickState> {
  const state = world.mission!.current;
  const score = state.score;
  const map = new Map<number, UnitTickState>();
  for (const f of world.formations) {
    const g = state.groups[f.index];
    const field = g.field!;
    const leg = field.leg ? { intent: field.leg.intent, x: field.leg.x, z: field.leg.z } : null;
    const partnerIdx = field.order.partner;
    const partnerId = partnerIdx >= 0 ? (world.formations[partnerIdx]?.id ?? '') : '';
    const zoneLeader = g.post >= 0 && g.post < score.zones.length ? score.zones[g.post].leader : -1;
    map.set(f.index, {
      groupIndex: f.index,
      groupId: f.id,
      side: f.armyId as Side,
      aliveCount: f.aliveCount,
      initialCount: f.initialCount,
      x: f.centroidX,
      z: f.centroidZ,
      inside: field.inside,
      post: g.post,
      assignedAt: g.assignedAt,
      locked: g.lock !== null,
      routing: f.isRouting,
      rallyPhase: g.rally ? g.rally.phase : null,
      task: field.order.task,
      partnerId,
      leg,
      zoneLeader,
    });
  }
  return map;
}

export interface TracedMatchResult {
  boardId: StudyBoardId;
  seed: number;
  neuralSeat: Side;
  endTick: number;
  winnerArmyId: number;
  sides: [SideExecutionSummary, SideExecutionSummary];
  records: readonly TrackedOrderRecord[];
}

export function traceMatch(
  boardId: StudyBoardId,
  seed: number,
  neuralSeat: Side,
  stopAfter?: number,
): TracedMatchResult {
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Expected command-v1 on ${boardId}`);
  game.seed = seed;
  game.mission.generals = neuralSeat === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];

  const world = new BattleSimulation(game, false);
  const state = world.mission!.current;
  const score = state.score;
  const tracker = new OrderExecutionTracker();
  const limit = Math.min(stopAfter ?? Infinity, game.mission.seconds * 20);

  while (world.winnerArmyId === -1 && world.tick < limit) {
    world.step();
    const units = snapshotUnits(world);

    for (const team of [0, 1] as const) {
      const record = state.generalDecision?.sides[team];
      if (record?.lastReviewTick !== world.tick) continue;
      for (const order of record.recipients) {
        if (!order.accepted) continue;
        const g = state.groups[order.groupIndex];
        const u = units.get(order.groupIndex);
        if (!u) continue;
        const isObjectiveOrder =
          Boolean(score.controlTicks) &&
          (order.task === 'secure' || order.task === 'relieve') &&
          !g.field!.inside;
        tracker.recordAccepted(
          {
            tick: world.tick,
            side: team,
            groupIndex: order.groupIndex,
            groupId: order.groupId,
            task: order.task,
            post: order.post,
            partnerId: u.partnerId,
            goalX: g.goalX,
            goalZ: g.goalZ,
            isObjectiveOrder,
            issuer: record.mode,
          },
          u,
        );
      }
    }

    tracker.stepTick(world.tick, units, zoneQuorum(score));
  }

  if (stopAfter === undefined) assert(world.winnerArmyId >= 0 && score.reason, 'Incomplete match');
  tracker.finish(world.tick, snapshotUnits(world));
  return {
    boardId,
    seed,
    neuralSeat,
    endTick: world.tick,
    winnerArmyId: world.winnerArmyId,
    sides: [tracker.getSideSummary(0), tracker.getSideSummary(1)],
    records: tracker.getRecords(),
  };
}

export interface RunnerCrossCheck {
  boardId: StudyBoardId;
  seed: number;
  neuralSeat: Side;
  winnerMatches: boolean;
  countsMatch: boolean;
  tracker: {
    winner: number;
    accepted: [number, number];
    newOrders: [number, number];
    arrived: [number, number];
    scoring: [number, number];
  };
  matchRunner: {
    winner: number;
    accepted: [number, number];
    newOrders: [number, number];
    arrived: [number, number];
    scoring: [number, number];
  };
}

export function crossCheckWithMatchRunner(
  boardId: StudyBoardId,
  seed: number,
  neuralSeat: Side,
  traced?: TracedMatchResult,
): RunnerCrossCheck {
  const t = traced ?? traceMatch(boardId, seed, neuralSeat);
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1');
  game.seed = seed;
  const ref = playMatch(game, neuralSeat, 'neural-v1', 'fair');

  const tCounts = {
    winner: t.winnerArmyId,
    accepted: [t.sides[0].accepted, t.sides[1].accepted] as [number, number],
    newOrders: [t.sides[0].objectiveNewOrders, t.sides[1].objectiveNewOrders] as [number, number],
    arrived: [t.sides[0].arrived, t.sides[1].arrived] as [number, number],
    scoring: [t.sides[0].scoring, t.sides[1].scoring] as [number, number],
  };
  const s0 = neuralSeat === 0 ? ref.candidate : ref.opponent;
  const s1 = neuralSeat === 1 ? ref.candidate : ref.opponent;
  const rCounts = {
    winner: ref.winner,
    accepted: [s0.accepted, s1.accepted] as [number, number],
    newOrders: [s0.newOrders, s1.newOrders] as [number, number],
    arrived: [s0.arrived, s1.arrived] as [number, number],
    scoring: [s0.scoring, s1.scoring] as [number, number],
  };

  const winnerMatches = tCounts.winner === rCounts.winner;
  const countsMatch =
    tCounts.accepted[0] === rCounts.accepted[0] &&
    tCounts.accepted[1] === rCounts.accepted[1] &&
    tCounts.newOrders[0] === rCounts.newOrders[0] &&
    tCounts.newOrders[1] === rCounts.newOrders[1] &&
    tCounts.arrived[0] === rCounts.arrived[0] &&
    tCounts.arrived[1] === rCounts.arrived[1] &&
    tCounts.scoring[0] === rCounts.scoring[0] &&
    tCounts.scoring[1] === rCounts.scoring[1];

  return {
    boardId,
    seed,
    neuralSeat,
    winnerMatches,
    countsMatch,
    tracker: tCounts,
    matchRunner: rCounts,
  };
}

export interface NullControlResult {
  syntheticNoopOutcome: string;
  syntheticNoopArrived: number;
  syntheticNoopProgress: number;
  liveManualLockGroupId: string;
  liveManualLockAcceptedTick: number;
  liveManualLockOutcome: string;
  liveManualLockEndedTick: number;
}

export function runNullControl(): NullControlResult {
  // 1. Synthetic frozen no-op repeat control (zero movement, unchanged leg).
  const tracker = new OrderExecutionTracker();
  const baseUnit: UnitTickState = {
    groupIndex: 0,
    groupId: 'ctrl_u0',
    side: 0,
    aliveCount: 10,
    initialCount: 10,
    x: 0,
    z: 0,
    inside: 0,
    post: 0,
    assignedAt: 20,
    locked: false,
    routing: false,
    rallyPhase: null,
    task: 'secure',
    partnerId: '',
    leg: { intent: 'join', x: 10, z: 0 },
    zoneLeader: -1,
  };
  tracker.recordAccepted(
    {
      tick: 20,
      side: 0,
      groupIndex: 0,
      groupId: 'ctrl_u0',
      task: 'secure',
      post: 0,
      partnerId: '',
      goalX: 25,
      goalZ: 0,
      isObjectiveOrder: true,
      issuer: 'null-control',
    },
    baseUnit,
  );
  // Repeat identical order at tick 30 with no movement and no leg change.
  const unit30 = { ...baseUnit, assignedAt: 30 };
  const repeatRec = tracker.recordAccepted(
    {
      tick: 30,
      side: 0,
      groupIndex: 0,
      groupId: 'ctrl_u0',
      task: 'secure',
      post: 0,
      partnerId: '',
      goalX: 25,
      goalZ: 0,
      isObjectiveOrder: true,
      issuer: 'null-control',
    },
    unit30,
  );
  const map = new Map([[0, unit30]]);
  for (let t = 31; t <= 60; t++) tracker.stepTick(t, map, 4);
  tracker.finish(60, map);

  // 2. Live manual-lock interruption control on Salt Plain seed 16000000.
  const game = loadGame('neon_salt_plain_standard');
  assert(game?.mission?.engine === 'command-v1');
  game.seed = 16000000;
  game.mission.generals = ['neural-v1', 'fair'];
  const world = new BattleSimulation(game, false);
  const state = world.mission!.current;
  const score = state.score;
  const liveTracker = new OrderExecutionTracker();
  let lockedGroupIdx = -1;
  let lockedGroupId = '';
  let acceptedTick = -1;

  while (
    world.tick < 600 &&
    world.winnerArmyId === -1 &&
    (acceptedTick < 0 || world.tick < acceptedTick + 20)
  ) {
    world.step();
    const units = snapshotUnits(world);
    if (lockedGroupIdx < 0) {
      for (const team of [0, 1] as const) {
        const rec = state.generalDecision?.sides[team];
        if (rec?.lastReviewTick !== world.tick) continue;
        const firstAcc = rec.recipients.find((o) => o.accepted);
        if (firstAcc) {
          const g = state.groups[firstAcc.groupIndex];
          const u = units.get(firstAcc.groupIndex)!;
          liveTracker.recordAccepted(
            {
              tick: world.tick,
              side: team,
              groupIndex: firstAcc.groupIndex,
              groupId: firstAcc.groupId,
              task: firstAcc.task,
              post: firstAcc.post,
              partnerId: u.partnerId,
              goalX: g.goalX,
              goalZ: g.goalZ,
              isObjectiveOrder: true,
              issuer: rec.mode,
            },
            u,
          );
          lockedGroupIdx = firstAcc.groupIndex;
          lockedGroupId = firstAcc.groupId;
          acceptedTick = world.tick;
          world.mission!.queue(world, lockedGroupIdx, 'hold');
          break;
        }
      }
    }
    liveTracker.stepTick(world.tick, units, zoneQuorum(score));
  }
  liveTracker.finish(world.tick, snapshotUnits(world));
  const liveRec = liveTracker.getRecords()[0];

  return {
    syntheticNoopOutcome: repeatRec.outcome,
    syntheticNoopArrived: tracker.getSideSummary(0).arrived,
    syntheticNoopProgress: repeatRec.maxProgressMeters,
    liveManualLockGroupId: lockedGroupId,
    liveManualLockAcceptedTick: acceptedTick,
    liveManualLockOutcome: liveRec?.outcome ?? 'none',
    liveManualLockEndedTick: liveRec?.endedTick ?? -1,
  };
}

export interface ExecutionStudyRow {
  boardId: StudyBoardId;
  seed: number;
  neuralSeat: Side;
  endTick: number;
  winnerArmyId: number;
  neuralSummary: SideExecutionSummary;
  fairSummary: SideExecutionSummary;
}

export interface ExecutionStudyReport {
  seeds: readonly number[];
  boards: readonly StudyBoardId[];
  rows: ExecutionStudyRow[];
  crossChecks: RunnerCrossCheck[];
  nullControl: NullControlResult;
  exampleWithEffect: TrackedOrderRecord | null;
  exampleWithoutEffect: TrackedOrderRecord | null;
}

export function runFullExecutionStudy(
  seeds: readonly number[] = DEV_SEEDS,
  boards: readonly StudyBoardId[] = STUDY_BOARDS,
): ExecutionStudyReport {
  const rows: ExecutionStudyRow[] = [];
  const crossChecks: RunnerCrossCheck[] = [];
  let exampleWithEffect: TrackedOrderRecord | null = null;
  let exampleWithoutEffect: TrackedOrderRecord | null = null;

  for (const boardId of boards) {
    for (const seed of seeds) {
      for (const neuralSeat of [0, 1] as const) {
        const traced = traceMatch(boardId, seed, neuralSeat);
        const fairSeat: Side = neuralSeat === 0 ? 1 : 0;
        rows.push({
          boardId,
          seed,
          neuralSeat,
          endTick: traced.endTick,
          winnerArmyId: traced.winnerArmyId,
          neuralSummary: traced.sides[neuralSeat],
          fairSummary: traced.sides[fairSeat],
        });

        // Pick concrete examples from the first match that exhibits them.
        if (!exampleWithEffect) {
          const hit = traced.records.find(
            (r) =>
              (r.outcome === 'sustained-scoring' || r.outcome === 'sustained-arrival') &&
              r.firstChangedLegTick !== null &&
              r.netProgressMeters >= 3,
          );
          if (hit) exampleWithEffect = hit;
        }
        if (!exampleWithoutEffect) {
          const miss = traced.records.find(
            (r) =>
              r.firstChangedLegTick === null && r.maxProgressMeters < 0.25 && r.sustainedArrivalTick === null,
          );
          if (miss) exampleWithoutEffect = miss;
        }

        // Cross-check independent counts against tools/neural/match.ts on seed 16000000 (both boards & seats).
        if (seed === seeds[0]) {
          crossChecks.push(crossCheckWithMatchRunner(boardId, seed, neuralSeat, traced));
        }
      }
    }
  }

  const nullControl = runNullControl();
  return {
    seeds,
    boards,
    rows,
    crossChecks,
    nullControl,
    exampleWithEffect,
    exampleWithoutEffect,
  };
}
