/** Replay the first optional reassignment in the first two games in frozen
 * sampler order. Replace one General selection only. Field orders, later
 * actions, casualties and scoring remain entirely under normal simulation. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { isProfile } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import frozen from '../../benchmarks/v3/profiles/v4/frozen.json';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { SideGeneralMemory } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import type { DirectivePlan, CommandState } from '../../packages/simulation-core/src/v3/chain/types.js';

function frame(w: BattleSimulation) {
  const s = w.mission!.current;
  const marker = (n: number) => Math.round(100 * n) / 100;
  const bodies = w.formations.map((f) => {
    const g = s.groups[f.index],
      o = g.field!.order;
    return [
      marker(f.centroidX),
      marker(f.centroidZ),
      f.aliveCount,
      g.field!.inside,
      f.kills,
      o.issuer?.slot ?? -1,
      o.method ?? o.task,
      o.tick,
      marker(o.x),
      marker(o.z),
      g.intent,
      g.stats.spent,
    ];
  });
  return {
    t: w.tick,
    bodies,
    control: s.score.controlTicks!.slice(),
    inside: s.score.inside.slice(),
    decision: s.generalDecision!.sides.map((x) => [x.chain!.directive, x.chain!.focus]),
  };
}

function play(g: (typeof frozen.games)[number], change: boolean) {
  const side = g.learner.seat;
  assert(side === 0 || side === 1);
  assert(isProfile(g.rival));
  const game = loadGame(g.id)!;
  game.seed = g.seed;
  game.mission!.generals = side === 0 ? ['balanced-v1', g.rival] : [g.rival, 'balanced-v1'];
  const policy = policyFor('neural-v2');
  assert.notEqual(policy, scripted);
  const decision: {
    tick: number;
    input: string;
    sight?: { observed: number; received: number; source: number; engaged: boolean };
    normal: DirectivePlan;
    alternative: DirectivePlan;
    recurrent: string;
  }[] = [];
  const wrapper: Council = {
    fingerprint: 'offline-training',
    pick(b, slot, duty, units, options, memory) {
      if (b.v.side !== side) return scripted.pick(b, slot, duty, units, options, memory);
      const normal = policy.pick(b, slot, duty, units, options, memory);
      if (slot >= 0 || decision.length || b.v.tick <= 20) return normal;
      assert(options.every((x) => 'transfers' in x));
      const choices = options as DirectivePlan[];
      const alt = choices
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => a.transfers.some((t) => t.from >= 0))
        .sort((a, c) => normal.logits[c.i] - normal.logits[a.i])[0];
      if (!alt) return normal;
      assert.equal(choices[normal.index].transfers.length, 0);
      assert.equal(alt.a.transfers.length, 1);
      const input = digestState({ b, options, memory, normal });
      decision.push({
        tick: b.v.tick,
        input,
        sight: b.contact,
        normal: choices[normal.index],
        alternative: alt.a,
        recurrent: digestState(normal.memory),
      });
      return { ...normal, index: change ? alt.i : normal.index };
    },
  };
  const w = new BattleSimulation(game, false, undefined, undefined, wrapper);
  const state = w.mission!.current;
  const snapshots = [];
  const frames: ReturnType<typeof frame>[] = [];
  const points: number[][] = [];
  let receipt: unknown,
    prefix = '',
    previous = '';
  while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
    if (!decision.length && w.tick % 100 === 19) previous = w.getStateDigest();
    w.step();
    points.push(state.score.controlTicks!.slice());
    if (!decision.length) continue;
    // These full-world readings are only recorded after the orders take effect.
    // No observation from this replay viewer goes back into either controller.
    if ((w.tick - decision[0].tick) % 20 === 0 || w.winnerArmyId >= 0) frames.push(frame(w));
    const { tick, alternative, recurrent } = decision[0];
    const { unit, to: index } = alternative.transfers[0];
    const g = state.groups[unit],
      f = w.formations[unit];
    const { order, inside } = g.field!;
    const d: SideGeneralMemory = state.generalDecision!.sides[side];
    const c: CommandState = d.chain!;
    if (w.tick === tick) {
      prefix = previous;
      assert.equal(digestState(c.memory), recurrent);
      if (change) {
        assert.equal(order.tick, tick);
        assert.equal(order.issuer?.slot, index);
        assert(c.commanders[index].members.includes(unit));
        assert(d.recipients.some((r) => r.accepted && r.groupIndex === unit));
      } else
        assert.equal(c.commanders.find((x) => x.members.includes(unit))?.slot, alternative.transfers[0].from);
      receipt = {
        unit: f.id,
        directive: c.directive,
        focus: c.focus,
        commanders: c.commanders.map((x) => ({ tactic: x.tactic, members: x.members, accepted: x.accepted })),
        accepted: d.recipients
          .filter((o) => o.accepted)
          .map((o) => ({
            id: o.groupId,
            task: o.task,
            method: state.groups[o.groupIndex].field!.order.method,
            issuer: state.groups[o.groupIndex].field!.order.issuer,
          })),
      };
    }
    if (w.tick - tick <= 800) {
      snapshots.push({
        tick: w.tick,
        slot: c.commanders.find((x) => x.members.includes(unit))?.slot ?? -1,
        order: order.tick,
        method: order.method,
        x: f.centroidX,
        z: f.centroidZ,
        inside,
        alive: f.aliveCount,
        kills: f.kills,
        score: state.score.controlTicks?.slice(),
      });
    }
  }
  assert(decision.length === 1 && receipt && w.winnerArmyId >= 0 && prefix);
  const digest = w.getStateDigest();
  if (!change) assert.equal(digest, g.digest);
  return {
    decision: decision[0],
    prefix,
    snapshots,
    receipt,
    frames,
    points,
    roster: w.formations.map((f) => [f.id, f.name, f.armyId]),
    zone: { x: state.score.zones[0].x, z: state.score.zones[0].z, radius: state.score.zones[0].radius },
    result: {
      tick: w.tick,
      digest,
      winner: w.winnerArmyId,
      score: state.score.controlTicks,
      losses: w.getArmySummaries().map((a) => a.casualties),
    },
  };
}

for (const g of frozen.games.slice(0, 2)) {
  const normal = play(g, false),
    alternative = play(g, true);
  assert.deepEqual(normal.decision, alternative.decision);
  assert.equal(normal.prefix, alternative.prefix);
  const views = [normal, alternative];
  const { tick } = normal.decision;
  const path = normal.snapshots.map((s, i) => {
    const t = alternative.snapshots[i];
    assert.equal(s.tick, t.tick);
    return {
      tick: s.tick,
      metres: Math.hypot(s.x - t.x, s.z - t.z),
      inside: s.inside !== t.inside,
      losses: s.alive !== t.alive,
      kills: s.kills !== t.kills,
    };
  });
  assert.equal(path.length, 801);
  const scoreStep = normal.points.findIndex(
    (p, i) =>
      i < alternative.points.length &&
      (p[0] !== alternative.points[i][0] || p[1] !== alternative.points[i][1]),
  );
  const first = {
    motion: path.find((x) => x.metres > 0)?.tick,
    oneMetre: path.find((x) => x.metres >= 1)?.tick,
    inside: path.find((x) => x.inside)?.tick,
    score: scoreStep < 0 ? undefined : scoreStep + 1,
    losses: path.find((x) => x.losses)?.tick,
    kills: path.find((x) => x.kills)?.tick,
  };
  const arms = views.map((v) => ({
    receipt: v.receipt,
    frames: v.frames,
    result: v.result,
    insideAt: v.snapshots.find((x) => x.inside > 0)?.tick,
    nextOrder: v.snapshots.find((x) => x.order > tick)?.tick,
    samples: v.snapshots.filter((_, i) => i % 100 === 0),
  }));
  console.log(
    JSON.stringify({
      roster: normal.roster,
      zone: normal.zone,
      rival: g.rival,
      side: g.learner.seat,
      decision: normal.decision,
      prefix: normal.prefix,
      first,
      maxMetres: Math.max(...path.map((x) => x.metres)),
      normal: arms[0],
      alternative: arms[1],
    }),
  );
}
