/** Follow the declared ordinary exchange past the first reply.
 * Did the other army ever receive different orders when just the answering
 * screen was withheld? Keep the first changed input, plan and dispatch
 * separate. A change of label, a different outcome or someone moving into
 * the zone is not by itself a new order. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { directivesFor } from '../../packages/simulation-core/src/v3/chain/general.js';
import { scripted } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Board } from '../../packages/simulation-core/src/v3/chain/types.js';
import { readTrace, schedule } from './league.js';
import { play, type Review, type Withhold } from './trace.js';

const [root, out = root] = process.argv.slice(2);
assert(root);
const rules = JSON.parse(readFileSync(join(root, 'field.json'), 'utf8')).field;
const answer = { tick: 720, side: 0, i: 5 } as const;
const limit = 2420;
type Order = Review['orders'][number];
const physical = ({ i, slot, task, method, mate, target }: Order) => [i, slot, task, method, mate, ...target];
const orders = (r: Review) =>
  r.orders
    .slice()
    .sort((a, b) => a.i - b.i)
    .map(physical);
const plan = (r: Review) => [r.plan, r.focus, r.transfers];
const sameOrders = (x: Review, y: Review) => same(orders(x), orders(y));
const pack = (r: Review) => ({
  tick: r.tick,
  side: r.side,
  plan: r.plan,
  focus: r.focus,
  goal: r.goal,
  transfers: r.transfers,
  observed: r.input,
  orders: r.orders,
});
// Score the input again, without advancing a world. Swap just the public
// possession and point information. Both copies keep their own formations,
// their own losses and the exact contacts and messages they received.
function crossed(before: Board, other: Board) {
  const choose = (b: Board) => {
    const choices = directivesFor(b);
    const selected = choices[scripted.pick(b, -1, 'continue', b.units, choices, undefined).index];
    return [selected.id, selected.focus, selected.transfers.map((t) => [t.unit, t.to])];
  };
  const alt = structuredClone(before);
  const a = alt.v,
    b = other.v;
  assert(a.side === b.side && a.tick === b.tick && a.contest && b.contest);
  a.contest.own = b.contest.own;
  a.contest.other = b.contest.other;
  const points = choose(alt);
  a.contest = structuredClone(before.v.contest);
  a.own.claims = b.own.claims;
  a.other.claims = b.other.claims;
  a.heldTicks = b.heldTicks;
  a.leader = b.leader;
  for (let i = 0; i < a.zones.length; i++) a.zones[i].leader = b.zones[i].leader;
  const possession = choose(alt);
  a.contest!.own = b.contest.own;
  a.contest!.other = b.contest.other;
  return { original: choose(before), points, possession, both: choose(alt) };
}
const results = [];
for (const index of [1, 5]) {
  const game = schedule('initial')[index];
  game.mission!.commandRules = rules;
  const full = readTrace(root, game);
  const run = (omit?: Withhold) => {
    const bodies: Array<
      Array<{ x: number; z: number; living: number; inside: number; kills: number; shots: number }>
    > = [];
    const views = new Map<number, Board>();
    const result = play(game, {
      limit,
      omit,
      onView(b) {
        if (b.v.side === 1) views.set(b.v.tick, b);
      },
      after(w) {
        bodies.push(
          w.formations.map((f, i) => {
            const g = w.mission!.current.groups[i];
            return {
              x: f.centroidX,
              z: f.centroidZ,
              living: f.aliveCount,
              inside: g.field!.inside,
              kills: f.kills,
              shots: g.stats.spent,
            };
          }),
        );
      },
    });
    assert.equal(result.summary.tick, limit);
    return {
      review: JSON.parse(JSON.stringify(result.reviews)) as Review[],
      bodies,
      views,
      digest: result.summary.digest,
    };
  };
  const live = run(),
    fork = run(answer);
  assert.deepEqual(
    live.review,
    full.reviews.filter((r) => r.tick <= limit),
  );
  function checked(copy: typeof live, missing: Withhold) {
    const prior = (r: Review) =>
      r.tick < missing.tick || (r.tick === missing.tick && r.side !== missing.side);
    assert.deepEqual(live.bodies.slice(0, missing.tick - 1), copy.bodies.slice(0, missing.tick - 1));
    assert.deepEqual(live.review.filter(prior), copy.review.filter(prior));
    const at = (x: typeof live) => x.review.find((r) => r.tick === missing.tick && r.side === missing.side)!;
    const a = at(live),
      b = at(copy);
    assert.deepEqual(a.input, b.input);
    assert.deepEqual(plan(a), plan(b));
    assert.deepEqual(
      a.orders.filter((o) => o.i !== missing.i),
      b.orders,
    );
    assert.deepEqual(
      a.commanders.map((c) => ({ ...c, accepted: c.accepted - Number(c.members.includes(missing.i)) })),
      b.commanders,
    );
    const order = a.orders.find((o) => o.i === missing.i)!;
    assert(order && a.commanders[order.slot].members.includes(missing.i));
    const stop = Math.min(
      limit,
      live.review.find((r) => r.tick > missing.tick && r.orders.some((o) => o.i === missing.i))?.tick ??
        limit,
      copy.review.find((r) => r.tick > missing.tick && r.orders.some((o) => o.i === missing.i))?.tick ??
        limit,
    );
    const path = live.bodies
      .map((row, j) => {
        const a = row[missing.i],
          b = copy.bodies[j][missing.i];
        return { tick: j + 1, metres: Math.hypot(a.x - b.x, a.z - b.z), delivered: a, heldBack: b };
      })
      .filter((r) => r.tick >= missing.tick && r.tick < stop);
    return {
      missing,
      order,
      stop,
      live: live.digest,
      alternative: copy.digest,
      start: path[0],
      firstMotion: path.find((x) => x.metres > 0)?.tick,
      firstMetre: path.find((x) => x.metres >= 1)?.tick,
      firstShotDifference: path.find((x) => x.delivered.shots !== x.heldBack.shots)?.tick,
      firstKillDifference: path.find((x) => x.delivered.kills !== x.heldBack.kills)?.tick,
      firstInsideDifference: path.find((x) => x.delivered.inside !== x.heldBack.inside)?.tick,
      peak: path.reduce((a, b) => (a.metres >= b.metres ? a : b)),
      last: path.at(-1),
    };
  }
  const source = checked(fork, answer);
  const changes = live.review.flatMap((a, k) => {
    const b = fork.review[k];
    assert(b.tick === a.tick && b.side === a.side);
    if (a.side === answer.side || a.tick <= answer.tick) return [];
    return [
      {
        tick: a.tick,
        information: a.input?.input !== b.input?.input,
        contact: !same(a.input?.contact, b.input?.contact),
        messages: !same(a.input?.messages, b.input?.messages),
        control: !same(a.input?.public, b.input?.public),
        plan: !same(plan(a), plan(b)),
        orders: !sameOrders(a, b),
        a,
        b,
      },
    ];
  });
  const show = (k: (typeof changes)[number] | undefined) =>
    k && { delivered: pack(k.a), heldBack: pack(k.b) };
  const firstPlan = changes.find((x) => x.plan),
    firstOrders = changes.find((x) => x.orders);
  // First changed physical instruction in the ordinary game that can be
  // removed independently without touching a membership change or a partner.
  const dispatch = changes.flatMap(({ a, b }) =>
    a.orders
      .filter(
        (o) =>
          o.task !== 'relieve' &&
          o.task !== 'rally' &&
          !a.transfers.some((t) => t.unit === o.i) &&
          !a.orders.some((q) => q.mate === o.i) &&
          !b.orders.some((q) => same(physical(o), physical(q))),
      )
      .sort((p, q) => p.i - q.i)
      .map((o) => ({ tick: a.tick, side: a.side, i: o.i })),
  )[0];
  const downstream = dispatch && checked(run(dispatch), dispatch);
  const entry = {
    seed: game.seed,
    rules,
    setup: full.summary.setup,
    ordinary: full.summary.digest,
    limit,
    source,
    contacts: changes.map(({ a, b, ...split }) => split),
    immediate: show(changes[0]),
    firstPlan: show(firstPlan),
    publicInputs:
      firstPlan && live.views.has(firstPlan.tick) && fork.views.has(firstPlan.tick)
        ? {
            delivered: crossed(live.views.get(firstPlan.tick)!, fork.views.get(firstPlan.tick)!),
            heldBack: crossed(fork.views.get(firstPlan.tick)!, live.views.get(firstPlan.tick)!),
          }
        : undefined,
    firstOrders: show(firstOrders),
    independentlyRemovable: show(changes.find((c) => c.tick === dispatch?.tick)),
    downstream,
  };
  if (entry.publicInputs) {
    assert.deepEqual(entry.publicInputs.delivered.original, firstPlan!.a.input!.choice);
    assert.deepEqual(entry.publicInputs.heldBack.original, firstPlan!.b.input!.choice);
  }
  results.push(entry);
  console.log(
    game.seed,
    rules,
    'first changed input, plan, orders',
    changes.find((x) => x.information)?.tick,
    firstPlan?.tick,
    firstOrders?.tick,
    'isolated instruction',
    dispatch,
    downstream?.peak.metres,
    downstream?.firstShotDifference,
  );
}
writeFileSync(join(out, 'reaction.json'), JSON.stringify(results, null, 2) + '\n');
