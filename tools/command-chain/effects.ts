/** Change a single commander's choice to its best alternative. Check the
 * whole world before that review, and then follow the consequences without
 * forcing either side's future decisions. */
import assert from 'node:assert/strict';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

const view = (w: BattleSimulation, side: ArmyId) => w.mission!.current.generalDecision!.sides[side].chain!;
function summarize(w: BattleSimulation, side: ArmyId) {
  const s = w.mission!.current,
    c = view(w, side);
  const stats = s.groups.filter((_, i) => w.formations[i].armyId === side).map((g) => g.field!.stats);
  const total = (key: keyof (typeof stats)[number]) => stats.reduce((n, row) => n + row[key], 0);
  return {
    winner: w.winnerArmyId,
    tick: w.tick,
    reason: s.score.reason,
    points: s.score.controlTicks && controlPoints(s.score.controlTicks),
    digest: w.getStateDigest(),
    damage: total('damage'),
    taken: total('taken'),
    braced: total('braced'),
    paired: total('paired'),
    harrying: total('harrying'),
    supported: total('supported'),
    changed: c.changes,
    reformed: c.reformed,
  };
}

function setup(id: string, seed: number, side: ArmyId, policy: Council) {
  const game = loadGame(id)!;
  game.seed = seed;
  game.mission!.generals = side === 0 ? ['command-rules', 'fair'] : ['fair', 'command-rules'];
  return new BattleSimulation(game, false, undefined, undefined, policy);
}

const army = (w: BattleSimulation, side: ArmyId) => {
  const c = view(w, side);
  return {
    directive: c.directive,
    focus: c.focus,
    transfers: c.transfers,
    memory: digestState(c.memory),
    members: c.commanders.map((r) => r.members),
    duties: c.commanders.map((r) => r.duty),
    commandMemory: c.commanders.map((r) => digestState(r.memory)),
  };
};
function sample(w: BattleSimulation, j: number) {
  const f = w.formations[j],
    g = w.mission!.current.groups[j],
    a = g.field!.order;
  return {
    id: f.id,
    kind: f.unitType,
    role: g.profile.role,
    drill: g.profile.drill,
    stock: g.tokens,
    task: a.task,
    method: a.method ?? null,
    issued: a.tick,
    partner: w.formations[a.partner]?.id ?? null,
    post: g.post,
    x: g.goalX,
    z: g.goalZ,
  };
}

function dispatch(w: BattleSimulation, side: ArmyId) {
  const s = w.mission!.current;
  return s
    .generalDecision!.sides[side].recipients.filter((r) => r.accepted)
    .map((r) => {
      const g = s.groups[r.groupIndex],
        a = g.field!.order;
      return [r.groupId, r.task, r.post, a.method ?? null, a.partner, g.goalX, g.goalZ];
    });
}

