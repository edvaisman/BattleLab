/** Which orders in the default Valley game make a physical difference?
 * Omit a single unpaired delivery in an offline branch. Keep both councils,
 * all other orders and the troops' own movement and combat rules running. */
import assert from 'node:assert/strict';
import { FIELD_RULES, profileGame } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { play, type Trace, type Withhold } from './trace.js';

const game = profileGame('v4_wooded_valley')!;
assert.equal(game.mission!.commandRules, FIELD_RULES);
const response: Withhold = { tick: 1320, side: 1, i: 14 };
const counter: Withhold = { tick: 2220, side: 0, i: 4 };
const saveAt = 1200,
  limit = 2620;
type Save = ReturnType<BattleSimulation['captureSnapshot']>;
type Order = Trace['reviews'][number]['orders'][number];
const decision = (t: Trace, { tick, side }: Withhold) =>
  t.reviews.find((r) => r.tick === tick && r.side === side)!;
const bySide = (w: BattleSimulation) =>
  [0, 1].map((s) => w.formations.reduce((n, f) => n + (f.armyId === s ? f.aliveCount : 0), 0));
const name = (i: number) => game.formations[i].id;

function run(start?: Save, omit?: Withhold) {
  let save: Save | undefined;
  const frames = new Map<number, ReturnType<typeof frame>>();
  const hashes = new Map<number, string>();
  function frame(w: BattleSimulation) {
    const units = [counter.i, response.i].map((i) => {
      const f = w.formations[i];
      return {
        x: f.centroidX,
        z: f.centroidZ,
        spent: w.mission!.current.groups[i].stats.spent,
        alive: f.aliveCount,
      };
    });
    return { units, living: bySide(w) };
  }
  const trace = play(game, {
    start,
    omit,
    limit,
    after(w) {
      if (w.tick === saveAt) save = structuredClone(w.captureSnapshot());
      if (w.tick === response.tick - 1 || w.tick === counter.tick - 1 || w.tick === limit)
        hashes.set(w.tick, w.getStateDigest());
      if (w.tick >= saveAt + 1) frames.set(w.tick, frame(w));
    },
  });
  assert.equal(trace.summary.tick, limit);
  return { trace, hashes, frames, save };
}

const live = run();
assert(live.save);
const resumed = run(live.save);
assert.deepEqual(resumed.hashes, live.hashes);
assert.deepEqual(resumed.frames, live.frames);
const fromReply = (r: Trace['reviews'][number]) => r.tick >= response.tick;
assert.deepEqual(resumed.trace.reviews.filter(fromReply), live.trace.reviews.filter(fromReply));

function accepted(who: Withhold, method: Order['method'], seen?: number) {
  const review = decision(live.trace, who);
  const order = review.orders.find((o) => o.i === who.i)!;
  assert.equal(order.method, method);
  const action = live.trace.effects.find((e) => e.tick === who.tick && e.i === who.i)!;
  assert(action.moved && action.moved > who.tick);
  const input = review.input!;
  if (seen !== undefined) {
    const report = input.contact!;
    assert.equal(report.flag, seen); // offline identity only
    assert.equal(report.role, 'unknown');
    assert(
      report.observed < report.received && report.received <= who.tick && who.tick - report.observed < 120,
    );
    assert.notDeepEqual(input.choice, input.noSight);
  }
  return {
    tick: who.tick,
    formation: name(who.i),
    report: input.contact,
    plan: input.choice,
    withoutSight: input.noSight,
    order,
    action,
  };
}

const attack = accepted({ tick: 520, side: 0, i: 1 }, 'push');
const reply = accepted(response, 'cover', 1);
const answer = accepted(counter, 'cover', 14);

function suppress(which: Withhold) {
  const other = run(live.save, which);
  const a = decision(resumed.trace, which),
    b = decision(other.trace, which);
  const before = (r: Trace['reviews'][number]) =>
    r.tick < which.tick || (r.tick === which.tick && r.side !== which.side);
  assert.deepEqual(resumed.trace.reviews.filter(before), other.trace.reviews.filter(before));
  const prefix = which.tick - 1;
  assert.equal(other.hashes.get(prefix), live.hashes.get(prefix));
  assert.deepEqual(a.input, b.input);
  assert.deepEqual(a.transfers, b.transfers);
  assert.deepEqual(
    a.orders.filter((o) => o.i !== which.i),
    b.orders,
  );
  assert.deepEqual(
    a.commanders.map((c) => ({ ...c, accepted: c.accepted - Number(c.members.includes(which.i)) })),
    b.commanders,
  );
  let motion: number | undefined,
    metre: number | undefined,
    fire: number | undefined,
    losses: number | undefined;
  const i = which.side;
  for (let tick = which.tick; tick <= limit; tick++) {
    const l = live.frames.get(tick)!,
      r = other.frames.get(tick)!;
    const x = l.units[i],
      y = r.units[i];
    const gap = Math.hypot(x.x - y.x, x.z - y.z);
    if (gap > 0) motion ??= tick;
    if (gap >= 1) metre ??= tick;
    if (x.spent !== y.spent) fire ??= tick;
    if (l.living.some((n, s) => n !== r.living[s])) losses ??= tick;
  }
  assert(motion && metre && fire && losses);
  const later = decision(other.trace, counter);
  return {
    omit: which,
    commonThrough: prefix,
    digest: live.hashes.get(prefix),
    motion,
    metre,
    fire,
    losses,
    at111s: {
      contact: later.input!.contact,
      plan: later.input!.choice,
      orders: later.orders.map((o) => [name(o.i), o.method]),
    },
    finalDigest: other.hashes.get(limit),
    living: other.frames.get(limit)!.living,
  };
}
const noReply = suppress(response),
  noCounter = suppress(counter);
assert.notDeepEqual(noReply.at111s.plan, answer.plan);
assert.deepEqual(noCounter.at111s.plan, answer.plan);
console.log(
  JSON.stringify(
    {
      id: game.id,
      seed: game.seed,
      field: game.mission!.commandRules,
      saveAt,
      limit,
      attack,
      reply,
      answer,
      finalDigest: live.hashes.get(limit),
      living: live.frames.get(limit)!.living,
      noReply,
      noCounter,
    },
    null,
    2,
  ),
);
