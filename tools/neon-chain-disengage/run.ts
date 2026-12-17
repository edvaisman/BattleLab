/** Inspect sustained exposed recovery on the live Ridge. Record what is
 * actually accomplished and what the commander can know. No interventions. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { profileGame } from '@battlelab/scenario-schema';
const args = process.argv.slice(2);
const seed = Number(args.find((x) => /^\d+$/.test(x)) ?? '18100000');
const game = profileGame(args.includes('--crossing') ? 'v3_mixed_crossing' : 'v3_contested_ridge', seed)!;
if (args.includes('--swap')) game.mission!.generals!.reverse();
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
function close(i: number) {
  const a = open.get(i);
  if (!a) return;
  const { start, last } = a;
  const ticks = last.t - start.t + 1;
  if (ticks >= 180)
    console.log(
      JSON.stringify({
        id: w.formations[i].id,
        ticks,
        underPressure: a.underPressure,
        travelled: Math.hypot(last.x - start.x, last.z - start.z),
        losses: start.living - last.living,
        dealt: last.damage - start.damage,
        received: last.taken - start.taken,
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
console.log(
  JSON.stringify({
    seed,
    modes: game.mission!.generals,
    field: game.mission!.commandRules,
    tick: w.tick,
    winner: w.winnerArmyId,
    digest: w.getStateDigest(),
  }),
);