export function effects(id: string, seed: number, side: ArmyId, policy: Council, ordinal = 0) {
  let slot = -1,
    changes = 0,
    decisions = 0;
  const alternate: Council = {
    fingerprint: policy.fingerprint,
    pick(b, k, duty, units, options, memory) {
      const normal = policy.pick(b, k, duty, units, options, memory);
      if (changes || k < 0 || decisions++ !== ordinal) return normal;
      const other = normal.logits
        .map((_, i) => i)
        .filter((i) => i !== normal.index)
        .sort((a, b) => normal.logits[b] - normal.logits[a])[0];
      assert(options[other] && options[other].id !== options[normal.index].id);
      slot = k;
      changes++;
      return { ...normal, index: other };
    },
  };
  const a = setup(id, seed, side, policy),
    b = setup(id, seed, side, alternate);
  const limit = a.mission!.spec.seconds * 20;
  let before = '';
  // Some commands have just one legal opening. Intervene only on a
  // genuinely available choice. Record a negative case if none occurs.
  while (!changes && a.winnerArmyId < 0 && a.tick < limit) {
    if (a.tick % 100 === 19) {
      before = a.getStateDigest();
      assert.equal(before, b.getStateDigest());
    }
    a.step();
    b.step();
  }
  if (!changes) {
    assert.equal(a.getStateDigest(), b.getStateDigest());
    return {
      id,
      seed,
      side,
      ordinal,
      policy: policy.fingerprint,
      eligible: false,
      decisions,
      chosen: summarize(a, side),
    };
  }
  assert.equal(changes, 1);
  const interventionTick = a.tick;
  const start = army(a, side);
  assert.deepEqual(start, army(b, side));
  const A = view(a, side).commanders[slot],
    B = view(b, side).commanders[slot];
  assert.equal(A.alternative, B.goal);
  const members = A.members;
  assert(members.length > 0);
  for (const [k, other] of view(a, side).commanders.entries()) {
    if (k === slot) continue;
    assert.deepEqual(other, view(b, side).commanders[k]);
    for (const j of other.members) assert.deepEqual(sample(a, j), sample(b, j));
  }
  const orders = members.map((j) => [sample(a, j), sample(b, j)]);
  assert(orders.some(([first, second]) => digestState(first) !== digestState(second)));
  const events: Record<string, { tick: number; subject: string; chosen: unknown; alternative: unknown }> = {};
  function compare(key: string, subject: string, x: unknown, y: unknown) {
    if (!events[key] && JSON.stringify(x) !== JSON.stringify(y))
      events[key] = { tick: a.tick, subject, chosen: x, alternative: y };
  }
  const delayed = members.filter((_, k) => digestState(orders[k][0]) !== digestState(orders[k][1]));
  const route = (w: BattleSimulation, j: number) => {
    const g = w.mission!.current.groups[j],
      f = w.formations[j],
      v = g.field!;
    return {
      tick: w.tick,
      unit: f.id,
      phase: f.movement.phase,
      action: g.intent,
      reason: g.reason,
      assigned: g.assignedAt,
      anchor: [f.anchorX, f.anchorZ],
      leg: v.leg && [v.leg.x, v.leg.z],
    };
  };
  const routeSamples: ReturnType<typeof route>[][] = [];
  const x = a.mission!.current,
    y = b.mission!.current;
  function track() {
    if (!events.motion && a.tick - interventionTick <= 800 && a.tick % 100 === 20)
      for (const j of delayed) routeSamples.push([route(a, j), route(b, j)]);
    for (const j of members) {
      const u = x.groups[j],
        v = y.groups[j],
        f = a.formations[j],
        g = b.formations[j];
      if (!events.motion) {
        for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
          const k = 4 * i;
          if (a.kinematicsA[k] === b.kinematicsA[k] && a.kinematicsA[k + 1] === b.kinematicsA[k + 1])
            continue;
          compare(
            'motion',
            f.id + '/' + i,
            [a.kinematicsA[k], a.kinematicsA[k + 1]],
            [b.kinematicsA[k], b.kinematicsA[k + 1]],
          );
          break;
        }
      }
      if (!events.arrival) compare('arrival', f.id, u.field!.inside, v.field!.inside);
      if (!events.action) compare('action', f.id, u.intent, v.intent);
      if (!events.combat)
        compare(
          'combat',
          f.id,
          { stock: u.tokens, alive: f.aliveCount, hits: u.field!.stats.damage, taken: u.field!.stats.taken },
          { stock: v.tokens, alive: g.aliveCount, hits: v.field!.stats.damage, taken: v.field!.stats.taken },
        );
    }
    if (a.tick > interventionTick && a.tick % 100 === 20) {
      const ca = view(a, side),
        cb = view(b, side);
      compare('army', 'army', [ca.directive, ca.focus, ca.transfers], [cb.directive, cb.focus, cb.transfers]);
      compare('followUp', 'accepted unit orders', dispatch(a, side), dispatch(b, side));
      compare(
        'roster',
        'commands',
        ca.commanders.map((k) => k.members),
        cb.commanders.map((k) => k.members),
      );
      compare('response', 'selected dispatch', ca.report ?? null, cb.report ?? null);
    }
    if (!events.report && (x.command!.dispatches.length || y.command!.dispatches.length))
      compare(
        'report',
        'delivered dispatches',
        fairGeneralView(a, side).dispatches,
        fairGeneralView(b, side).dispatches,
      );
  }
  track();
  while (a.winnerArmyId < 0 && b.winnerArmyId < 0 && a.tick < limit) {
    a.step();
    b.step();
    track();
  }
  for (const w of [a, b]) {
    while (w.winnerArmyId < 0 && w.tick < limit) w.step();
    assert(w.winnerArmyId >= 0 && w.mission!.current.score.reason);
  }
  return {
    id,
    seed,
    side,
    ordinal,
    eligible: true,
    interventionTick,
    before,
    policy: policy.fingerprint,
    start,
    slot,
    choice: A.tactic,
    alternative: B.tactic,
    orders,
    routeSamples,
    events,
    chosen: summarize(a, side),
    other: summarize(b, side),
  };
}
