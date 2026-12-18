/** Read a paired contrast on the declared Market District starts.
 * An independent recording must equal the full original game record.
 * Sampling after each step does not add any information to either actor.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { type ArmyId } from '@battlelab/scenario-schema';
import { type BattleSimulation, controlPoints, taskNames } from '@battlelab/simulation-core';
import { fairGeneralView } from '../../../packages/simulation-core/src/v3/generalView.js';
import { council } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { sectorName } from '../../../apps/web/src/command/commandTree.js';
import type { Row } from '../bench.js';
import { match, value } from '../duel.js';

const [root] = process.argv.slice(2);
assert(root);
const data = readFileSync(
  new URL('../../../packages/simulation-core/src/v3/chain/weights.json', import.meta.url),
);
const weights = createHash('sha256').update(data).digest('hex');
const sides = [0, 1] as const;
const jobs = ['both', 'general'] as const;
function load(name: (typeof jobs)[number]) {
  const rows: Row[] = readFileSync(join(root, 'locked', 'primary-' + name + '.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((s) => JSON.parse(s));
  assert.equal(rows.length, 100);
  for (const [i, r] of rows.entries()) {
    assert(
      r.candidate === (name === 'both' ? 'neural-v2' : 'general') &&
        r.opening === 'release' &&
        r.opponent === 'fair',
    );
    assert.equal(r.weights, weights);
    assert.equal(r.id, 'v3_district');
    assert.equal(r.seed, 30000000 + i);
    assert.deepEqual(
      r.games.map((g) => g.seat),
      sides,
    );
    assert(r.games[0].common && r.games[1].common === r.games[0].common);
  }
  return rows;
}
const [trained, scripted] = jobs.map(load);
const rows = trained.flatMap((r, k) =>
  sides.map((seat) => {
    const a = r.games[seat],
      b = scripted[k].games[seat];
    assert.equal(a.common, b.common);
    const compact = (g: typeof a) => ({
      won: value(g),
      orders: g.candidate.orders,
      transfers: g.candidate.transfers,
      margin: g.margin,
      points: g.points,
      finish: g.tick,
      digest: g.digest,
    });
    return {
      seed: r.seed,
      seat,
      common: a.common,
      learned: compact(a),
      rules: compact(b),
      changed: a.orders !== b.orders,
    };
  }),
);
// One illustrative seed, chosen after looking at outcomes. Show the
// first two-seat reversal in *both* directions. Keep every row in the table.
const index = trained.findIndex((r, k) => {
  const gain = sides.map((i) => value(r.games[i]) - value(scripted[k].games[i]));
  return gain.includes(1) && gain.includes(-1);
});
assert(index >= 0);
const seed = trained[index].seed;
const round = (x: number) => Math.round(10 * x) / 10;
function record(w: BattleSimulation, seat: ArmyId) {
  const s = w.mission!.current;
  const rec = s.generalDecision!.sides[seat],
    ch = rec.chain!;
  assert(rec.lastReviewTick === w.tick && rec.vision === 'fair-reports' && !rec.neuralFallback);
  return {
    tick: w.tick,
    army: {
      goal: ch.goal,
      focus: ch.focus,
      order: ch.directive,
      updates: ch.updates,
      transfers: structuredClone(ch.transfers),
      report: structuredClone(ch.report),
      memory: ch.memory?.slice(),
    },
    commanders: ch.commanders.map((g) => ({
      name: sectorName(w, seat, g.slot),
      team: g.members.slice(),
      method: g.tactic,
      duty: g.duty,
    })),
    accepted: rec.recipients.map((a) => {
      const j = a.groupIndex,
        o = s.groups[j].field!.order;
      assert(
        a.accepted &&
          !s.groups[j].lock &&
          o.tick === w.tick &&
          o.issuer &&
          ch.commanders[o.issuer.slot].members.includes(j),
      );
      return {
        j,
        slot: o.issuer.slot,
        task: taskNames[o.task],
        method: o.method,
        x: o.x,
        z: o.z,
        partner: o.partner,
      };
    }),
  };
}
function frame(w: BattleSimulation) {
  const s = w.mission!.current;
  return {
    tick: w.tick,
    score: controlPoints(s.score.controlTicks!),
    groups: w.formations.map((f) => {
      const g = s.groups[f.index],
        v = g.field!,
        o = v.order;
      return [
        round(f.centroidX),
        round(f.centroidZ),
        f.aliveCount,
        g.stats.spent,
        f.kills,
        v.inside,
        o.tick,
        o.issuer?.slot ?? -1,
        taskNames[o.task],
        o.method ?? '',
        g.intent,
        round(o.x),
        round(o.z),
      ];
    }),
  };
}
function field(w: BattleSimulation) {
  const { board, zones } = fairGeneralView(w, 0);
  return {
    width: board.width,
    depth: board.depth,
    streets: board.streets,
    zones: zones.map(({ x, z, radius }) => ({ x, z, radius })),
    units: w.formations.map((f) => ({
      id: f.id,
      name: f.name,
      side: f.armyId,
      initial: f.initialCount,
      role: w.mission!.current.groups[f.index].profile.role,
    })),
  };
}
let board: ReturnType<typeof field> | undefined;
function play(seat: ArmyId, row: Row) {
  const steps: ReturnType<typeof frame>[] = [],
    commands: ReturnType<typeof record>[] = [];
  const result = match(
    row,
    seat,
    row.candidate === 'neural-v2' ? undefined : council(JSON.parse(data.toString('utf8'))),
    undefined,
    (w) => {
      if (w.tick === 20) {
        const shape = field(w);
        if (!board) board = shape;
        assert.deepEqual(board, shape);
      }
      if (w.tick >= 120 && w.tick % 100 === 20) commands.push(record(w, seat));
      if (w.tick % 20 === 0 || w.winnerArmyId >= 0) steps.push(frame(w));
    },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(result)), row.games[seat]);
  assert.equal(steps.at(-1)?.tick, result.tick);
  return { steps, commands, digest: result.digest };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const examples = sides.map((seat) => {
  const learned = play(seat, trained[index]),
    rules = play(seat, scripted[index]);
  const issued = (v: ReturnType<typeof record>) => [...v.accepted].sort((a, b) => a.j - b.j);
  const first = learned.commands.findIndex(
    (cmd, i) => i < rules.commands.length && !same(issued(cmd), issued(rules.commands[i])),
  );
  assert(first >= 0);
  const a = learned.commands[first],
    b = rules.commands[first];
  assert(a.tick === b.tick && a.tick === 120 + 100 * first);
  console.log('First different accepted order at', a.tick, 'same army', same(a.army, b.army));
  assert.deepEqual(a.army, b.army);
  assert.deepEqual(
    a.commanders.map((g) => g.team),
    b.commanders.map((g) => g.team),
  );
  assert.deepEqual(
    learned.steps.filter((s) => s.tick < a.tick),
    rules.steps.filter((s) => s.tick < b.tick),
  );
  const changed = board!.units.flatMap((u, j) =>
    u.side === seat &&
    !same(
      a.accepted.find((x) => x.j === j),
      b.accepted.find((x) => x.j === j),
    )
      ? [j]
      : [],
  );
  assert(changed.length);
  console.log(
    'Seat',
    seat,
    'General',
    a.army.order,
    'commands',
    a.commanders.map((x) => x.method),
    b.commanders.map((x) => x.method),
    'changed',
    changed,
  );
  return { seat, learned, rules, changed, first };
});
const output = { version: 1, seed, weights, rows, board, examples };
writeFileSync(join(root, 'commander-pairs.json'), JSON.stringify(output) + '\n', { flag: 'wx' });
console.log(
  seed,
  examples.flatMap((x) => [x.learned.digest, x.rules.digest]),
);
