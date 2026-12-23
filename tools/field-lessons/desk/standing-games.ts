/** Qualification of a rule the player can give at the desk. No policy
 * selection, tuning or counterfactual access during play. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Exercise } from '../../../apps/web/src/desk/engine.js';
import { first, type Setup } from '../../../apps/web/src/desk/rules.js';
import { suggestion } from '../../../apps/web/src/desk/standing-panel.js';
import { differences } from '../../../apps/web/src/desk/reconsider.js';
import type { Replay } from '../../../apps/web/src/desk/comparison.js';
import type { Movement } from '../../../apps/web/src/desk/report.js';
import type { Instruction } from '../../../apps/web/src/desk/standing.js';
const root = process.argv[2],
  worker = Number(process.argv[3] ?? 0),
  count = Number(process.argv[4] ?? 1);
assert(
  root &&
    Number.isInteger(count) &&
    count >= 1 &&
    count <= 64 &&
    Number.isInteger(worker) &&
    worker >= 0 &&
    worker < count,
);
const plan: Instruction = { trigger: 'pressure', reply: 'reinforce', sector: -1, seconds: 60 };
assert.deepEqual(suggestion, plan);
const agenda: { setup: Setup; control: boolean }[] = [];
for (const [i, field] of (
  ['v3_contested_ridge', 'v4_wooded_valley', 'v4_open_steppe', 'v3_mixed_crossing'] as const
).entries())
  for (const [j, rival] of (['daring-v1', 'balanced-v1'] as const).entries())
    for (let pair = 0; pair < 4; pair++)
      for (const side of [0, 1] as const) {
        agenda.push({
          setup: { ...first, field, rival, seed: 56000000 + i * 10000 + j * 1000 + pair, side, start: 920 },
          control: pair === 0 && side === 0,
        });
      }
const digest = (m: Replay) => createHash('sha256').update(JSON.stringify(m)).digest('hex');
function distance(m: Movement) {
  return {
    unit: m.unit,
    name: m.name,
    slot: m.slot,
    method: m.method,
    start: m.startDistance,
    nearest: m.closest,
    arrived: m.arrived,
    replaced: m.replaced,
    lost: m.lost,
    through: m.end,
    initial: m.initial,
    present: m.people,
  };
}
function one(index: number) {
  const { setup, control } = agenda[index];
  const trial = new Exercise(setup);
  const snap = structuredClone(trial.state());
  const id = { index, setup, control, plan };
  if (!snap.live) {
    assert(snap.end);
    return { ...id, noReview: true, with: snap.end, without: snap.end };
  }
  const result = trial.standing(snap.version, plan);
  const { movie, standing: q, comparison: c } = result;
  assert(q && c && movie && movie.auto && c.previous.auto);
  assert.equal(q.start, snap.live.view.tick);
  const x = q.order,
    skipped = !x?.changed;
  const { assigned, without, execution, ordinary, ...receipt } = q;
  const common = differences(without, assigned);
  const changed = [...new Set([...common.before, ...common.after].map((t) => t.unit))].sort((a, b) => a - b);
  const transfer = x?.transfers.map((t) => t.unit) ?? [];
  if (x) {
    assert.equal(x.signal.cause, 'pressure');
    assert(x.tick <= q.expires && x.signal.observed > q.start && x.signal.received <= x.tick);
    for (const t of x.transfers) assert(execution.some((m) => m.slot === t.to && m.unit === t.unit));
  }
  const live = trial.original(result.version);
  assert.deepEqual({ ...live, version: snap.version }, snap);
  if (skipped) assert.deepEqual(movie, c.previous);
  const redo = control ? trial.issue(live.version, 'end').movie : undefined;
  if (control) assert.deepEqual(redo, c.previous);
  const effect = {
    own: c.own?.tick,
    rival: c.rival?.tick,
    subsequent: c.counter?.tick,
    motion: c.motion,
    casualties: c.casualties,
    present: c.lives,
    points: c.points,
    until: c.until,
  };
  if (skipped) assert.equal(Object.values(effect).filter((value) => value !== undefined).length, 1);
  return {
    ...id,
    receipt,
    with: movie.result,
    without: c.previous.result,
    execution: execution.map(distance),
    ordinary: ordinary.map(distance),
    accepted: { assigned, without, changed, other: changed.filter((t) => !transfer.includes(t)) },
    effect,
    final: { with: digest(movie), without: digest(c.previous), check: redo ? digest(redo) : undefined },
  };
}
mkdirSync(root, { recursive: true });
const origin = Date.now();
for (let i = worker; i < agenda.length; i += count) {
  const path = join(root, String(i).padStart(2, '0') + '.json');
  if (existsSync(path)) {
    const past = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(past.setup, agenda[i].setup);
    assert.deepEqual(past.plan, plan);
    assert.equal(past.index, i);
    continue;
  }
  const x = one(i);
  writeFileSync(path, JSON.stringify(x) + '\n', { flag: 'wx' });
  console.log(
    i,
    x.setup.field,
    x.setup.rival,
    x.setup.side,
    'receipt' in x ? (x.receipt.order?.tick ?? '-') : '-',
    x.without.winner,
    x.with.winner,
    ((Date.now() - origin) / 1000).toFixed(1) + 's',
  );
}
