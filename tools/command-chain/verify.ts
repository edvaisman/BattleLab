/** Run Gemini Neon’s independent formation, role and execution checks on the
 * actual General/commander game. No production imports this adapter. */
import assert from 'node:assert/strict';
import { BattleSimulation, zoneQuorum } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  checkSnapshot,
  checkTransition,
  type RosterSnapshot,
  type Side,
} from '../neon-chain-roster/checker.js';
import { inspectUnitCapabilities, assertCompatibleCommanderJob } from '../neon-chain-roles/capabilities.js';
import { OrderExecutionTracker, type UnitTickState } from '../neon-chain-execution/tracker.js';
import type { GeneralMode } from '@battlelab/scenario-schema';
import { type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { CommandMode } from '../../packages/simulation-core/src/v3/chain/types.js';

const sides = [0, 1] as const;
export function snapshot(w: BattleSimulation): RosterSnapshot {
  const s = w.mission!.current;
  const roster = (side: Side) => s.generalDecision!.sides[side].chain!;
  const id = (j: number) => w.formations[j].id;
  const units = w.formations.map((f) => {
    const g = s.groups[f.index];
    return {
      id: f.id,
      side: f.armyId,
      aliveCount: f.aliveCount,
      initialCount: f.initialCount,
      locked: !!g.lock,
      heldBack: !g.released,
      routing: f.isRouting,
      rallyPhase: g.rally?.phase ?? null,
    };
  });
  const commanders = sides.flatMap((side) =>
    roster(side).commanders.map((r) => ({
      commanderId: side + '/' + r.slot,
      side,
      memberIds: r.members.map(id),
    })),
  );
  return {
    tick: w.tick,
    units,
    commanders,
    reserves: { 0: roster(0).reserves.map(id), 1: roster(1).reserves.map(id) },
  };
}

function positions(w: BattleSimulation) {
  const s = w.mission!.current;
  const view = new Map<number, UnitTickState>();
  for (const f of w.formations) {
    const g = s.groups[f.index],
      field = g.field!,
      a = field.order;
    view.set(f.index, {
      groupIndex: f.index,
      groupId: f.id,
      side: f.armyId,
      aliveCount: f.aliveCount,
      initialCount: f.initialCount,
      x: f.centroidX,
      z: f.centroidZ,
      inside: field.inside,
      post: g.post,
      assignedAt: g.assignedAt,
      locked: !!g.lock,
      routing: f.isRouting,
      rallyPhase: g.rally?.phase ?? null,
      task: a.task,
      partnerId: w.formations[a.partner]?.id ?? '',
      leg: field.leg,
      zoneLeader: s.score.zones[g.post]?.leader ?? -1,
    });
  }
  return view;
}

export function audit(
  id: string,
  seed: number,
  modes: [CommandMode & GeneralMode, CommandMode & GeneralMode],
  options: { limit?: number; manual?: boolean; policy?: Council } = {},
) {
  const game = loadGame(id)!;
  game.seed = seed;
  game.mission!.generals = modes;
  const w = new BattleSimulation(game, false, undefined, undefined, options.policy, () =>
    auditLog.checkReview(),
  );
  const m = w.mission!;
  const auditLog = observeCommand(w);
  const limit = options.limit ?? m.spec.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    if (options.manual && (w.tick === 119 || w.tick === 219)) {
      for (const side of sides) {
        const index = w.formations.find((f) => f.armyId === side)!.index;
        assert(m.queue(w, index, w.tick === 119 ? 'hold' : 'release'));
      }
    }
    w.step();
    auditLog.step();
  }
  if (!options.limit) assert(w.winnerArmyId >= 0 && m.current.score.reason);
  const { records: _detail, ...report } = auditLog.finish();
  return { id, seed, modes, ...report };
}

/** Share the original order, role and membership checks with offline profile
 * traces. Construct this after loading any checkpoint so the state is current. */
