/** Reproduce the trigger and score changes using the existing command audit.
 * Positions and scoring ablations are read after each step, never by a player.
 * For a compact comparison, sample formation centers once per second, plus
 * event ticks. Logs stop at each game's own conclusion. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { type BattleSimulation, zoneQuorum } from '@battlelab/simulation-core';
import { enableEmptyQuiverClear } from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { play } from './trace.js';
import { countLeader, startConfig, type Start } from './archer-battles.js';

const start: Start = {
  map: 'v3_contested_ridge',
  seed: 18100000,
  generals: ['disciplined-v1', 'balanced-v1'],
};
const cfg = startConfig(start);
const round = (value: number) => Math.round(value * 100) / 100;
const events = new Set([
  2919, 2920, 2935, 3662, 3720, 3920, 3935, 4320, 4573, 4620, 4849, 5234, 5916, 5936, 6149,
]);
const keys = ['side0_4', 'side0_5', 'side1_4', 'side1_5'];
function snapshot(w: BattleSimulation) {
  const s = w.mission!.current,
    score = s.score;
  return {
    t: w.tick,
    score: score.controlTicks!.slice(),
    in: score.zones[0].inside.slice(),
    min: zoneQuorum(score),
    lead: score.zones[0].leader,
    units: w.formations.map((f) => {
      const g = s.groups[f.index],
        v = g.field!;
      return [round(f.centroidX), round(f.centroidZ), f.aliveCount, v.inside];
    }),
    bows: keys.map((id) => {
      const f = w.formations.find((f) => f.id === id)!,
        g = s.groups[f.index],
        v = g.field!;
      return [
        g.tokens,
        g.intent,
        v.leg ? round(v.leg.z) : null,
        v.order.task,
        v.order.tick,
        round(v.stats.taken),
        f.isRouting,
      ];
    }),
  };
}
interface Reference {
  mask: number;
  enabled: string[];
  end: { tick: number; digest: string };
  checkpoint: string;
}
function audit(row: Reference) {
  const frames: ReturnType<typeof snapshot>[] = [];
  const sums = keys.map(() => [0, 0]);
  const claims: { tick: number; side: number }[] = [];
  const checks: { tick: number; points: number[][] }[] = [];
  const checksums: Record<number, string> = {};
  const lastEmpty = new Map<string, number>();
  const losses: { id: string; tick: number; alive: number; inside: number }[] = [];
  const previous = new Map<string, number>();
  let common = false;
  const summary = play(cfg, {
    before(w) {
      if (!w.tick && row.mask) enableEmptyQuiverClear(w, { formations: row.enabled });
    },
    after(w) {
      const s = w.mission!.current,
        score = s.score,
        z = score.zones[0],
        t = w.tick;
      if (t === 2919 || t === row.end.tick) {
        checksums[t] = w.getStateDigest();
        assert.equal(checksums[t], t === 2919 ? row.checkpoint : row.end.digest);
      }
      if (t === 6149) common = true;
      if (claims.at(-1)?.side !== z.leader) claims.push({ tick: t, side: z.leader });
      for (const [i, id] of keys.entries()) {
        const f = w.formations.find((x) => x.id === id)!,
          g = s.groups[f.index],
          v = g.field!;
        if (!g.tokens && f.aliveCount && !lastEmpty.has(id)) lastEmpty.set(id, t);
        if (!g.tokens && (previous.get(id) ?? f.aliveCount) > f.aliveCount) {
          losses.push({ id, tick: t, alive: f.aliveCount, inside: v.inside });
        }
        previous.set(id, f.aliveCount);
        const [red, blue] = z.inside;
        const omit = g.tokens === 0 ? v.inside : 0;
        const l = countLeader(red - (!f.armyId ? omit : 0), blue - (f.armyId ? omit : 0), zoneQuorum(score));
        if (l !== -1) sums[i][l]++;
      }
      if (t === 6149 || t === row.end.tick) checks.push({ tick: t, points: structuredClone(sums) });
      if ((t >= 2800 && t % 20 === 0) || events.has(t) || t === row.end.tick) frames.push(snapshot(w));
    },
  });
  assert(checksums[2919] && checksums[row.end.tick]);
  assert.equal(common, row.end.tick >= 6149);
  const reviews = summary.reviews
    .filter((r) => r.tick >= 2820 && r.tick <= 5420)
    .map((r) => ({
      tick: r.tick,
      side: r.side,
      plan: r.plan,
      focus: r.focus,
      goal: r.goal,
      contact: r.input?.contact,
      withoutSight: r.input?.noSight,
      orders: r.orders
        .filter((o) => keys.includes(cfg.formations[o.i].id))
        .map((o) => ({
          id: cfg.formations[o.i].id,
          task: o.task,
          method: o.method,
          duty: o.duty,
          tactic: o.tactic,
          target: o.target.map(round),
          inside: o.inside,
          reason: o.reason,
        })),
    }));
  return {
    mask: row.mask,
    ids: cfg.formations.map((f) => f.id),
    checksums,
    claims,
    checks,
    spent: Object.fromEntries(lastEmpty),
    losses,
    reviews,
    frames,
  };
}
const [file, m] = process.argv.slice(2);
const refs = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((x) => JSON.parse(x) as Reference);
const row = refs.find((s) => s.mask === Number(m));
assert(row);
console.log(JSON.stringify(audit(row)));
