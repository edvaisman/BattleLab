/** Follow the same order after the first sufficient headcount. Restore
 * protection at an event or a fixed review boundary. No destination is
 * invented. Later field decisions remain free to change in every play. */
import assert from 'node:assert/strict';
import { BattleSimulation, zoneQuorum, type SimSnapshot } from '@battlelab/simulation-core';
import {
  enableEmptyQuiverClear,
  type ArcherStudy,
} from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { countLeader, schedule, startConfig } from './archer-battles.js';
import { requiredInside } from './archer-entry.js';

const cfg = startConfig(schedule()[14]),
  selected = 'side0_4';
const j = cfg.formations.findIndex((f) => f.id === selected);
const begin = 5920,
  replace = 6320;
function make(options: ArcherStudy = {}, save?: SimSnapshot) {
  const w = new BattleSimulation(structuredClone(cfg), false);
  enableEmptyQuiverClear(w, options);
  if (save) w.resumeMission(structuredClone(save));
  return w;
}
const base = make();
while (base.tick < begin - 1) base.step();
const group = (w: BattleSimulation) => w.mission!.current.groups[j];
const need = requiredInside(group(base).active),
  alive = base.formations[j].aliveCount;
assert.equal(need, 71);
const checkpoint = base.captureSnapshot(),
  prefix = base.getStateDigest();

const advance = { formations: base.formations.filter((f) => f.id !== selected).map((f) => f.id) };

const samples = new Set([
  5920, 5930, 5936, 5980, 5983, 6000, 6001, 6149, 6319, 6320, 6400, 6532, 6600, 6800, 7000, 7400, 7871, 8000,
  8400,
]);
const round = (n: number) => Math.round(n * 100) / 100;
const frame = (w: BattleSimulation) => {
  const s = w.mission!.current,
    v = s.groups[j].field!;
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
};
function moment(w: BattleSimulation) {
  const g = group(w),
    v = g.field!,
    s = w.mission!.current.score,
    f = w.formations[j];
  return {
    t: w.tick,
    issued: v.order.tick,
    method: v.order.method,
    order: v.order.reason,
    aim: v.leg ? [round(v.leg.x), round(v.leg.z)] : null,
    x: round(f.centroidX),
    z: round(f.centroidZ),
    alive: f.aliveCount,
    inside: v.inside,
    zone: s.inside.slice(),
    control: s.controlTicks!.slice(),
    quorum: zoneQuorum(s),
    leader: s.zones[0].leader,
  };
}
const policies = [
  { id: 'entry', options: { mode: 'press-entry' as const }, until: 0 },
  { id: 'first-71', options: advance, until: -1 },
  { id: 'first-113', options: advance, until: -2 },
  ...[1, 2, 3, 4].map((k) => ({ id: 'review-' + k, options: advance, until: begin + k * 100 - 1 })),
];
const arms = policies.map((a) => ({
  ...a,
  w: make(a.options, checkpoint),
  enough: 0,
  all: 0,
  restored: 0,
  firstTarget: 0,
  firstClaim: 0,
  at: [] as ReturnType<typeof moment>[],
  after: [0, 0],
  without: [0, 0],
}));
for (const a of arms) assert.equal(a.w.getStateDigest(), prefix);
const full = arms.at(-1)!;
const trail: ReturnType<typeof frame>[] = [];
for (let t = begin; t <= cfg.mission!.seconds * 20; t++) {
  for (const a of arms) {
    const w = a.w;
    if (w.winnerArmyId >= 0) continue;
    w.step();
    const v = group(w).field!;
    assert.equal(w.tick, t);
    if (t < replace) {
      assert.equal(v.order.tick, begin);
      assert.equal(w.formations[j].aliveCount, alive);
      if (!a.enough && v.inside >= need) a.enough = t;
      if (!a.all && v.inside >= alive) a.all = t;
    }
    if (a.id === 'entry' && (t % 20 === 0 || samples.has(t))) trail.push(frame(w));
    if ((a.until === -1 && t === a.enough) || (a.until === -2 && t === a.all) || t === a.until) {
      a.restored = t;
      a.w = make({}, w.captureSnapshot());
      assert.equal(a.w.getStateDigest(), w.getStateDigest());
    }
  }
  if (t === 6001) assert.equal(new Set(arms.map((a) => a.w.getStateDigest())).size, 1);
  for (const a of arms) {
    const w = a.w;
    if (t !== w.tick) continue;
    const score = w.mission!.current.score,
      z = score.zones[0],
      v = group(w).field!;
    if (!a.firstTarget && t === full.w.tick && v.leg?.z !== group(full.w).field!.leg?.z) a.firstTarget = t;
    if (!a.firstClaim && t === full.w.tick && z.leader !== full.w.mission!.current.score.zones[0].leader)
      a.firstClaim = t;
    if (t >= replace) {
      const alt = countLeader(z.inside[0] - v.inside, z.inside[1], zoneQuorum(score));
      if (z.leader !== -1) a.after[z.leader]++;
      if (alt !== -1) a.without[alt]++;
    }
  }
  const keep =
    samples.has(t) ||
    arms.some((a) => [a.firstClaim, a.firstTarget, a.restored, a.enough, a.all].includes(t));
  for (const a of arms) if (t === a.w.tick && (keep || a.w.winnerArmyId >= 0)) a.at.push(moment(a.w));
  if (arms.every((a) => a.w.winnerArmyId >= 0)) break;
}
assert.equal(arms[0].w.getStateDigest(), '9a1387cda622db77');
assert.equal(full.w.getStateDigest(), '1302313410193b81');
const results = arms.map(({ w, options, until, ...a }) => {
  assert(w.winnerArmyId >= 0 && a.enough === 6001);
  if (a.id === 'first-113' || a.id === 'entry' || a.id === 'review-4') assert(a.all);
  return { ...a, final: moment(w), winner: w.winnerArmyId, digest: w.getStateDigest() };
});
console.log(JSON.stringify({ prefix, need, alive, selected, begin, replace, results, trail }));
