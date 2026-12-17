/** Inspect sustained exposed recovery on the live Ridge or Crossing.
 * Records per-interval exposure, guard/recover reversals, and defensive stand-outs. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { profileGame, isProfileRules } from '@battlelab/scenario-schema';

const args = process.argv.slice(2);
const seed = Number(args.find((x) => /^\d+$/.test(x)) ?? '18100000');
const game = profileGame(args.includes('--crossing') ? 'v3_mixed_crossing' : 'v3_contested_ridge', seed)!;
if (args.includes('--swap')) game.mission!.generals!.reverse();
const fieldArg = args.find((x) => x.startsWith('--field='));
if (fieldArg) {
  const rule = fieldArg.slice('--field='.length);
  assert(isProfileRules(rule), 'Unknown field version');
  game.mission!.commandRules = rule;
}

const w = new BattleSimulation(game, false),
  s = w.mission!.current;

const sample = (i: number) => {
  const f = w.formations[i],
    g = s.groups[i],
    v = g.field!;
  return {
    t: w.tick,
    x: f.centroidX,
    z: f.centroidZ,
    energy: f.avgStamina,
    stress: v.stress,
    living: f.aliveCount,
    inside: v.inside,
    close: g.stats.close,
    blocks: g.stats.blocks,
    kills: f.kills,
    hits: v.stats.contacts,
    damage: v.stats.damage,
    taken: v.stats.taken,
    task: v.order.task,
    issuer: v.order.issuer,
    assigned: v.order.tick,
    nearest: v.front?.distance,
    progress: v.movementReview?.status,
    blocked: g.stuck,
    intent: g.intent,
    reason: g.reason,
  };
};

const open = new Map<
  number,
  { start: ReturnType<typeof sample>; last: ReturnType<typeof sample>; underPressure: number }
>();
const prevIntent = new Map<number, string>();
let grReversals = 0;
let spearExposedIntervals = 0;
let spearExposedTicks = 0;
let spearExposedLosses = 0;
let spearHalfLosses = 0;
let standOuts = 0;

function close(i: number) {
  const a = open.get(i);
  if (!a) return;
  const { start, last } = a;
  const ticks = last.t - start.t + 1;
  const losses = start.living - last.living;
  const dealt = last.damage - start.damage;
  const received = last.taken - start.taken;
  if (s.groups[i].field!.gear.panel && ticks >= 180 && a.underPressure >= 180 && received > 0) {
    spearExposedIntervals++;
    spearExposedTicks += ticks;
    spearExposedLosses += losses;
    if (losses >= start.living * 0.5) spearHalfLosses++;
  }
  if (ticks >= 180)
    console.log(
      JSON.stringify({
        id: w.formations[i].id,
        ticks,
        underPressure: a.underPressure,
        travelled: Math.hypot(last.x - start.x, last.z - start.z),
        losses,
        dealt,
        received,
        start,
        last,
        following: sample(i).intent,
      }),
    );
  open.delete(i);
}

while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
  w.step();
  for (const f of w.formations) {
    const i = f.index,
      g = s.groups[i];
    const prev = prevIntent.get(i);
    if ((prev === 'guard' && g.intent === 'recover') || (prev === 'recover' && g.intent === 'guard')) {
      grReversals++;
    }
    if (prev === 'recover' && g.reason.startsWith('Withdrawal exposed')) standOuts++;
    prevIntent.set(i, g.intent);
    if (g.intent !== 'recover' || !g.released || g.lock || f.isRouting || !f.aliveCount) {
      close(i);
      continue;
    }
    const current = sample(i);
    if (!open.has(i)) open.set(i, { start: current, last: current, underPressure: 0 });
    const a = open.get(i)!;
    a.last = current;
    if (g.pressureUntil >= w.tick) a.underPressure++;
  }
}
for (const i of open.keys()) close(i);
assert(w.winnerArmyId >= 0);

let totalSpearLosses = 0;
for (const f of w.formations) {
  if (s.groups[f.index].field!.gear.panel) totalSpearLosses += f.initialCount - f.aliveCount;
}

console.log(
  JSON.stringify({
    seed,
    modes: game.mission!.generals,
    field: game.mission!.commandRules,
    tick: w.tick,
    winner: w.winnerArmyId,
    digest: w.getStateDigest(),
    spearExposedIntervals,
    spearExposedTicks,
    spearExposedLosses,
    totalSpearLosses,
    spearHalfLosses,
    grReversals,
    standOuts,
  }),
);
