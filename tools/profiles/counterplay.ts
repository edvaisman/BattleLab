/** Fork the first swapped Ridge delay before the screens make contact.
 * Everything here runs offline. The withheld delivery changes one outgoing
 * commander order after selection. It does not disable the local AI. */
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { isDeepStrictEqual as equal } from 'node:util';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { Board } from '../../packages/simulation-core/src/v3/chain/types.js';
import { directivesFor } from '../../packages/simulation-core/src/v3/chain/general.js';
import { scripted } from '../../packages/simulation-core/src/v3/chain/review.js';
import { schedule } from './league.js';
import { play, type Trace } from './trace.js';

const game = schedule('initial')[1],
  start = 420,
  response = 820,
  stop = 1620;
const sender = 9,
  side = 1 as const,
  receiver = 13;
const root = process.argv[2];
assert(root);
mkdirSync(root, { recursive: true });
const simulation = new BattleSimulation(structuredClone(game), false);
while (simulation.tick < start) simulation.step();
const checkpoint = simulation.captureSnapshot(),
  origin = simulation.getStateDigest();
assert.equal(simulation.formations[sender].id, 'side0_10');
assert.equal(simulation.mission!.current.groups[sender].released, false);
assert.equal(simulation.mission!.current.groups[sender].profile.role, 'warden');

function sample(w: BattleSimulation) {
  const s = w.mission!.current,
    m = s.groups[receiver],
    f = w.formations[receiver],
    v = m.field!,
    j = s.groups[sender],
    u = w.formations[sender];
  return {
    t: w.tick,
    score: [...s.score.controlTicks!],
    inside: [...s.score.inside],
    reserve: { released: j.released, lock: j.lock, x: u.centroidX, z: u.centroidZ, inside: j.field!.inside },
    bow: {
      order: v.order.tick,
      intent: m.intent,
      leg: v.leg?.intent,
      goal: [m.goalX, m.goalZ],
      x: f.centroidX,
      z: f.centroidZ,
      inside: v.inside,
      spent: m.stats.spent,
      kills: f.kills,
      living: f.aliveCount,
      contacts: v.stats.contacts,
    },
    away: s.groups.flatMap((g, i) =>
      w.formations[i].armyId === side &&
      g.contact?.seen &&
      g.contact.group === sender &&
      g.contact.tick === w.tick
        ? [i]
        : [],
    ),
    moves: w.formations.map((a) => [a.centroidX, a.centroidZ, a.aliveCount]),
  };
}
function arm(label: string, threat: boolean, omit = false) {
  const views: Board[] = [],
    frames: ReturnType<typeof sample>[] = [];
  const trace = play(game, {
    start: checkpoint,
    limit: stop,
    before(w) {
      if (w.tick === start) {
        assert.equal(w.getStateDigest(), origin);
        if (threat) assert(w.mission!.queue(w, sender, 'join'));
      }
      if (w.tick === start + 1) assert(w.mission!.queue(w, sender, 'release'));
    },
    onView(b) {
      if (b.v.side === side) views.push(b);
    },
    after(w) {
      frames.push(sample(w));
    },
    omit: omit ? { i: receiver, side, tick: response } : undefined,
  });
  const data = { trace, views, frames };
  if (label !== 'duplicate')
    writeFileSync(join(root, label + '.json.gz'), gzipSync(JSON.stringify(data) + '\n'));
  console.log(label, trace.summary.digest, trace.summary.tick);
  return data;
}

const threat = arm('threat', true),
  hold = arm('hold', false),
  withheld = arm('suppressed', true, true),
  twin = arm('duplicate', true);
assert.deepEqual(threat, twin);
assert.equal(threat.frames[0].reserve.lock, 'join');
assert.equal(threat.frames[0].reserve.released, true);
assert.equal(hold.frames[0].reserve.released, false);
assert(!hold.frames[0].reserve.lock);
for (const a of [threat, hold, withheld]) assert(!a.frames[1].reserve.lock);
const at = (t: Trace) => t.reviews.find((x) => x.tick === response && x.side === side)!;
const a = at(threat.trace),
  b = at(hold.trace),
  c = at(withheld.trace);
