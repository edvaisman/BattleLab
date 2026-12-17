/** Offline demonstrations of a single intervention. The session labels and
 * training comparison rows are used only to check the regenerated games.
 * Opposing data and future results never enter either actor. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import type { BattleSimulation } from '@battlelab/simulation-core';
import { guided, guidedSHA as hash } from './guided.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { branchGame, type Intervention, type World } from './contrast.js';
import { sample } from './journal.js';

const { values } = parseArgs({
  options: { root: { type: 'string' }, out: { type: 'string' }, example: { type: 'string', multiple: true } },
});
assert(values.root && values.out);
const actor = guided(join(values.root, 'frozen/guided-20.json'));
const data = readFileSync(join(values.root, 'preferences.jsonl'), 'utf8').split('\n');

// Selected for opposite results, never used to estimate an aggregate effect.
// Exact sampled moments pinned after the first trace. Verify all of them
// again below. Camera sampling must never alter a game or a choice.
const cue: Record<number, number[]> = {
  37: [525, 603, 655, 956],
  38: [525, 594, 660, 1038],
  61: [925, 940, 941, 1012, 2386],
  188: [1325, 1360, 1365, 1491, 2707],
  101: [825, 870, 877, 889, 1196],
  123: [821, 825, 829, 835, 1190],
};
const cases = [
  [37, 'general'],
  [38, 'general'],
  [61, 'general'],
  [188, 'general'],
  [101, 'commander'],
  [123, 'commander'],
] as const;
function makeHeader(w: BattleSimulation) {
  const { board, zones } = fairGeneralView(w, 0);
  return {
    board,
    zones: zones.map(({ x, z, radius }) => ({ x, z, radius })),
    armies: w.scenario.armies.map((a) => a.name),
    units: w.formations.map((f) => ({
      id: f.id,
      name: f.name,
      side: f.armyId,
      count: f.initialCount,
      role: w.mission!.current.groups[f.index].profile.role,
      type: f.unitType,
    })),
  };
}
function moment(w: BattleSimulation, seat: 0 | 1) {
  const s = w.mission!.current,
    m = s.generalDecision!.sides[seat],
    c = m.chain!;
  return {
    directive: c.directive,
    focus: c.focus,
    goal: c.goal,
    groups: c.commanders.map((a) => ({
      slot: a.slot,
      duty: a.duty,
      tactic: a.tactic,
      members: [...a.members],
    })),
    transfers: c.transfers.map((t) => ({ ...t })),
    orders: m.recipients.map((r) => {
      assert(r.accepted);
      const a = s.groups[r.groupIndex].field!.order;
      return {
        i: r.groupIndex,
        task: a.task,
        method: a.method,
        partner: a.partner,
        post: r.post,
        slot: a.issuer?.slot,
        x: a.x,
        z: a.z,
        reason: a.reason,
      };
    }),
  };
}
function position(w: BattleSimulation) {
  const s = w.mission!.current;
  return {
    tick: w.tick,
    leaders: s.score.zones.map((z) => z.leader),
    present: s.score.present.slice(),
    centers: w.formations.map((f) => [f.centroidX, f.centroidZ, f.aliveCount, s.groups[f.index].stats.spent]),
  };
}
function frame(w: BattleSimulation) {
  const f = sample(w, -1);
  return {
    tick: f.tick,
    points: f.points,
    present: f.present,
    leaders: f.leaders,
    people: f.people,
    units: f.units.map((u) => [
      u.x,
      u.z,
      u.alive,
      u.shown,
      u.inside,
      u.shots,
      u.target[0],
      u.target[1],
      u.issuer ?? -1,
      u.method ?? u.task,
    ]),
  };
}
for (const [index, role] of cases) {
  if (values.example && !values.example.includes(String(index))) continue;
  const row = JSON.parse(data[index]);
  assert.equal(row.reference, hash);
  const job: World = { id: row.id, seed: row.seed, seat: row.seat, opening: row.opening };
  const expectation = row.branches.find((b: { role: string }) => b.role === role);
  assert(expectation?.changedOrders);
  const tick = expectation.tick;
  const history: ReturnType<typeof position>[] = [];
  let header: ReturnType<typeof makeHeader> | undefined;
  const changes: Record<string, { tick: number; unit?: number }> = {};
  const play = (change?: Intervention) => {
    const frames: ReturnType<typeof frame>[] = [];
    let decision: ReturnType<typeof moment> | undefined;
    const game = branchGame(job, actor, change, (w) => {
      const t = w.tick;
      if (!t) header ??= makeHeader(w);
      if (t === tick) decision = moment(w, job.seat);
      if (t >= tick - 1) {
        const a = position(w),
          prior = history[t - tick + 1];
        if (!change) history.push(a);
        else if (prior) {
          assert.equal(prior.tick, t);
          if (t === tick - 1) assert.deepEqual(a, prior);
          if (!changes.lead && a.leaders.some((x, i) => x !== prior.leaders[i])) changes.lead = { tick: t };
          if (!changes.present && a.present.some((x, i) => x !== prior.present[i]))
            changes.present = { tick: t };
          for (const [i, [x, z, n, spent]] of a.centers.entries()) {
            const [px, pz, pn, ps] = prior.centers[i];
            if (!changes.motion && (x !== px || z !== pz)) changes.motion = { tick: t, unit: i };
            if (!changes.metre && Math.hypot(px - x, pz - z) >= 1) changes.metre = { tick: t, unit: i };
            if (!changes.casualties && n !== pn) changes.casualties = { tick: t, unit: i };
            if (!changes.fire && spent !== ps) changes.fire = { tick: t, unit: i };
          }
        }
      }
      if (
        t % (job.id === 'v3_district' ? 40 : 20) === 0 ||
        [tick - 1, tick, tick + 1, tick + 5, tick + 10, tick + 20].includes(t) ||
        cue[index].includes(t) ||
        w.winnerArmyId >= 0
      )
        frames.push(frame(w));
    });
    assert(decision && frames.at(-1)!.tick === game.result.ticks);
    return { game, shot: { decision, frames, result: game.result } };
  };
  const a = play();
  assert.deepEqual(a.game.result, row.base);
  const change = a.game.targets[role]!;
  assert.deepEqual(
    JSON.parse(
      JSON.stringify({
        role,
        ...change,
        changedOrders: expectation.changedOrders,
        result: expectation.result,
        advantage: expectation.advantage,
      }),
    ),
    expectation,
  );
  const b = play(change);
  assert.equal(b.game.common, a.game.common);
  assert.equal(b.game.changedOrders, true);
  assert.deepEqual(b.game.result, expectation.result);
  assert.notEqual(b.game.result.winner, a.game.result.winner);
  assert(header && changes.motion);
  assert.deepEqual(
    [...new Set(Object.values(changes).map((q) => q.tick))].sort((x, y) => x - y),
    cue[index],
  );
  for (const moment of cue[index])
    for (const arm of [a, b]) assert(arm.shot.frames.some((f) => f.tick === moment));
  assert.deepEqual(
    a.shot.frames.filter((f) => f.tick < tick),
    b.shot.frames.filter((f) => f.tick < tick),
  );
  const name = String(index);
  const result = {
    index,
    hash,
    ...job,
    ...header,
    role,
    changes,
    tick,
    slot: change.slot,
    prefix: change.prefix,
    choices: change.labels,
    logits: change.logits,
    selected: change.chosen,
    alternative: change.alternative,
    common: a.game.common,
    arms: [a.shot, b.shot],
  };
  const path = join(values.out, name + '.json');
  writeFileSync(path, JSON.stringify(result) + '\n', { flag: 'wx' });
  console.log(
    index,
    job.id,
    job.seed,
    role,
    tick,
    a.game.result.digest,
    b.game.result.digest,
    changes.motion.tick,
  );
}
