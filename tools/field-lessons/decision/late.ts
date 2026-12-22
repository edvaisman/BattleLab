/** A single army choice in an experimental Team 7 game. Re-use the early
 * policy for the entire battle. Give only the General exactly one override
 * at 181s. The commanders never see the alternative phase preferences. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { FIELD_RULES } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { planner } from '../../titan-trial/maneuver/planner.js';
import { frame, geometry, review, track } from '../evidence.js';
import { brief } from './brief.js';
const dir = process.argv[2];
assert(dir);
mkdirSync(dir, { recursive: true });
const stamp = 3620,
  seed = 19380000;
const rival = policyFor('neural-v2');
assert.notEqual(rival, scripted);

function record(center: boolean) {
  const game = loadGame('v3_contested_ridge');
  assert(game?.mission?.engine === 'command-v1' && FIELD_RULES === 'profiles-v8');
  game.seed = seed;
  game.mission.generals = ['balanced-v1', 'balanced-v1'];
  game.mission.commandRules = FIELD_RULES;
  const { policy } = planner('noLate');
  let offered = 0,
    prefix = '';
  let view: ReturnType<typeof brief> | undefined;
  const council: Council = {
    fingerprint: policy.fingerprint,
    pick(...args) {
      const [b, slot, , , options] = args;
      assert(b.profile === 'balanced-v1' && b.fieldRevision === FIELD_RULES && b.v.vision === 'fair-reports');
      if (b.v.side !== 0) return rival.pick(...args);
      const vote = policy.pick(...args);
      if (b.v.tick !== stamp || slot >= 0) return vote;
      view = brief(args);
      offered++;
      const current = options[vote.index];
      assert('focus' in current && current.id === 'press' && current.focus === 0);
      const optionsByFocus = options.flatMap((p, i) =>
        'focus' in p && p.id === 'press' && p.focus === 1 ? [i] : [],
      );
      assert.equal(optionsByFocus.length, 1);
      const index = center ? optionsByFocus[0] : vote.index;
      const result = { index, logits: options.map((_, i) => Number(i === index)) };
      if (!center) assert.deepEqual(result, vote);
      return result;
    },
  };
  const reviews: { tick: number; orders: ReturnType<typeof review> }[] = [];
  const w = new BattleSimulation(game, false, undefined, undefined, council, () => {
    reviews.push({ tick: w.tick, orders: review(w) });
  });
  const map = geometry(w),
    positions = track(w),
    frames: ReturnType<typeof frame>[] = [];
  while (w.winnerArmyId < 0 && w.tick < game.mission.seconds * 20) {
    w.step();
    if (w.tick === stamp - 1) prefix = w.getStateDigest();
    if (w.tick >= stamp - 100 && (w.winnerArmyId >= 0 || w.tick % (w.tick <= stamp + 400 ? 5 : 20) === 0)) {
      frames.push(frame(w));
      positions.sample();
    }
  }
  assert.equal(prefix, 'f94700358fd0eb70');
  assert(offered === 1 && view && w.winnerArmyId >= 0);
  const score = w.mission!.current.score;
  const stats = {
    ticks: w.tick,
    digest: w.getStateDigest(),
    winner: w.winnerArmyId,
    reason: score.reason,
    losses: frames.at(-1)!.losses,
    points: frames.at(-1)!.points,
  };
  if (!center) assert.equal(stats.digest, 'ddaa6bcba0e6c3bb');
  console.log(center ? 'center' : 'left', stats);
  return { view, prefix, map, stats, episode: { frames, reviews, positions: positions.encode() } };
}
const a = record(false),
  b = record(true);
assert.deepEqual(a.view, b.view);
assert.deepEqual(a.map, b.map);
const i = a.episode.reviews.findIndex((m) => m.tick === stamp);
assert(i >= 0);
const [left, enemy] = a.episode.reviews[i].orders;
const [center, simultaneous] = b.episode.reviews[i].orders;
assert.deepEqual(a.episode.reviews.slice(0, i), b.episode.reviews.slice(0, i));
assert.deepEqual(enemy, simultaneous);
assert.deepEqual(left.members, center.members);
assert.deepEqual(left.transfers, center.transfers);
assert.notDeepEqual(left.work, center.work);
console.log('Changed work', left.work, center.work);
const put = (key: string, v: unknown) =>
  writeFileSync(join(dir, 'turn' + key + '.bin'), gzipSync(Buffer.from(JSON.stringify(v)), { level: 9 }));
put('-center', b.episode);
put('-left', a.episode);
put('', { map: a.map, branches: { left: a.stats, center: b.stats }, live: null });
writeFileSync(join(dir, 'turn-brief.json'), JSON.stringify(a.view) + '\n');
