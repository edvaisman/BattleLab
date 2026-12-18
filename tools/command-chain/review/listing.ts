/** Check the first declared seed in both seats of each frozen neural vs
 * Fair comparison plus the direct comparison. Keep the original army
 * membership, local ordering, objectives, seats and controllers fixed.
 * Compare per formation as in the profile study. Global indices change.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { fieldSetup } from '../field.js';
import { handoff } from '../duel.js';
import type { Row } from '../bench.js';
import { readRows } from '../results.js';

function run(row: Row, seat: ArmyId) {
  const { id, seed, opponent, opening } = row;
  assert(row.candidate === 'neural-v2' && (opponent === 'fair' || opponent === 'command-rules'));
  const expected = row.games[seat];
  const s = ['mixed', 'challenge', 'peer'].includes(id)
    ? fieldSetup(id, seed, 'command-rules')
    : loadGame(id)!;
  type Side = typeof opponent | 'neural-v2';
  const modes: [Side, Side] = seat === 0 ? ['neural-v2', opponent] : [opponent, 'neural-v2'];
  const released = opening === 'release';
  s.seed = seed;
  s.mission!.generals = released ? ['neural-v1', 'neural-v1'] : modes;
  const t = structuredClone(s);
  const starts = s.formations[0].armyId;
  const other = s.formations.findIndex((f) => f.armyId !== starts);
  assert(other > 0 && s.formations.slice(other).every((f) => f.armyId !== starts));
  t.formations = [...t.formations.slice(other), ...t.formations.slice(0, other)];
  const a = new BattleSimulation(s, false),
    b = new BattleSimulation(t, false);
  const reserves = (w: BattleSimulation) =>
    w.formations.filter((f) => !w.mission!.current.groups[f.index].released).map((f) => f.index);
  const reserveA = reserves(a),
    reserveB = reserves(b);
  const limit = s.mission!.seconds * 20;
  const pairs = a.formations.map((f) => {
    const g = b.formations.find((y) => y.id === f.id)!;
    const view = (w: BattleSimulation, i: number) =>
      new Uint32Array(w.kinematicsA.buffer, 16 * i, 4 * f.initialCount);
    return { f, g, x: view(a, f.startAgentIdx), y: view(b, g.startAgentIdx) };
  });
  const first: Record<string, { tick: number; unit?: string }> = {};
  const target = (w: BattleSimulation, i: number) => w.formations[i]?.id ?? null;
  function order(w: BattleSimulation, i: number) {
    const g = w.mission!.current.groups[i],
      r = g.field!.order;
    return [g.post, g.released, r.task, r.tick, r.method, r.issuer, r.x, r.z, target(w, r.partner)];
  }
  const compareBodies = (tick: number) => {
    for (const { f, g, x, y } of pairs) {
      assert.equal(f.initialCount, g.initialCount);
      if (!first.motion)
        for (let j = 0; j < x.length; j++)
          if (x[j] !== y[j]) {
            first.motion = { tick, unit: f.id };
            break;
          }
      if (!first.condition)
        for (let j = 0; j < f.initialCount; j++) {
          const l = f.startAgentIdx + j,
            r = g.startAgentIdx + j;
          if (
            a.hp[l] !== b.hp[r] ||
            a.ammo[l] !== b.ammo[r] ||
            a.stamina[l] !== b.stamina[r] ||
            a.attackCooldown[l] !== b.attackCooldown[r]
          ) {
            first.condition = { tick, unit: f.id };
            break;
          }
        }
    }
  };
  compareBodies(0);
  let reviews = 0;
  while (a.winnerArmyId < 0 && b.winnerArmyId < 0 && a.tick < limit) {
    a.step();
    b.step();
    const tick = a.tick;
    if (tick === 20 && released) {
      for (const w of [a, b]) {
        const reserves = w === a ? reserveA : reserveB;
        const hash = handoff(w, modes, reserves);
        if (w === a) assert.equal(hash, expected.common);
      }
    }
    if (tick % 100 === 20) reviews++;
    compareBodies(tick);
    for (const { f, g } of pairs) {
      const u = a.mission!.current.groups[f.index],
        v = b.mission!.current.groups[g.index];
      if (!first.sight && u.field!.aim !== v.field!.aim) {
        const ua = u.field!.aim,
          va = v.field!.aim;
        if (ua.length !== va.length || ua.some((p, j) => p.x !== va[j].x || p.z !== va[j].z))
          first.sight = { tick, unit: f.id };
      }
      if (!first.people && (u.field!.inside !== v.field!.inside || f.aliveCount !== g.aliveCount))
        first.people = { tick, unit: f.id };
      if (
        tick % 100 === 20 &&
        !first.order &&
        JSON.stringify(order(a, f.index)) !== JSON.stringify(order(b, g.index))
      )
        first.order = { tick, unit: f.id };
    }
    if (
      !first.objective &&
      (a.mission!.current.score.held !== b.mission!.current.score.held ||
        a.mission!.current.score.leader !== b.mission!.current.score.leader)
    )
      first.objective = { tick };
    if (
      !first.points &&
      a.mission!.current.score.controlTicks?.some((p, j) => p !== b.mission!.current.score.controlTicks?.[j])
    )
      first.points = { tick };
  }
  const result = [a, b].map((w) => {
    while (w.winnerArmyId < 0 && w.tick < limit) w.step();
    return {
      tick: w.tick,
      winner: w.winnerArmyId,
      points: w.mission!.current.score.controlTicks,
      digest: w.getStateDigest(),
    };
  });
  if (result[0].winner !== result[1].winner || result[0].tick !== result[1].tick)
    first.result = { tick: Math.min(a.tick, b.tick) };

  assert(result.every((r) => r.winner >= 0));
  assert.equal(result[0].digest, expected.digest);
  assert.equal(result[0].tick, expected.tick);
  assert.equal(result[0].winner, expected.winner);
  return { id, seed, seat, opponent, opening, starts, reviews, first, result };
}

const [root] = process.argv.slice(2);
assert(root);
let count = 0;
for (const name of ['locked/field-both', 'locked/transfer-fair', 'locked/primary-both', 'direct-rules']) {
  const file = join(root, name + '.jsonl');
  const groups = readRows(existsSync(file) ? file : file + '.gz');
  for (const [r] of groups.values()) {
    assert.equal(r.seed, name === 'locked/field-both' ? 31000000 : 30000000);
    for (const seat of [0, 1] as const) {
      console.log(JSON.stringify(run(r, seat)));
      count++;
    }
  }
}
assert.equal(count, 22);
