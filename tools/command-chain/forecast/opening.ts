/** Explain the frozen forecast in its actual opening decisions. Feature
 * perturbations below query only the estimator. No synthetic order ever
 * enters the engine. All expected receipts come from the locked trial. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { observe } from '../../../packages/simulation-core/src/v3/chain/features.js';
import { initial } from '../../../packages/simulation-core/src/v3/chain/network.js';
import type { Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { methods, tactics, directives } from '../../../packages/simulation-core/src/v3/chain/types.js';
import { chooser, reference, setup, type Fixture } from '../field-menu.js';
import { choose, compile, MINIMUM } from './value.js';
import type { trial } from './trial.js';

const root = 'benchmarks/v3/chain/field-credit/forecast/';
const read = (p: string) => JSON.parse(readFileSync(root + p, 'utf8'));
const sha = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
function unpack(part: { file: string; sha256: string }) {
  const raw = gunzipSync(readFileSync(root + part.file));
  assert.equal(sha(raw), part.sha256);
  return raw;
}
const lock = read('checkpoint.json');
assert.equal(lock.threshold, MINIMUM);
const predict = compile(lock.width, Buffer.concat(lock.parts.map(unpack)), lock.sha256);
const start = directives.length,
  middle = start + tactics.length,
  end = middle + methods.length;
assert.deepEqual([start, middle, end], [7, 16, 24]);
const evidence: ReturnType<typeof trial>[] = [];
for (const part of read('primary/learn.json')) {
  const raw = unpack({ ...part, file: 'primary/' + part.file });
  const rows = raw.toString('utf8').trim().split('\n');
  assert.equal(rows.length, part.rows);
  for (const line of rows) evidence.push(JSON.parse(line));
}
assert.equal(evidence.length, 1440);

function parts(args: Parameters<Council['pick']>, a: number, b: number) {
  const [board, slot, duty, units, options, prior] = args;
  const obs = observe(board, slot, duty, units, options);
  const from = options[a],
    to = options[b];
  assert('orders' in from && 'orders' in to);
  const memory = prior ?? initial(slot);
  const score = (bits: number, flip = 0) => {
    const plans = obs.plans.map((v) => v.slice());
    for (let k = 0; k < 56; k++) {
      const segment = k < middle ? 1 : k < end ? 2 : 4;
      const x = plans[a][k],
        y = plans[b][k];
      if (!(bits & segment)) plans[a][k] = plans[b][k] = (x + y) / 2;
      else if (flip & segment) {
        plans[a][k] = y;
        plans[b][k] = x;
      }
    }
    const v = predict({ ...obs, plans }, memory);
    return v[b].utility - v[a].utility;
  };
  const v = Array.from({ length: 8 }, (_, i) => score(i));
  assert.equal(v[0], 0);
  const contribution = [1, 2, 4].map((bit) => {
    let result = 0;
    for (let m = 0; m < 8; m++)
      if (!(m & bit)) {
        const fraction = m === 0 || (m | bit) === 7 ? 1 / 3 : 1 / 6;
        result += fraction * (v[m | bit] - v[m]);
      }
    return result;
  });
  assert(Math.abs(contribution.reduce((a, b) => a + b, 0) - v[7]) < 1e-10);
  const physical = from.orders.map((x) => {
    const y = to.orders.find((z) => z.groupIndex === x.groupIndex);
    return y
      ? {
          before: x.method,
          after: y.method,
          duty: x.task,
          next: y.task,
          shift: Math.hypot(y.x - x.x, y.z - x.z),
          partner: x.partner !== y.partner,
          post: x.post !== y.post,
        }
      : null;
  });
  return {
    slot,
    duty,
    tactic: from.id + ' to ' + to.id,
    orders: [from.orders.length, to.orders.length],
    physical,
    contribution,
    different: obs.plans[a].flatMap((x, k) => (x !== obs.plans[b][k] ? [k] : [])),
    values: v,
    swapName: score(7, 1),
    swapMethod: score(7, 2),
  };
}

function run(row: ReturnType<typeof trial>) {
  const { id, rival, seed, seat } = row;
  const job: Fixture = { id, rival, seed, seat };
  const expected = row.forecast.interventions.filter((d) => d.tick === 20);
  const detail: ReturnType<typeof parts>[] = [];
  const menus: { duty: string; labels: string; before: string; best: string; lead: number }[] = [];
  const actor: Council = {
    fingerprint: reference.fingerprint,
    pick(...args) {
      const [board, slot, duty, units, options, prior] = args;
      assert.equal(board.v.side, seat);
      assert.equal(board.v.tick, 20);
      assert(slot >= 0);
      const current = reference.pick(...args);
      const obs = observe(board, slot, duty, units, options);
      const scores = predict(obs, prior ?? initial(slot));
      const { index, lead, best } = choose(
        scores.map((x) => x.utility),
        current.index,
      );
      menus.push({
        duty,
        labels: options.map((x) => x.id).join('/'),
        before: options[current.index].id,
        best: options[best].id,
        lead,
      });
      if (index !== current.index) {
        const witness = expected[detail.length];
        assert(
          witness &&
            witness.slot === slot &&
            witness.lead === lead &&
            witness.before === options[current.index].id &&
            witness.after === options[index].id &&
            witness.receipt === digestState([obs, prior, current.memory]),
        );
        const info = parts(args, current.index, index);
        assert.equal(info.values[7], lead);
        detail.push(info);
      }
      return { ...current, index };
    },
  };
  const battle = new BattleSimulation(setup(job), false, undefined, undefined, chooser(job, actor, 'learn'));
  while (battle.tick < 20) battle.step();
  assert.equal(expected.length, detail.length);
  return { ...job, detail, menus };
}

type Table = Record<string, number>;
const increment = (t: Table, key: string) => {
  t[key] = (t[key] ?? 0) + 1;
};
const span = (ns: number[]) =>
  !ns.length
    ? null
    : { min: Math.min(...ns), mean: ns.reduce((a, b) => a + b, 0) / ns.length, max: Math.max(...ns) };
const results = evidence.map(run);
const boards = [...new Set(results.map((x) => x.id))];
const totals = boards.map((id) => {
  const games = results.filter((r) => r.id === id);
  const all = games.flatMap((r) => r.detail);
  const menus = games.flatMap((r) => r.menus);
  const choices: Table = {},
    counts: Table = {},
    versions: Table = {},
    methods: Table = {},
    duties: Table = {},
    proposals: Table = {};
  games.forEach((r) => increment(counts, String(r.detail.length)));
  menus.forEach((m) => increment(choices, [m.duty, m.before, m.best].join('/')));
  for (const c of all) {
    increment(versions, c.different.join(','));
    increment(duties, c.tactic + ' ' + c.duty);
    increment(proposals, c.orders.join('/'));
    c.physical.forEach((p) =>
      increment(methods, p ? p.before + '/' + p.duty + ' to ' + p.after + '/' + p.next : 'missing'),
    );
  }
  const work = all.flatMap((c) => c.physical);
  return {
    id,
    games: games.length,
    menus: menus.length,
    choices,
    peak: span(menus.map((m) => m.lead)),
    counts,
    opening: all.length,
    versions,
    proposals,
    methods,
    duties,
    exactDestination: work.filter((p) => p && p.shift === 0 && !p.post).length,
    samePartner: work.filter((p) => p && !p.partner).length,
    threshold: span(all.map((x) => x.values[7])),
    contribution: [0, 1, 2].map((i) => span(all.map((x) => x.contribution[i]))),
    aboveByMask: Array.from({ length: 8 }, (_, i) => all.filter((x) => x.values[i] >= MINIMUM).length),
    swappedTactic: span(all.map((x) => x.swapName)),
    swappedMethod: span(all.map((x) => x.swapMethod)),
  };
});
const data = { weights: lock.sha256, menus: digestState(results), totals };
const path = root + 'primary/opening.json';
const text = JSON.stringify(data, (_k, v) => (typeof v === 'number' ? Number(v.toFixed(11)) : v), 2) + '\n';
if (process.argv.includes('--archive')) writeFileSync(path, text);
else assert.equal(readFileSync(path, 'utf8'), text);
console.log(text);