const pre = (t: Trace) => t.reviews.filter((r) => r.tick < response);
assert.deepEqual(pre(threat.trace), pre(withheld.trace));
assert.deepEqual(
  threat.frames.filter((f) => f.t < response),
  withheld.frames.filter((f) => f.t < response),
);
assert.deepEqual(a.input, c.input);
assert.deepEqual(
  a.orders.filter((o) => o.i !== receiver),
  c.orders,
);
assert.deepEqual(a.transfers, c.transfers);
assert.deepEqual(
  a.commanders.map((k) => ({ ...k, accepted: k.accepted - Number(k.members.includes(receiver)) })),
  c.commanders,
);
assert.deepEqual(
  threat.trace.reviews.find((x) => x.tick === response && x.side === 0),
  withheld.trace.reviews.find((x) => x.tick === response && x.side === 0),
);
assert.deepEqual(
  pre(threat.trace)
    .filter((x) => x.side === side)
    .map((r) => r.orders),
  pre(hold.trace)
    .filter((x) => x.side === side)
    .map((r) => r.orders),
);
assert.equal(a.plan, 'press');
assert.equal(b.plan, 'protect');
assert.equal(a.focus, b.focus);
assert.deepEqual(a.input!.contact, b.input!.contact);
const pick = (v: Board) => {
  const choices = directivesFor(v);
  const plan = choices[scripted.pick(v, -1, 'continue', v.units, choices, undefined).index];
  return [plan.id, plan.focus, plan.transfers.map((t) => [t.unit, t.to])];
};
const view = (x: typeof threat) => x.views.find((v) => v.v.tick === response)!;
function changeScore(x: Board, y: Board) {
  const r = structuredClone(x);
  r.v.contest = structuredClone(y.v.contest);
  return pick(r);
}
const tx = view(threat),
  hx = view(hold);
assert.deepEqual(changeScore(tx, hx), b.input!.choice);
assert.deepEqual(changeScore(hx, tx), a.input!.choice);
const first = (
  f: (a: (typeof threat.frames)[number], b: (typeof threat.frames)[number]) => boolean,
  y = withheld,
) => threat.frames.find((x, k) => f(x, y.frames[k]))?.t;
const motion = threat.frames.map(({ t, bow: x }, i) => {
  const y = withheld.frames[i].bow;
  return {
    t,
    metres: Math.hypot(x.x - y.x, x.z - y.z),
    spent: [x.spent, y.spent],
    kills: [x.kills, y.kills],
    inside: [x.inside, y.inside],
  };
});
const r = motion.filter((f) => f.t >= response && f.t < 1220);
const peak = r.reduce((p, v) => (v.metres > p.metres ? v : p));
const scoreEvent = first((x, y) => !equal(x.score, y.score), hold)!;
assert(scoreEvent > start && scoreEvent < response);
assert(peak.metres > 1);
const info = (x: typeof threat) => {
  const rec = at(x.trace),
    k = x.frames.find((o) => o.t === scoreEvent)!;
  return {
    digest: x.trace.summary.digest,
    info: rec.input,
    recipients: rec.orders,
    openingScore: k.score,
    inside: k.inside,
    cavalryInside: k.reserve.inside,
    firstLocalSight: x.frames.find((o) => o.away.length)?.t,
    cavalryEntry: x.frames.find((o) => o.reserve.inside)?.t,
    cavalryReleased: x.frames.find((o) => o.reserve.released)?.t,
    receiver: x.frames
      .filter((o) => [820, 900, 1100, 1219, 1400, 1620].includes(o.t))
      .map((o) => ({ tick: o.t, ...o.bow })),
  };
};
const result = {
  game: game.id,
  seed: game.seed,
  profiles: game.mission!.generals,
  start,
  origin,
  stop,
  sender,
  receiver,
  response,
  threat: info(threat),
  hold: info(hold),
  suppressed: info(withheld),
  nullDigest: twin.trace.summary.digest,
  scoreEvent,
  publicScoreSwap: [changeScore(tx, hx), changeScore(hx, tx)],
  sameView: equal(tx, hx),
  sameWithoutContest: equal(
    { ...tx, v: { ...tx.v, contest: undefined } },
    { ...hx, v: { ...hx.v, contest: undefined } },
  ),
  firstMovement: first((x, y) => x.bow.x !== y.bow.x || x.bow.z !== y.bow.z),
  firstMetre: r.find((x) => x.metres >= 1)?.t,
  peak,
  firstShotDifference: first((x, y) => x.bow.spent !== y.bow.spent),
  firstLossDifference: first((x, y) => x.bow.kills !== y.bow.kills),
};
writeFileSync(join(root, 'summary.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ ...result, threat: null, hold: null, suppressed: null }));
