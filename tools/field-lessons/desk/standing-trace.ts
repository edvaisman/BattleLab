/** Follow real assignments in the teaching examples. Descriptive only.
 * A passive reader records local execution. It never asks the simulation to
 * plan or order speculative work. The policies receive only their own boards. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BattleSimulation } from '@battlelab/simulation-core';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { field } from '../../../apps/web/src/desk/engine.js';
import { first } from '../../../apps/web/src/desk/rules.js';
import { finish } from '../../../apps/web/src/desk/report.js';
import { Watch } from '../../../apps/web/src/desk/standing.js';
import { suggestion } from '../../../apps/web/src/desk/standing-panel.js';

const destination = process.argv[2];
assert(destination);
mkdirSync(destination, { recursive: true });

function local(w: BattleSimulation, i: number) {
  const g = w.mission!.current.groups[i];
  const q = g.field!;
  const f = w.formations[i];
  const { contacts, taken, damage, deflected, harrying, braced, supported } = q.stats;
  const { spent, blocks } = g.stats;
  return {
    tick: w.tick,
    unit: i,
    at: g.assignedAt,
    intent: g.intent,
    why: g.reason,
    alive: f.aliveCount,
    routing: f.isRouting,
    phase: g.rally?.phase,
    stock: g.tokens,
    x: f.centroidX,
    z: f.centroidZ,
    inside: q.inside,
    leg: q.leg?.intent,
    stats: { contacts, taken, damage, deflected, harrying, braced, supported, spent, blocks },
  };
}
function canonical(n: number) {
  return Math.round(n * 1000) / 1000;
}
function track(w: BattleSimulation, i: number) {
  const before = local(w, i);
  const legs: { tick: number; intent: string; why: string; leg?: string }[] = [];
  const durations: Record<string, number> = {};
  let last = before,
    distance = 0,
    inside = 0,
    seconds = 0,
    goal: { tick: number; x: number; z: number; method?: string; slot?: number } | undefined;
  let closest = Infinity,
    initial = 0,
    stop = '';
  function add() {
    if (stop) return;
    const a = local(w, i);
    if (!goal) {
      const g = w.mission!.current.groups[i];
      const o = g.field!.order;
      goal = { tick: g.assignedAt, x: g.goalX, z: g.goalZ, method: o.method, slot: o.issuer?.slot };
      initial = Math.hypot(goal.x - a.x, goal.z - a.z);
      closest = initial;
    }
    if (a.at !== goal.tick) {
      stop = 'new order';
      return;
    }
    if (a.routing || !a.alive || a.phase === 'reforming') {
      stop = 'unavailable';
      return;
    }
    if (
      !legs.length ||
      legs.at(-1)?.intent !== a.intent ||
      legs.at(-1)?.why !== a.why ||
      legs.at(-1)?.leg !== a.leg
    )
      legs.push({ tick: a.tick, intent: a.intent, why: a.why, leg: a.leg });
    durations[a.intent] = (durations[a.intent] ?? 0) + 1;
    if (last !== before) distance += Math.hypot(a.x - last.x, a.z - last.z);
    inside += a.inside;
    if (a.inside > 0) seconds++;
    closest = Math.min(closest, Math.hypot(goal.x - a.x, goal.z - a.z));
    last = a;
  }
  function report() {
    assert(goal);
    assert.equal(
      last.tick - before.tick,
      Object.values(durations).reduce((x, y) => x + y, 0),
    );
    return {
      unit: i,
      goal,
      first: before.tick + 1,
      last: last.tick,
      stop: stop || 'cutoff',
      initial: canonical(initial),
      closest: canonical(closest),
      travel: canonical(distance),
      secondsAnyInside: seconds / 20,
      personSecondsInside: inside / 20,
      alive: [before.alive, last.alive],
      stock: [before.stock, last.stock],
      durations,
      events: Object.fromEntries(
        Object.entries(last.stats).map(([name, total]) => [
          name,
          canonical(total - before.stats[name as keyof typeof before.stats]),
        ]),
      ),
      legs,
    };
  }
  return { add, report };
}

for (const rival of ['daring-v1', 'balanced-v1'] as const)
  for (const apply of [false, true]) {
    const ridge = rival === 'daring-v1';
    const target = ridge ? 1020 : 1720;
    const who = ridge ? [1, 8] : [5];
    const setup = { ...first, rival };
    const order = new Watch({ ...suggestion, sector: ridge ? -1 : 2 }, first.start, 0, apply);
    const learned = policyFor('neural-v2'),
      other = policyFor(rival);
    const actor: Council = {
      fingerprint: 'command-desk-v1',
      pick(...args) {
        const [b, slot, , , menu] = args;
        if (b.v.side !== 0) return other.pick(...args);
        const normal = learned.pick(...args);
        return order.decide(b, slot, menu, normal);
      },
    };
    const w = new BattleSimulation(field(setup), false, undefined, undefined, actor);
    while (w.tick < target - 1) w.step();
    const before = w.getStateDigest();
    const tracks = who.map((i) => track(w, i));
    const work: unknown[] = [];
    const control: number[][] = [];
    while (w.winnerArmyId < 0) {
      w.step();
      if (w.tick > target + 1000) continue;
      tracks.forEach((t) => t.add());
      if (w.tick % 100 === 20) {
        const m = w.mission!.current;
        const reviews = ([0, 1] as const).map((i) => {
          const a = m.generalDecision!.sides[i];
          assert(!a.neuralFallback && a.vision === 'fair-reports');
          return {
            id: a.chain!.directive,
            focus: a.chain!.focus,
            accepted: a.recipients
              .filter((x) => x.accepted)
              .map((x) => {
                const o = m.groups[x.groupIndex].field!.order;
                return [x.groupIndex, o.issuer!.slot, o.method, o.partner, canonical(o.x), canonical(o.z)];
              }),
          };
        });
        work.push({ tick: w.tick, reviews });
        control.push([
          w.tick,
          ...m.score.controlTicks!,
          ...who.flatMap((i) => [w.formations[i].aliveCount, m.groups[i].field!.inside]),
        ]);
      }
    }
    const r = finish(w, 0);
    const expected = ridge
      ? apply
        ? [5921, 2400, 2140, 762]
        : [5394, 0, 2400, 809]
      : apply
        ? [3726, 0, 2400, 616]
        : [3464, 0, 2400, 613];
    assert.deepEqual([r.tick, r.own, r.other, r.losses], expected);
    assert(order.receipt.order?.tick === target);
    const units = tracks.map((t) => t.report());
    const row = { rival, apply, before, order: order.receipt, units, control, work, end: r };
    const path = join(destination, rival + (apply ? '-with' : '-without') + '.json');
    const text = JSON.stringify(row) + '\n';
    if (existsSync(path)) assert.equal(readFileSync(path, 'utf8'), text);
    else writeFileSync(path, text, { flag: 'wx' });
    console.log(
      rival,
      apply,
      r.tick,
      units.map(({ legs, ...r }) => r),
    );
  }
