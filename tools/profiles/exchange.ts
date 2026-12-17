/** Match ordinary reviews against local counterfactuals with ONE accepted
 * dispatch removed. All other controllers and all combat keep running.
 * A changed flag or target point alone does not count as movement. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTrace, schedule } from './league.js';
import { play, type Withhold } from './trace.js';

const out = process.argv[2];
assert(out);
const cases = [
  { tick: 20, side: 1, i: 15, observed: 676, next: 720 },
  { tick: 720, side: 0, i: 5, observed: 796, next: 820 },
  { tick: 820, side: 1, i: 17, observed: 1074, next: 1120 },
] as const;
for (const idx of [1, 5]) {
  const game = schedule('initial')[idx];
  const qualifying = readTrace(out, game);
  function run(omit?: Withhold) {
    const path: Array<Array<{ x: number; z: number; fired: number; kills: number; inside: number }>> = [];
    const t = play(game, {
      limit: 1300,
      omit,
      after(w) {
        path.push(
          cases.map(({ i }) => {
            const f = w.formations[i],
              g = w.mission!.current.groups[i];
            return {
              x: f.centroidX,
              z: f.centroidZ,
              fired: g.stats.spent,
              kills: f.kills,
              inside: g.field!.inside,
            };
          }),
        );
      },
    });
    return {
      path,
      reviews: JSON.parse(JSON.stringify(t.reviews)) as typeof t.reviews,
      digest: t.summary.digest,
    };
  }
  const live = run();
  assert.deepEqual(
    live.reviews,
    qualifying.reviews.filter((x) => x.tick <= 1300),
  );
  const records = cases.map(({ tick, side, i, observed, next }, k) => {
    const omit = { tick, side, i },
      alt = run(omit);
    const choice = (arm: typeof live) => arm.reviews.find((x) => x.tick === tick && x.side === side)!;
    const dispatch = choice(live),
      suppressed = choice(alt);
    assert.deepEqual(dispatch.input, suppressed.input);
    assert.deepEqual(
      dispatch.orders.filter((o) => o.i !== i),
      suppressed.orders,
    );
    assert.deepEqual(
      live.reviews.filter((r) => r.tick < tick || (r.tick === tick && r.side !== side)),
      alt.reviews.filter((r) => r.tick < tick || (r.tick === tick && r.side !== side)),
    );
    const recipient = dispatch.orders.find((o) => o.i === i)!;
    assert(recipient && dispatch.commanders[recipient.slot].members.includes(i));
    const answer = (arm: typeof live) => {
      const r = arm.reviews.find((x) => x.tick === next && x.side !== side)!;
      return {
        tick: next,
        side: r.side,
        plan: r.plan,
        focus: r.focus,
        goal: r.goal,
        available: r.input,
        recipients: r.orders,
      };
    };
    const response = answer(live);
    const difference = live.path.map((row, j) => {
      const a = row[k],
        b = alt.path[j][k];
      return {
        t: j + 1,
        gap: Math.hypot(a.x - b.x, a.z - b.z),
        fired: a.fired - b.fired,
        lossesInflicted: a.kills - b.kills,
        inside: a.inside - b.inside,
      };
    });
    const first = difference.find((x) => x.gap > 0)?.t;
    assert(!first || first >= tick);
    const peak = difference.reduce((m, r) => (m.gap >= r.gap ? m : r));
    const samples = [tick, observed, next, 1300].map((t) => ({
      tick: t,
      delivered: live.path[t - 1][k],
      omitted: alt.path[t - 1][k],
    }));
    return {
      tick,
      side,
      unit: game.formations[i].id,
      plan: dispatch.plan,
      focus: dispatch.focus,
      goal: dispatch.goal,
      orders: dispatch.orders,
      receiver: recipient,
      commander: dispatch.commanders[recipient.slot],
      first,
      peak,
      samples,
      gapAtObservation: difference[observed - 1].gap,
      firstShotDifference: difference.find((x) => x.fired !== 0)?.t,
      firstKillDifference: difference.find((x) => x.lossesInflicted !== 0)?.t,
      nextReview: response,
      ifOmitted: answer(alt),
      alternativeDigest: alt.digest,
      effect: qualifying.effects.find((e) => e.i === i && e.tick === tick),
    };
  });
  const record = {
    seed: game.seed,
    setup: qualifying.summary.setup,
    ordinary: qualifying.summary.digest,
    through1300: live.digest,
    records,
  };
  writeFileSync(join(out, 'exchange-' + game.seed + '.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(
    game.seed,
    JSON.stringify(
      records.map((x) => [
        x.unit,
        x.first,
        x.gapAtObservation,
        x.peak.gap,
        x.nextReview.plan,
        x.ifOmitted.plan,
      ]),
    ),
  );
}