export function observeCommand(w: BattleSimulation) {
  const { id, seed } = w.scenario;
  const m = w.mission!,
    s = m.current;
  const tracker = new OrderExecutionTracker();
  const counts = { reviews: 0, empty: 0, transferred: 0, joined: 0, removed: 0, changes: 0, locked: 0 };
  const methods: Record<string, number> = {},
    sizes = new Set<number>();
  let prior: RosterSnapshot | undefined;
  // Sample immediately after dispatch. The local relief controller can
  // finish a rotation later in the same tick and return a unit to reserve.
  function checkReview() {
    const now = snapshot(w);
    const result = checkSnapshot(now);
    assert.deepEqual(
      result.violations,
      [],
      JSON.stringify({ id, seed, tick: w.tick, errors: result.violations }),
    );
    for (const side of sides) {
      const x = result.headcountBySide[side];
      assert.equal(x.eligibleAlive, x.assignedAlive);
    }
    for (const c of now.commanders) sizes.add(c.memberIds.length);
    counts.reviews++;
    counts.empty += result.emptyCommanders.length;
    counts.locked += now.units.filter((u) => u.locked).length;
    if (prior) {
      const transition = checkTransition(prior, now);
      assert.deepEqual(transition.violations, []);
      for (const change of transition.transfers) {
        if (change.kind === 'reassigned') counts.transferred++;
        if (change.kind === 'assigned-new') counts.joined++;
        if (change.kind === 'removed-ineligible') counts.removed++;
        assert.notEqual(change.kind, 'removed-other');
      }
    }
    prior = now;
    const units = positions(w);
    for (const side of sides) {
      const record = s.generalDecision!.sides[side];
      const roster = record.chain!;
      assert.equal(record.lastReviewTick, w.tick);
      assert(!record.neuralFallback);
      const caps = inspectUnitCapabilities(w, side);
      for (const job of record.recipients) {
        assert(job.accepted);
        const unit = s.groups[job.groupIndex],
          order = unit.field!.order,
          issuer = order.issuer!;
        const chief = roster.commanders[issuer.slot];
        assert(
          chief.members.includes(job.groupIndex) &&
            chief.duty === issuer.duty &&
            chief.tactic === issuer.tactic,
        );
        assert.equal(unit.assignedAt, w.tick);
        const cap = caps.find((c) => c.id === job.groupId)!;
        assert(cap && cap.aliveCount > 0);
        const key = cap.role + '/' + (order.method ?? order.task);
        methods[key] = (methods[key] ?? 0) + 1;
        if (order.method === 'brace') assertCompatibleCommanderJob(cap, 'hold-shield');
        if (order.method === 'cover' || order.method === 'paired')
          assertCompatibleCommanderJob(cap, 'volley-support');
        if (order.method === 'paired') assert(cap.role === 'team' && cap.aliveCount >= 2);
        if (order.method === 'screen') assertCompatibleCommanderJob(cap, 'mounted-skirmish');
        if (order.partner >= 0) assert(chief.members.includes(order.partner));
        const u = units.get(job.groupIndex)!;
        tracker.recordAccepted(
          {
            tick: w.tick,
            side,
            groupIndex: job.groupIndex,
            groupId: job.groupId,
            task: job.task,
            method: order.method,
            post: job.post,
            partnerId: u.partnerId,
            goalX: unit.goalX,
            goalZ: unit.goalZ,
            issuer: side + '/' + issuer.slot,
            isObjectiveOrder:
              !!s.score.controlTicks &&
              (job.task === 'secure' || job.task === 'relieve') &&
              !unit.field!.inside,
          },
          u,
        );
        counts.changes++;
      }
    }
  }
  function step() {
    const units = positions(w);
    tracker.stepTick(w.tick, units, zoneQuorum(s.score));
  }
  function finish() {
    tracker.finish(w.tick, positions(w));
    assert.equal(counts.changes, tracker.getRecords().length);
    return {
      tick: w.tick,
      winner: w.winnerArmyId,
      digest: w.getStateDigest(),
      counts,
      sizes: [...sizes].sort((a, b) => a - b),
      methods,
      records: tracker.getRecords(),
      execution: sides.map((i) => tracker.getSideSummary(i)),
    };
  }
  return { checkReview, step, finish };
}
