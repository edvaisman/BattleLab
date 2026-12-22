/** Why can the same movement samples precede a different result?
 * Replay the first North Market training block from tick zero, checking
 * bodies and resources every tick. Never use this audit to select a model. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { chooser, type Fixture, menu, reference, setup } from './field-menu.js';

type Row = ReturnType<typeof menu>;
type Choice = NonNullable<Row['decision']>;
function world(job: Fixture, d: Choice, index: number) {
  const normal = chooser(job, reference, 'learn');
  let count = 0;
  const policy: Council = {
    fingerprint: normal.fingerprint,
    pick(...args) {
      const best = normal.pick(...args);
      if (args[0].v.side !== job.seat || args[1] !== d.slot || args[0].v.tick !== d.tick) return best;
      count++;
      assert.equal(best.index, d.selected);
      assert.deepEqual(best.logits, d.scores);
      assert.deepEqual(best.memory, d.memory);
      return { ...best, index };
    },
  };
  return { w: new BattleSimulation(setup(job), false, undefined, undefined, policy), times: () => count };
}

function compare(job: Row, index: number) {
  const d = job.decision!,
    a = world(job, d, d.selected),
    b = world(job, d, index);
  const x = a.w,
    y = b.w;
  const first: Record<string, { tick: number; group?: string; values?: unknown }> = {};
  const frames: unknown[] = [];
  const one = job.branches[d.selected],
    two = job.branches[index];
  const j = (one.orders[0] ?? two.orders[0]).j;
  const sample = (w: BattleSimulation, k: number) => {
    const f = w.formations[k],
      g = w.mission!.current.groups[k],
      v = g.field!;
    return {
      unit: f.id,
      role: g.profile.role,
      method: v.order.method,
      task: v.order.task,
      leg: v.leg?.intent,
      until: v.leg?.expires,
      people: f.aliveCount,
      inside: v.inside,
      stock: g.tokens,
      at: [+f.centroidX.toFixed(2), +f.centroidZ.toFixed(2)],
    };
  };
  while (x.winnerArmyId < 0 && y.winnerArmyId < 0) {
    assert(x.tick < job.base.ticks && y.tick < two.ticks);
    x.step();
    y.step();
    const tick = x.tick;
    if (tick === d.tick - 1) assert(x.getStateDigest() === job.prefix && y.getStateDigest() === job.prefix);
    if (tick < d.tick) continue;
    const X = x.mission!.current,
      Y = y.mission!.current;
    for (const f of x.formations) {
      const k = f.index,
        g = y.formations[k],
        group = f.id;
      if (!first.centroid && (f.centroidX !== g.centroidX || f.centroidZ !== g.centroidZ))
        first.centroid = { tick, group, values: [x, y].map((w) => sample(w, k)) };
      if (!first.intent && X.groups[k].field!.leg?.intent !== Y.groups[k].field!.leg?.intent)
        first.intent = { tick, group, values: [x, y].map((w) => sample(w, k)) };
      if (!first.inside && X.groups[k].field!.inside !== Y.groups[k].field!.inside)
        first.inside = { tick, group };
      if (!first.move || !first.condition)
        for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
          const h = 4 * i;
          if (
            !first.move &&
            (x.kinematicsA[h] !== y.kinematicsA[h] || x.kinematicsA[h + 1] !== y.kinematicsA[h + 1])
          )
            first.move = { tick, group };
          if (
            !first.condition &&
            (x.hp[i] !== y.hp[i] ||
              x.ammo[i] !== y.ammo[i] ||
              x.stamina[i] !== y.stamina[i] ||
              x.attackCooldown[i] !== y.attackCooldown[i])
          )
            first.condition = { tick, group };
        }
    }
    if (!first.points && X.score.controlTicks!.some((v, i) => v !== Y.score.controlTicks![i]))
      first.points = { tick };
    if (
      job.base.winner !== two.winner &&
      (tick === d.tick || tick === d.tick + 99 || tick === first.move?.tick || tick === first.points?.tick)
    )
      frames.push({ tick, pair: [x, y].map((w) => sample(w, j)) });
  }
  for (const [run, arm] of [
    [a, one],
    [b, two],
  ] as const) {
    while (run.w.winnerArmyId < 0 && run.w.tick < arm.ticks) run.w.step();
    assert(run.times() === 1 && run.w.getStateDigest() === arm.digest);
  }
  return {
    seed: job.seed,
    seat: job.seat,
    rival: job.rival,
    tick: d.tick,
    slot: d.slot,
    duty: d.duty,
    first,
    frames,
    choices: [one, two].map((r) => ({
      label: r.label,
      ticks: r.ticks,
      winner: r.winner,
      points: r.points,
      losses: r.losses,
      digest: r.digest,
    })),
  };
}

for (let i = 0; i < 576; i++) {
  const job: Row = JSON.parse(
    readFileSync(join(process.argv[2], String(i).padStart(5, '0') + '.json'), 'utf8'),
  );
  assert(
    job.id === 'neon_north_market_peer_40v40' &&
      job.seed === 9400000 + Math.floor(i / 192) * 1000 + Math.floor((i % 192) / 2) &&
      job.seat === i % 2,
  );
  if (!job.decision || job.branches.some((r) => r.motion !== job.branches[0].motion)) continue;
  job.branches.forEach((_, index) => {
    if (index !== job.decision!.selected) console.log(JSON.stringify({ i, index, ...compare(job, index) }));
  });
}
