/** Produce a blind briefing using only the legal menu callback. No rival
 * locations, later event, ranks or result are written to the briefing.
 * The separate files loaded after an answer are full spectator recordings.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { FIELD_RULES, isProfile, profileGame, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { missionLink, readLaunch } from '../../../apps/web/src/missionLinks.js';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { frame, geometry, review, track } from '../evidence.js';
import examples from '../examples.json';
import { brief } from './brief.js';
import cases from './cases.json';

const directory = process.argv[2];
assert(directory, 'Pass an output folder');
mkdirSync(directory, { recursive: true });
const neural = policyFor('neural-v2');
assert.notEqual(neural, scripted);
const put = (key: string, item: unknown) =>
  writeFileSync(join(directory, key + '.bin'), gzipSync(Buffer.from(JSON.stringify(item)), { level: 9 }));
const dump = (key: string, item: unknown) =>
  writeFileSync(join(directory, key + '.json'), JSON.stringify(item) + '\n');

// Reuse the verified recordings of the local decisions. Extract the pre-issue
// view anew at that same choice and require its exact pre-decision world.
function local(index: number, key: string) {
  const r = examples[index],
    d = r.decision;
  const s = loadGame(r.id);
  assert(s?.mission && isProfile(r.rival) && r.field === FIELD_RULES);
  s.seed = r.seed;
  s.mission.generals = r.seat ? [r.rival, 'neural-v2'] : ['neural-v2', r.rival];
  s.mission.commandRules = FIELD_RULES;
  let seen: ReturnType<typeof brief> | undefined;
  const c: Council = {
    fingerprint: neural.fingerprint,
    pick(...args) {
      const [b, k, , , options] = args;
      const p = (b.v.side === r.seat ? neural : scripted).pick(...args);
      if (b.v.side === r.seat && b.v.tick === d.tick && k === d.slot) {
        assert.equal(seen, undefined);
        assert.equal(p.index, d.selected);
        assert.deepEqual(
          options.map((o) => o.id),
          d.labels,
        );
        assert.deepEqual(p.logits, d.scores);
        seen = brief(args);
      }
      return p;
    },
  };
  const w = new BattleSimulation(s, false, undefined, undefined, c);
  while (w.tick < d.tick - 1) w.step();
  assert.equal(w.getStateDigest(), r.prefix);
  w.step();
  assert(seen);
  dump(key + '-brief', seen);
  console.log(key, r.prefix);
}
type Test = (typeof cases)[number];
function game(r: Test) {
  const s = profileGame(r.id, r.seed);
  assert(s?.mission?.engine === 'command-v1' && isProfile(r.rival));
  s.mission.commandRules = FIELD_RULES;
  s.mission.generals = r.seat ? [r.rival, 'neural-v2'] : ['neural-v2', r.rival];
  return s;
}
function record(r: Test, advance: boolean) {
  const { seat, tick } = r,
    other = 1 - seat;
  let view: ReturnType<typeof brief> | undefined,
    seen = 0,
    prefix = '',
    rank = 0,
    total = 0;
  const route: Council = {
    fingerprint: neural.fingerprint,
    pick(...args) {
      const [b, slot, , , options] = args;
      assert.equal(b.fieldRevision, FIELD_RULES);
      assert.equal(b.v.vision, 'fair-reports');
      if (b.v.side === other) return scripted.pick(...args);
      assert.equal(b.profile, 'balanced-v1');
      const pick = neural.pick(...args);
      if (b.v.tick !== tick || slot >= 0) return pick;
      view = brief(args);
      const protect = options[pick.index];
      assert('focus' in protect && protect.id === 'protect' && protect.focus === 2);
      const can = options.flatMap((p, k) => ('focus' in p && p.id === 'press' && p.focus === 2 ? [k] : []));
      assert.equal(can.length, 1);
      seen++;
      rank = 1 + pick.logits.filter((x) => x > pick.logits[can[0]]).length;
      total = options.length;
      // Give the General exactly one alternative. Every field commander
      // and all later decisions continue with ordinary inference.
      return { ...pick, index: advance ? can[0] : pick.index };
    },
  };
  const reviews: { tick: number; orders: ReturnType<typeof review>; memory: string }[] = [];
  const w = new BattleSimulation(game(r), false, undefined, undefined, route, () => {
    const m = w.mission!.current.generalDecision!;
    reviews.push({ tick: w.tick, orders: review(w), memory: digestState(m.sides[seat].chain!.memory) });
  });
  const map = geometry(w),
    positions = track(w),
    frames: ReturnType<typeof frame>[] = [];
  const spacing = (t: number) => (t <= tick + 300 ? 5 : 20);
  while (w.winnerArmyId < 0 && w.tick < w.mission!.spec.seconds * 20) {
    w.step();
    if (w.tick === tick - 1) prefix = w.getStateDigest();
    if (w.tick >= tick - 100 && (w.winnerArmyId >= 0 || w.tick % spacing(w.tick) === 0)) {
      frames.push(frame(w));
      positions.sample();
    }
  }
  const digest = w.getStateDigest();
  assert.equal(seen, 1);
  assert(view && prefix && w.winnerArmyId >= 0 && w.mission!.current.score.reason);
  assert.equal(digest, advance ? r.advance : r.protect);
  const stats = {
    digest,
    reason: w.mission!.current.score.reason,
    ticks: w.tick,
    winner: w.winnerArmyId,
    losses: frames.at(-1)!.losses,
    points: frames.at(-1)!.points,
  };
  return {
    view,
    prefix,
    map,
    rank,
    total,
    stats,
    episode: { frames, reviews, positions: positions.encode() },
  };
}
async function verify(r: Test, base: ReturnType<typeof record>) {
  const s = game(r);
  const u = new URL(await missionLink('https://example.org/', s));
  u.searchParams.set('view', 'map');
  const found = base.episode.reviews.find((q) => q.tick === r.tick)!.orders[r.seat].work[0];
  if (found) u.searchParams.set('group', s.formations[found.j].id);
  const actual = await readLaunch(u, true);
  assert(actual);
  assert.deepEqual(validateScenario(actual).value, validateScenario(s).value);
  const { reviews, frames } = base.episode;
  let i = 0,
    j = 0;
  const w = new BattleSimulation(actual, false, undefined, undefined, undefined, () => {
    const a = reviews[j++];
    assert(a.tick === w.tick);
    assert.deepEqual(review(w), a.orders);
    assert.equal(digestState(w.mission!.current.generalDecision!.sides[r.seat].chain!.memory), a.memory);
  });
  const body = track(w);
  function same(expected: string) {
    // The offline harness assigns its single identifier to both sides.
    // Account for that tag only, on a detached copy of the opponent.
    const snapshot = w.captureSnapshot();
    const opponent = snapshot.mission!.generalDecision!.sides[1 - r.seat].chain!;
    assert.equal(opponent.fingerprint, scripted.fingerprint);
    opponent.fingerprint = neural.fingerprint;
    assert.equal(
      digestState({ scenario: w.scenario, maxHp: w.maxHp, snapshot, formations: w.formations }),
      expected,
    );
  }
  while (w.winnerArmyId < 0 && w.tick < w.mission!.spec.seconds * 20) {
    w.step();
    if (w.tick === r.tick - 1) same(base.prefix);
    if (frames[i]?.tick === w.tick) {
      assert.deepEqual(frame(w), frames[i++]);
      body.sample();
    }
  }
  same(base.stats.digest);
  assert(i === frames.length && j === reviews.length && body.encode() === base.episode.positions);
  return { live: './' + u.search + u.hash, liveDigest: w.getStateDigest() };
}
async function capture(r: Test) {
  assert.equal(FIELD_RULES, 'profiles-v8');
  const a = record(r, false);
  console.log(r.key, 'protect', a.stats);
  dump(r.key + '-brief', a.view);
  const b = record(r, true);
  console.log(r.key, 'press', b.stats);
  assert.deepEqual(a.view, b.view);
  assert.equal(a.prefix, b.prefix);
  assert.deepEqual(a.map, b.map);
  const t = r.tick,
    old = a.episode.reviews.find((m) => m.tick === t)!,
    alt = b.episode.reviews.find((m) => m.tick === t)!;
  assert.deepEqual(old.orders[1 - r.seat], alt.orders[1 - r.seat]);
  assert.deepEqual(old.orders[r.seat].members, alt.orders[r.seat].members);
  assert.equal(old.memory, alt.memory);
  assert.notDeepEqual(old.orders[r.seat].work, alt.orders[r.seat].work);
  const launch = await verify(r, a);
  put(r.key + '-protect', a.episode);
  put(r.key + '-press', b.episode);
  put(r.key, {
    map: a.map,
    branches: { protect: a.stats, press: b.stats },
    rank: a.rank,
    total: a.total,
    ...launch,
  });
  console.log(r.key, 'ordinary replay verified', launch.liveDigest);
}
const only = process.argv[3];
if (!only || only === 'local') {
  local(0, 'ridge');
  local(1, 'return');
}
for (const r of cases) if (!only || only === r.key) await capture(r);
