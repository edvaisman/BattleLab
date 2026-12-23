import { compare } from './compare.js';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixtures, run, type Job, type Arm } from './trial.js';

const dir = 'benchmarks/v3/titan-trial/surprise';
const destination = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? dir;
const archive = JSON.parse(readFileSync(join(dir, 'reported.json'), 'utf8'));
assert.equal(archive.length, 20);
type Result = ReturnType<typeof run>;
type Reference = {
  seed: number;
  source: string;
  doSearch: boolean;
  forceIndex: number | null;
  forceTick: number | null;
};
function modern(i: number): Arm[] {
  return ['baseline', 'right', 'twin', ...(i === 0 ? ['center' as const] : [])];
}
function original(i: number): Arm[] {
  return [
    'baseline',
    'right',
    ...(i === 2 ? ['twin' as const] : []),
    ...(i === 0 ? ['center' as const] : []),
    'oracle',
  ];
}
function reference(r: Result) {
  const { job, final, choices, menu, forecasts } = r;
  const items = archive.filter((a: Reference) => {
    if (a.seed !== job.seed) return false;
    switch (job.arm) {
      case 'baseline':
        return a.source.startsWith('base_');
      case 'twin':
        return a.source.startsWith('twin_');
      case 'oracle':
        return a.doSearch;
      case 'right':
        return a.source.startsWith('cf_') && a.source.endsWith('pressR.json');
      case 'center':
        return a.source.startsWith('cf_') && a.source.endsWith('pressC.json');
    }
  });
  assert.equal(items.length, 1);
  const [item] = items;
  for (const key of ['seed', 'mapId', 'seat', 'opponent'] as const) assert.equal(item[key], job[key]);
  for (const key of Object.keys(final) as (keyof typeof final)[])
    assert.deepEqual(
      final[key],
      item[key],
      item.source + ' ' + key + ' ' + JSON.stringify(final[key]) + ' vs ' + JSON.stringify(item[key]),
    );
  assert.deepEqual(choices, item.choices);
  assert.deepEqual(
    menu.map((o) => o.goal),
    item.menu,
  );
  assert.deepEqual(
    forecasts.map((f) => f.tick),
    item.searched,
  );
  if (item.forceIndex !== null) assert(item.forceIndex === r.chosen && item.forceTick === 920);
}
function compact(r: Result) {
  const { physical, events, ...summary } = r;
  return {
    ...summary,
    opening: events[0],
    branches: events.slice(1, 4).map((e) => ({
      tick: e.tick,
      own: [e.own.plan, e.own.focus],
      enemy: [e.enemy.plan, e.enemy.focus],
      enemyMoves: e.enemy.transfers,
    })),
  };
}
function play(i: number, legacy: boolean) {
  const rows: unknown[] = [];
  let baseline: Result | undefined;
  for (const arm of legacy ? original(i) : modern(i)) {
    const job: Job = { ...fixtures[i], legacy, arm };
    const r = run(job);
    if (legacy) reference(r);
    if (arm === 'baseline') baseline = r;
    assert(baseline);
    const delta = ['oracle', 'baseline', 'twin'].includes(arm) ? null : compare(baseline, r);
    if (arm === 'twin') assert.deepEqual({ ...baseline, job }, r);
    console.log(
      legacy ? 'submitted' : 'current',
      i,
      arm,
      r.greedy,
      r.chosen,
      r.final.winner,
      r.final.margin,
      r.final.digest,
      delta?.motion,
      delta?.reply?.tick,
    );
    rows.push({ ...compact(r), delta });
  }
  const dest = join(destination, (legacy ? 'original' : 'current') + '-' + i + '.json');
  const encoded = JSON.stringify(rows) + '\n';
  if (process.argv.includes('--write')) writeFileSync(dest, encoded, { flag: 'wx' });
  else assert.equal(readFileSync(dest, 'utf8'), encoded);
}
const filter = process.argv.find((a) => a.startsWith('--field='))?.slice(8);
if (filter) assert(/^[0-5]$/.test(filter));
for (const i of [2, 1, 0, 3, 4, 5]) {
  if (filter && i !== Number(filter)) continue;
  if (!process.argv.includes('--original')) play(i, false);
  if (!process.argv.includes('--current')) play(i, true);
}
