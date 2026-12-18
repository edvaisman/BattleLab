/** Replay one changed game from the last shared tick and try all subsets of
 * its four foot archer formations. The selection is fixed before loading.
 * Run with a JSONL data file and a row number from archer-battles.ts. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BattleSimulation, controlPoints, zoneQuorum } from '@battlelab/simulation-core';
import { enableEmptyQuiverClear } from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';
import {
  type Field,
  type compare,
  counters,
  counts,
  observe,
  finish,
  startConfig,
} from './archer-battles.js';

type Case = ReturnType<typeof compare> & { i: number };
const round = (x: number) => Math.round(x * 1000) / 1000;
export function selections(ids: string[]) {
  assert.equal(ids.length, 4);
  // Include no-op, both armies, one army at a time, singles, leave-one-out
  // and all cross-army pairs. The run order has no effect on results.
  return [0, 15, 3, 12, 2, 8, 13, 7, 1, 4, 14, 11, 5, 6, 9, 10].map((mask) => ({
    mask,
    enabled: ids.filter((_, j) => mask & (1 << j)),
  }));
}
function moment(r: Field) {
  const { w, bows } = r,
    s = w.mission!.current;
  return {
    tick: w.tick,
    control: [...r.control],
    inside: [...s.score.inside],
    quorum: zoneQuorum(s.score),
    leader: s.score.zones[0].leader,
    bows: bows.map((f) => {
      const g = s.groups[f.index],
        v = g.field!;
      return [
        f.aliveCount,
        v.inside,
        g.tokens,
        round(f.centroidX),
        round(f.centroidZ),
        v.leg ? round(v.leg.z) : null,
        g.intent,
        v.order.task,
        v.order.tick,
      ];
    }),
  };
}
function capture(r: Field) {
  const { w, bows, ...rest } = r;
  return {
    checkpoint: w.captureSnapshot(),
    digest: w.getStateDigest(),
    stats: structuredClone(rest),
    ids: bows.map((f) => f.id),
  };
}
function split(row: Case) {
  const cfg = startConfig(row);
  const base = counters(new BattleSimulation(structuredClone(cfg), false));
  const check = counters(new BattleSimulation(structuredClone(cfg), false));
  enableEmptyQuiverClear(check.w);
  assert(row.first);
  while (base.w.tick < row.first.tick - 1) {
    base.w.step();
    check.w.step();
    observe(base);
    observe(check);
  }
  // The unrestricted experimental rule has been active since tick zero.
  assert.equal(base.w.getStateDigest(), check.w.getStateDigest());
  assert.deepEqual(counts(base), counts(check));
  return capture(base);
}
function replay(row: Case, fork: ReturnType<typeof split>, enabled: string[], detail: boolean) {
  const w = new BattleSimulation(startConfig(row), false);
  enableEmptyQuiverClear(w, { formations: enabled });
  w.resumeMission(structuredClone(fork.checkpoint));
  assert.equal(w.getStateDigest(), fork.digest);
  const r = Object.assign(counters(w), structuredClone(fork.stats));
  const events: ReturnType<typeof moment>[] = [];
  const triggers: Record<string, number> = {};
  let atCommon: ReturnType<typeof counts> | null = null;
  const leaderChanges: { tick: number; leader: number }[] = [];
  let lastLeader = -2;
  const milestone = new Set<number>([row.first!.tick, row.firstClaim ?? -1, row.common.tick]);
  while (w.winnerArmyId < 0 && w.tick < w.scenario.mission!.seconds * 20) {
    w.step();
    observe(r);
    let event = milestone.has(w.tick);
    const s = w.mission!.current;
    for (const f of r.bows) {
      const g = s.groups[f.index],
        v = g.field!,
        leg = v.leg;
      if (
        triggers[f.id] ||
        !enabled.includes(f.id) ||
        g.tokens !== 0 ||
        !leg ||
        leg.intent !== 'join' ||
        leg.expires !== w.tick + 30
      )
        continue;
      const zone = s.score.zones[0],
        home = Math.sign(g.homeZ - zone.z) || (f.armyId === 0 ? 1 : -1);
      const target = v.order.z + home * Math.min(12, zone.radius * 0.25);
      if (leg.z === f.centroidZ && home * (leg.z - target) > 0 && leg.x === v.order.x) {
        triggers[f.id] = w.tick;
        event = true;
      }
    }
    const [a, b] = controlPoints(r.control);
    const leader = a > b ? 0 : b > a ? 1 : -1;
    if (lastLeader !== leader) {
      lastLeader = leader;
      leaderChanges.push({ tick: w.tick, leader });
      event = true;
    }
    if (w.tick === row.common.tick) atCommon = counts(r);
    if (detail && (event || w.tick % 200 === 0 || w.winnerArmyId !== -1)) events.push(moment(r));
  }
  const end = finish(r);
  if (enabled.length === 0 || enabled.length === 4) {
    assert.deepEqual(end, enabled.length ? row.revised : row.ordinary);
    assert.deepEqual(atCommon, enabled.length ? row.common.trial : row.common.base);
  }
  return { triggers, leaderChanges, atCommon, end, ...(detail ? { events } : {}) };
}
if (process.argv[1]?.endsWith('/profiles/archer-subsets.ts')) {
  const [file, id, ...options] = process.argv.slice(2);
  const rows = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Case);
  const row = rows.find((item) => item.i === Number(id));
  assert(row && row.first, 'Need a row with a changed movement target');
  const fork = split(row);
  for (const { mask, enabled } of selections(fork.ids)) {
    if (options.length && !options.map(Number).includes(mask)) continue;
    const result = replay(row, fork, enabled, [0, 15, 3, 12].includes(mask));
    console.log(JSON.stringify({ i: row.i, mask, enabled, checkpoint: fork.digest, ...result }));
  }
}
