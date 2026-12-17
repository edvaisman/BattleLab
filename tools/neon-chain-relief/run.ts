/** Current Ridge handover opportunities. Use this as a live baseline and
 * preserve the same observations when testing a coordination change. */
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import assert from 'node:assert/strict';

const seed = Number(process.argv[2] ?? 18100000);
const board = profileGame('v3_contested_ridge', seed)!;
if (process.argv.includes('--swap')) board.mission!.generals!.reverse();
const w = new BattleSimulation(board, false),
  s = w.mission!.current;
const pairs = new Map<
  number,
  {
    start: number;
    relief: number;
    old: number;
    first?: number;
    prior: number;
    arrived: number;
    energy: number;
    stress: number;
    near: number;
    end?: number;
  }
>();
while (w.winnerArmyId < 0 && w.tick < board.mission!.seconds * 20) {
  w.step();
  for (const f of w.formations) {
    const i = f.index,
      g = s.groups[i],
      v = g.field!,
      o = v.order;
    const earlier = pairs.get(i);
    if (earlier && (o.tick !== earlier.start || o.task !== 'rally' || o.partner !== earlier.relief)) {
      earlier.end = w.tick;
      console.log(JSON.stringify(earlier));
      pairs.delete(i);
    }
    if (o.task !== 'rally' || !o.issuer || o.partner < 0) continue;
    const j = o.partner,
      p = w.formations[j],
      r = s.groups[j].field!;
    const d = Math.hypot(p.centroidX - f.centroidX, p.centroidZ - f.centroidZ);
    if (!pairs.has(i))
      pairs.set(i, {
        old: i,
        relief: j,
        start: o.tick,
        prior: v.inside,
        arrived: r.inside,
        energy: p.avgStamina,
        stress: r.stress,
        near: d,
      });
    const a = pairs.get(i)!;
    a.near = Math.min(a.near, d);
    if (v.handedOver && a.first === undefined) a.first = w.tick;
  }
}
assert(w.winnerArmyId >= 0);
console.log(
  JSON.stringify({
    seed,
    modes: board.mission!.generals,
    unfinished: [...pairs.values()],
    tick: w.tick,
    score: s.score.controlTicks,
    digest: w.getStateDigest(),
  }),
);
