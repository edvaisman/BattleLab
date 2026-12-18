/** Exchange the two complete team blocks while preserving local IDs and order.
 * Compare at equal ticks, not raw replay hashes (which include array ordinals). */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';

export function listing(
  s: ScenarioV1,
  limit = s.mission!.seconds * 20,
  observeReview?: (a: BattleSimulation, b: BattleSimulation) => void,
  observers?: readonly {
    policy: Council;
    before?: (w: BattleSimulation) => void;
    after?: (w: BattleSimulation) => void;
  }[],
) {
  const t = structuredClone(s);
  t.formations.sort((a, b) => b.armyId - a.armyId);
  const x = structuredClone(s);
  x.formations.sort((a, b) => a.armyId - b.armyId);
  if (observers) assert.equal(observers.length, 2);
  const a = new BattleSimulation(x, false, undefined, undefined, observers?.[0].policy),
    b = new BattleSimulation(t, false, undefined, undefined, observers?.[1].policy);
  const pairs = a.formations.map((f) => {
    const g = b.formations.find((y) => y.id === f.id)!;
    const view = (w: BattleSimulation, i: number) =>
      new Uint32Array(w.kinematicsA.buffer, 16 * i, 4 * f.initialCount);
    return { f, g, x: view(a, f.startAgentIdx), y: view(b, g.startAgentIdx) };
  });
  const first: Record<string, { tick: number; unit?: string }> = {};
  const target = (w: BattleSimulation, i: number) => w.formations[i]?.id ?? null;
  function order(w: BattleSimulation, i: number) {
    const g = w.mission!.current.groups[i],
      r = g.field!.order;
    return [g.post, g.released, r.task, r.tick, r.method, r.issuer, r.x, r.z, target(w, r.partner)];
  }
  const compareBodies = (tick: number) => {
    for (const { f, g, x, y } of pairs) {
      assert.equal(f.initialCount, g.initialCount);
      if (!first.motion)
        for (let j = 0; j < x.length; j++)
          if (x[j] !== y[j]) {
            first.motion = { tick, unit: f.id };
            break;
          }
      if (!first.condition)
        for (let j = 0; j < f.initialCount; j++) {
          const l = f.startAgentIdx + j,
            r = g.startAgentIdx + j;
          if (
            a.hp[l] !== b.hp[r] ||
            a.ammo[l] !== b.ammo[r] ||
            a.stamina[l] !== b.stamina[r] ||
            a.attackCooldown[l] !== b.attackCooldown[r]
          ) {
            first.condition = { tick, unit: f.id };
            break;
          }
        }
    }
  };
  compareBodies(0);
  let reviews = 0;
  while (a.winnerArmyId < 0 && b.winnerArmyId < 0 && a.tick < limit) {
    if (observers && a.tick % 100 === 19) {
      observers[0].before?.(a);
      observers[1].before?.(b);
    }
    a.step();
    b.step();
    observers?.[0].after?.(a);
    observers?.[1].after?.(b);
    const tick = a.tick;
    if (tick % 100 === 20) {
      reviews++;
      observeReview?.(a, b);
    }
    compareBodies(tick);
    for (const { f, g } of pairs) {
      const u = a.mission!.current.groups[f.index],
        v = b.mission!.current.groups[g.index];
      if (!first.sight && u.field!.aim !== v.field!.aim) {
        const ua = u.field!.aim,
          va = v.field!.aim;
        if (ua.length !== va.length || ua.some((p, j) => p.x !== va[j].x || p.z !== va[j].z))
          first.sight = { tick, unit: f.id };
      }
      if (!first.people && (u.field!.inside !== v.field!.inside || f.aliveCount !== g.aliveCount))
        first.people = { tick, unit: f.id };
      if (
        tick % 100 === 20 &&
        !first.order &&
        JSON.stringify(order(a, f.index)) !== JSON.stringify(order(b, g.index))
      )
        first.order = { tick, unit: f.id };
    }
    if (
      !first.objective &&
      (a.mission!.current.score.held !== b.mission!.current.score.held ||
        a.mission!.current.score.leader !== b.mission!.current.score.leader)
    )
      first.objective = { tick };
    if (
      !first.points &&
      a.mission!.current.score.controlTicks?.some((p, j) => p !== b.mission!.current.score.controlTicks?.[j])
    )
      first.points = { tick };
  }
  const result = [a, b].map((w) => {
    while (w.winnerArmyId < 0 && w.tick < limit) w.step();
    return {
      tick: w.tick,
      winner: w.winnerArmyId,
      points: w.mission!.current.score.controlTicks,
      digest: w.getStateDigest(),
    };
  });
  if (result[0].winner !== result[1].winner || result[0].tick !== result[1].tick)
    first.result = { tick: Math.min(a.tick, b.tick) };
  return {
    id: s.id,
    seed: s.seed,
    modes: s.mission!.generals,
    version: s.mission!.commandRules ?? 'original',
    reviews,
    first,
    result,
  };
}

if (process.argv.includes('--known')) {
  for (const id of ['neon_valley_seals', 'neon_reed_crossing', 'v3_district']) {
    const district = id === 'v3_district';
    for (const seat of district ? [1, 0] : [0]) {
      for (const seed of district
        ? [15500001, 15500000, 15500002]
        : Array.from({ length: 12 }, (_, i) => 15000000 + i)) {
        const game = loadGame(id)!;
        game.seed = seed;
        game.mission!.generals = ['fair', 'fair'];
        if (district) game.mission!.generals[seat] = 'neural-v1';
        for (const fixed of [false, true]) {
          if (fixed) game.mission!.commandRules = 'profiles-v1';
          const row = listing(game);
          assert(row.result.every((a) => a.winner >= 0));
          console.log(JSON.stringify(row));
        }
      }
    }
  }
}
