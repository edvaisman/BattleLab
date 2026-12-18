/** Replay the first District seed or two contrasting results from the same schedule.
 * Only after-step data is read. In particular an alternative that keeps the
 * donor post cannot use that post's local count as the new square's count.
 */
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ArmyId } from '@battlelab/scenario-schema';
import { type BattleSimulation, taskNames } from '@battlelab/simulation-core';
import { scripted } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { council } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { sectorName } from '../../../apps/web/src/command/commandTree.js';
import { replayShift, type Shift } from '../retask.js';

const [root] = process.argv.slice(2);
assert(root);
const seed = 32000000;
const weights = readFileSync(
  new URL('../../../packages/simulation-core/src/v3/chain/weights.json', import.meta.url),
);
const pin = createHash('sha256').update(weights).digest('hex');
const arms = ['normal', 'first', 'all'] as const;
const same = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const tenth = (x: number) => Math.round(10 * x) / 10;

function track(w: BattleSimulation, seat: ArmyId, unit: string, post: number) {
  const f = w.formations.find((t) => t.id === unit)!;
  assert.equal(f.armyId, seat);
  const m = w.mission!.current,
    g = m.groups[f.index],
    v = g.field!,
    o = v.order,
    z = m.score.zones[post];
  const decision = m.generalDecision!.sides[seat];
  const chain = decision.chain!;
  const slot = chain.commanders.find((c) => c.members.includes(f.index))?.slot;
  const distance = Math.hypot(f.centroidX - z.x, f.centroidZ - z.z);
  return {
    tick: w.tick,
    x: tenth(f.centroidX),
    z: tenth(f.centroidZ),
    distance: tenth(distance),
    slot,
    post: g.post,
    insideTarget: g.post === post ? v.inside : null,
    alive: f.aliveCount,
    routing: f.isRouting,
    locked: !!g.lock,
    fired: g.stats.spent,
    kills: f.kills,
    assigned: o.tick,
    issuer: o.issuer?.slot,
    task: taskNames[o.task],
    method: o.method,
    action: g.intent,
  };
}
function orders(w: BattleSimulation, seat: ArmyId) {
  const s = w.mission!.current,
    d = s.generalDecision!.sides[seat],
    c = d.chain!;
  assert(d.lastReviewTick === w.tick && d.vision === 'fair-reports' && !d.neuralFallback);
  const at = (j: number) => w.formations[j].id;
  const accepted = d.recipients.map((a) => {
    const i = a.groupIndex,
      f = w.formations[i],
      g = s.groups[i],
      o = g.field!.order;
    assert(
      a.accepted &&
        f.armyId === seat &&
        !g.lock &&
        o.tick === w.tick &&
        o.issuer &&
        c.commanders[o.issuer.slot].members.includes(i),
    );
    return {
      id: f.id,
      slot: o.issuer.slot,
      task: taskNames[o.task],
      taskCode: o.task,
      method: o.method,
      target: [tenth(o.x), tenth(o.z)],
    };
  });
  return same({
    tick: w.tick,
    goal: c.goal,
    directive: c.directive,
    focus: c.focus,
    report: c.report,
    commanders: c.commanders.map((k) => ({
      name: sectorName(w, seat, k.slot),
      slot: k.slot,
      tactic: k.tactic,
      members: k.members.map(at),
    })),
    accepted,
  });
}

