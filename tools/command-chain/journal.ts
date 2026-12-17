/** Observer-only extracts from a normal deterministic replay. Each map dot
 * is an actual person at a sampled tick. Neither actor sees this view. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DRILLS, serializeScenario, type ScenarioV1 } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  LifecycleState,
  controlPoints,
  taskNames,
  unpackFormationIdx,
  unpackLifecycle,
} from '@battlelab/simulation-core';
import { chainMode } from '../../packages/simulation-core/src/v3/chain/types.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { execution, sectorName } from '../../apps/web/src/command/commandTree.js';
import { TransferLedger } from './transfer.js';

const round = (x: number) => Math.round(x * 10) / 10;
const sides = [0, 1] as const;
function issue(w: BattleSimulation) {
  const state = w.mission!.current;
  return {
    tick: w.tick,
    sides: sides.map((side) => {
      const r = state.generalDecision!.sides[side],
        c = r.chain!;
      assert(c && r.lastReviewTick === w.tick && !r.neuralFallback);
      return {
        goal: c.goal,
        focus: c.focus,
        directive: c.directive,
        choices: c.choices,
        alternative: c.alternative,
        gap: c.choices > 1 ? c.score - c.runnerUp : null,
        memory: c.memory?.slice(),
        updates: c.updates,
        report: c.report && { ...c.report },
        transfer: c.transfers.map((t) => ({ ...t })),
        reserve: c.reserves.slice(),
        unavailable: c.unavailable.slice(),
        commanders: c.commanders.map((k) => ({
          name: sectorName(w, side, k.slot),
          slot: k.slot,
          duty: k.duty,
          tactic: k.tactic,
          goal: k.goal,
          choices: k.choices,
          alternative: k.alternative,
          gap: k.choices > 1 ? k.score - k.runnerUp : null,
          memory: k.memory?.slice(),
          updates: k.updates,
          members: k.members.slice(),
          issued: k.accepted,
        })),
        issued: r.recipients.map((row) => {
          const j = row.groupIndex,
            g = state.groups[j],
            o = g.field!.order;
          assert(row.accepted && o.tick === w.tick && o.issuer);
          const slot = o.issuer.slot;
          assert(c.commanders[slot].members.includes(j));
          return {
            j,
            slot,
            task: taskNames[o.task],
            method: o.method,
            reason: o.reason,
            partner: o.partner,
            x: round(o.x),
            z: round(o.z),
          };
        }),
      };
    }),
  };
}

export function sample(w: BattleSimulation, review: number) {
  const { groups, score } = w.mission!.current;
  // Group soldiers by immutable formation index. Preserve actual, potentially
  // noncompact positions. Include routing people, exclude the dead or withdrawn.
  const people = w.formations.map(() => [] as number[]);
  for (let i = 0; i < w.agentCount; i++) {
    const id = w.identityPacked[i];
    if (unpackLifecycle(id) > LifecycleState.ROUTING) continue;
    const j = unpackFormationIdx(id);
    people[j].push(Math.round(w.kinematicsA[i * 4] * 10), Math.round(w.kinematicsA[i * 4 + 1] * 10));
  }
  const buffer = Buffer.allocUnsafe(w.agentCount * 4);
  let cursor = 0;
  const units = w.formations.map((f) => {
    const j = f.index,
      g = groups[j],
      a = g.field!,
      o = a.order,
      p = people[j];
    for (const x of p) cursor = buffer.writeInt16LE(x, cursor);
    return {
      x: round(f.centroidX),
      z: round(f.centroidZ),
      alive: f.aliveCount,
      shown: p.length / 2,
      active: g.active,
      status: execution(w, j),
      inside: a.inside,
      shots: g.stats.spent,
      damage: round(a.stats.taken),
      remaining: g.tokens,
      charges: a.stats.charges,
      braced: a.stats.braced,
      movingShots: a.stats.harrying,
      mounted: g.riding,
      released: g.released,
      task: taskNames[o.task],
      method: o.method,
      assigned: o.tick,
      issuer: o.issuer?.slot,
      partner: o.partner,
      target: [round(o.x), round(o.z)],
      leg: a.leg ? [round(a.leg.x), round(a.leg.z)] : null,
    };
  });
  return {
    tick: w.tick,
    review,
    units,
    points: score.controlTicks ? controlPoints(score.controlTicks) : null,
    present: score.present.slice(),
    leaders: score.zones.map((z) => z.leader),
    people: buffer.subarray(0, cursor).toString('base64'),
  };
}

export function journal(setup: ScenarioV1, stride = 20, limit?: number) {
  assert(setup.mission?.engine === 'command-v1' && setup.mission.generals?.every(chainMode));
  assert(Number.isSafeInteger(stride) && stride > 0);
  const game = structuredClone(setup);
  const reviews: ReturnType<typeof issue>[] = [];
  const frames: ReturnType<typeof sample>[] = [];
  const w: BattleSimulation = new BattleSimulation(game, false, undefined, undefined, undefined, () => {
    reviews.push(issue(w));
  });
  const state = w.mission!.current;
  const { board, zones } = fairGeneralView(w, 0);
  const units = w.formations.map((f) => {
    const j = f.index,
      g = state.groups[j],
      gear = g.field!.gear;
    return {
      id: f.id,
      name: f.name,
      side: f.armyId,
      count: f.initialCount,
      role: g.profile.role,
      drill: DRILLS[g.profile.drill],
      type: f.unitType,
      shield: gear.panel,
      reach: gear.reach,
      volley: gear.volley,
      ammo: g.tokens,
      protection: gear.protection,
    };
  });
  const ledgers = sides.map((side) => new TransferLedger(side));
  const horizon = limit ?? setup.mission.seconds * 20;
  frames.push(sample(w, -1));
  while (w.tick < horizon && w.winnerArmyId < 0) {
    w.step();
    for (const l of ledgers) l.watch(w);
    if (w.tick % stride === 0 || w.tick % 100 === 20 || w.tick === horizon || w.winnerArmyId >= 0)
      frames.push(sample(w, reviews.length - 1));
  }
  if (limit === undefined) assert(w.winnerArmyId >= 0 && state.score.reason);
  const text = serializeScenario(setup);
  return {
    version: 1,
    name: setup.name,
    id: setup.id,
    seed: setup.seed,
    controllers: setup.mission.generals,
    armies: setup.armies.map((a) => a.name),
    scenario: text,
    sha256: createHash('sha256').update(text).digest('hex'),
    board,
    zones: zones.map(({ x, z, radius }) => ({ x, z, radius })),
    units,
    reviews,
    membership: ledgers.map((l, i) =>
      l.summary(reviews.reduce((n, r) => n + r.sides[i].transfer.filter((t) => t.from >= 0).length, 0)),
    ),
    frames,
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: state.score.reason,
    digest: w.getStateDigest(),
  };
}
