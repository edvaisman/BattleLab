/** Isolate the accepted order at 296 s. Every branch shares the experimental
 * history up to the previous tick. Only the selected formation can change
 * its response during an intervention. The council remains free to react. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';
import {
  enableEmptyQuiverClear,
  type ArcherStudy,
} from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { startConfig } from './archer-battles.js';

const cfg = startConfig({
  map: 'v3_contested_ridge',
  seed: 18100000,
  generals: ['disciplined-v1', 'balanced-v1'],
});
const selected = 'side0_4',
  tick = 5920,
  replacement = 6320;
const i = cfg.formations.findIndex((f) => f.id === selected);
assert(i >= 0);
function make(options: ArcherStudy = {}, save?: SimSnapshot) {
  const w = new BattleSimulation(structuredClone(cfg), false);
  enableEmptyQuiverClear(w, options);
  if (save) w.resumeMission(structuredClone(save));
  return w;
}
const group = (w: BattleSimulation) => w.mission!.current.groups[i];
function measure(w: BattleSimulation) {
  const f = w.formations[i],
    g = group(w),
    s = w.mission!.current.score;
  return {
    t: w.tick,
    alive: f.aliveCount,
    inside: g.field!.inside,
    x: f.centroidX,
    z: f.centroidZ,
    target: g.field!.leg?.z,
    order: g.field!.order.tick,
    zone: s.inside.slice(),
    control: s.controlTicks!.slice(),
  };
}
// The optional viewer file contains measured centers, never interpolated paths.
const positionsFile = process.argv[2];
const frames: Record<string, ReturnType<typeof frame>[]> = { unchanged: [], 'one-assignment': [] };
function frame(w: BattleSimulation) {
  const s = w.mission!.current,
    v = s.groups[i].field!;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    t: w.tick,
    score: s.score.controlTicks!.slice(),
    inside: s.score.inside.slice(),
    aim: v.leg ? [round(v.leg.x), round(v.leg.z)] : null,
    units: w.formations.map((f) => [
      round(f.centroidX),
      round(f.centroidZ),
      f.aliveCount,
      s.groups[f.index].field!.inside,
    ]),
  };
}
const live = make();
while (live.tick < tick - 1) live.step();
const prefix = live.getStateDigest(),
  checkpoint = live.captureSnapshot(),
  before = measure(live);
const other = { formations: live.formations.filter((f) => f.id !== selected).map((f) => f.id) };
const arms = [
  { id: 'unchanged', options: {}, through: 0 },
  { id: 'reload-once', options: {}, through: tick },
  { id: 'reload-order', options: {}, through: replacement - 1 },
  { id: 'one-review', options: other, through: tick },
  { id: 'one-assignment', options: other, through: replacement - 1 },
  { id: 'left-free', options: other, through: 0 },
  { id: 'require-presence', options: { mode: 'contributing' as const }, through: 0 },
].map((a) => ({
  ...a,
  w: make(a.options, checkpoint),
  samples: [] as ReturnType<typeof measure>[],
  motion: 0,
  firstClaim: 0,
  reissued: 0,
}));
for (const a of arms) assert.equal(a.w.getStateDigest(), prefix);
const samples = new Set([
  5920, 5930, 5936, 5980, 6000, 6149, 6319, 6320, 6400, 6600, 6800, 7000, 7400, 7871, 8000, 8400,
]);
while (live.winnerArmyId < 0 && live.tick < cfg.mission!.seconds * 20) {
  live.step();
  for (const a of arms) {
    const w = a.w;
    if (w.winnerArmyId >= 0) continue;
    w.step();
    assert.equal(w.tick, live.tick);
    const g = group(w),
      ref = group(live);
    if (w.tick === tick) {
      assert.deepEqual(w.mission!.current.generalDecision, live.mission!.current.generalDecision);
      for (const [j, x] of w.mission!.current.groups.entries()) {
        const b = live.mission!.current.groups[j];
        assert.deepEqual(x.field!.order, b.field!.order);
        if (j !== i) assert.deepEqual(x.field!.leg, b.field!.leg);
      }
      assert(!g.lock && !g.tokens && !g.field!.urgent && g.field!.order.tick === tick);
      assert.equal(g.field!.leg!.x, ref.field!.leg!.x);
      assert.equal(g.intent, ref.intent);
    }
    if (w.tick >= tick && w.tick < replacement) assert.equal(g.field!.order.tick, tick);
    const f = w.formations[i],
      base = live.formations[i];
    if (!a.motion && Math.abs(f.centroidZ - base.centroidZ) >= 1) a.motion = w.tick;
    if (
      !a.firstClaim &&
      w.mission!.current.score.zones[0].leader !== live.mission!.current.score.zones[0].leader
    )
      a.firstClaim = w.tick;
    if (!a.reissued && w.tick > tick && g.field!.order.tick > tick) a.reissued = w.tick;
    if (samples.has(w.tick) || w.winnerArmyId >= 0) a.samples.push(measure(w));
    if (
      positionsFile &&
      frames[a.id] &&
      (w.tick % 20 === 0 || samples.has(w.tick) || w.tick === 5983 || w.tick === 6001 || w.tick === 6532)
    )
      frames[a.id].push(frame(w));
    if (a.through === w.tick) {
      a.w = make({}, w.captureSnapshot());
      assert.equal(a.w.getStateDigest(), w.getStateDigest());
    }
  }
}
assert.equal(live.getStateDigest(), '4a02a205e227c0a4');
for (const a of arms.slice(0, 3)) assert.equal(a.w.getStateDigest(), live.getStateDigest());
const results = arms.map(({ id, through, w, samples, motion, firstClaim, reissued }) => {
  assert(w.winnerArmyId >= 0);
  return {
    id,
    through,
    motion,
    firstClaim,
    reissued,
    samples,
    final: measure(w),
    digest: w.getStateDigest(),
    winner: w.winnerArmyId,
  };
});
if (positionsFile) {
  assert.deepEqual(
    frames.unchanged.map((f) => f.t),
    frames['one-assignment'].map((f) => f.t),
  );
  writeFileSync(
    positionsFile,
    JSON.stringify({
      ids: live.formations.map((f) => f.id),
      selected: i,
      radius: cfg.mission!.radius,
      frames,
    }) + '\n',
  );
}
const accepted = make({}, checkpoint);
accepted.step();
console.log(
  JSON.stringify(
    {
      selected,
      prefix,
      before,
      order: group(accepted).field!.order,
      reason: group(accepted).reason,
      results,
    },
    null,
    2,
  ),
);