function replay(row: Shift, seat: ArmyId, mode: 'rules' | 'selected') {
  const base = row.games[seat],
    conditions = row.conditions[seat],
    before = conditions.normal[0];
  const m = base.membership.moves[0];
  assert.equal(!!m, !!before);
  if (m) assert.equal(before.tick, m.tick);
  const batch = base.membership.moves.filter((item) => item.tick === m?.tick);
  assert.equal(batch.length, before?.count ?? 0);
  const versions = arms.map((arm) => {
    const tracks: Record<string, ReturnType<typeof track>[]> = Object.fromEntries(
      batch.map((item) => [item.id, []]),
    );
    let change: ReturnType<typeof orders> | undefined;
    const actor = mode === 'rules' ? scripted : council(JSON.parse(weights.toString('utf8')));
    const result = replayShift(row, seat, actor, arm, (w) => {
      if (!m || w.tick < m.tick - 1) return;
      if (w.tick === m.tick) change = orders(w, seat);
      if (
        w.tick === m.tick - 1 ||
        w.tick % 20 === 0 ||
        w.winnerArmyId >= 0 ||
        batch.some((item) => w.tick === item.arrived)
      )
        for (const item of batch) tracks[item.id].push(track(w, seat, item.id, item.post));
    });
    const recorded =
      arm === 'normal' ? { game: base, attempts: conditions.normal, suppressed: 0 } : conditions[arm];
    assert.deepEqual(same(result), recorded, 'A replay must reproduce the entire frozen record');
    if (m) {
      assert(change);
      const selected = arm === 'normal' ? before.chosen : before.alternative;
      assert.equal(change.directive + '/' + change.focus, selected);
      for (const m of batch) {
        const samples = tracks[m.id];
        assert.equal(samples[0].slot, m.from);
        assert.equal(samples[1].tick, m.tick);
        assert.equal(samples[1].slot, arm === 'normal' ? m.to : m.from);
        if (arm === 'normal') {
          assert(change.accepted.some((a) => a.id === m.id && a.slot === m.to));
          assert.equal(samples[1].issuer, m.to);
          assert.equal(samples[1].distance, m.startDistance);
        }
      }
    } else assert.deepEqual(same(result.game), base);
    return { arm, change, tracks, digest: result.game.digest, tick: result.game.tick };
  });
  if (m) {
    for (const alt of versions.slice(1)) {
      for (const item of batch) assert.deepEqual(versions[0].tracks[item.id][0], alt.tracks[item.id][0]);
      assert.deepEqual(versions[1].change, alt.change);
    }
  }
  return { mode, seat, seed: row.seed, common: base.common, first: before, moves: batch, versions };
}

function verify(row: Shift, mode: 'rules' | 'selected', index: number) {
  assert(
    row.seed === seed + index &&
      row.id === 'v3_district' &&
      row.opening === 'release' &&
      row.opponent === 'fair' &&
      row.version === 1,
  );
  assert(row.weights === (mode === 'selected' ? pin : null));
  assert(row.candidate === (mode === 'rules' ? 'command-rules' : 'both'));
  assert.deepEqual(
    row.games.map((g) => g.seat),
    [0, 1],
  );
  assert(row.games[0].common && row.games[0].common === row.games[1].common);
}

const cases: ReturnType<typeof replay>[] = [];
function record(row: Shift, seat: ArmyId, mode: 'rules' | 'selected') {
  const item = replay(row, seat, mode);
  cases.push(item);
  console.log(
    mode,
    row.seed,
    seat,
    item.moves.map((t) => t.id).join('+') || 'unchanged',
    item.versions.map((x) => x.digest).join(' '),
  );
}

// The ordinary example was fixed before the results. The two added replays
// are the first win-to-loss and loss-to-win contrasts in schedule order.
// Only the event reader uses these results, never the decision makers.
const outcomes = process.argv.includes('--outcomes');
if (outcomes) {
  const bytes = readFileSync(join(root, 'retask', 'v3_district-selected.jsonl'), 'utf8');
  assert(bytes.endsWith('\n'));
  const rows = bytes
    .trimEnd()
    .split('\n')
    .map((s) => JSON.parse(s) as Shift);
  assert.equal(rows.length, 100);
  rows.forEach((row, i) => verify(row, 'selected', i));
  const all = rows.flatMap((row) => ([0, 1] as const).map((seat) => ({ row, seat })));
  for (const originalWins of [true, false]) {
    const game = all.find(({ row, seat }) => {
      const normal = row.games[seat].winner;
      const delay = row.conditions[seat].first.game.winner;
      return normal !== 2 && delay !== 2 && normal !== delay && (normal === seat) === originalWins;
    });
    assert(game);
    record(game.row, game.seat, 'selected');
  }
} else {
  for (const mode of ['rules', 'selected'] as const) {
    const bytes = readFileSync(join(root, 'retask', 'v3_district-' + mode + '.jsonl'), 'utf8');
    const end = bytes.indexOf('\n');
    assert(end > 0, 'The first complete pair is required');
    const row = JSON.parse(bytes.slice(0, end)) as Shift;
    verify(row, mode, 0);
    for (const seat of [0, 1] as const) record(row, seat, mode);
  }
  assert(cases[0].common && cases.every((c) => c.common === cases[0].common));
}
writeFileSync(
  join(root, outcomes ? 'regroup-outcomes.json' : 'regroup.json'),
  JSON.stringify({ version: 2, pin, cases }) + '\n',
  { flag: 'wx' },
);
