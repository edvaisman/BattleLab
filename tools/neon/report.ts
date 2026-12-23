/** Verify every scheduled seat exactly once. Only aggregate completed paired games. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { schedule, models, maps, opponents, type Candidate, type match } from './league.js';

type Result = ReturnType<typeof match> & { i: number };
const [set, ...paths] = process.argv.slice(2);
const jobs = schedule(set);
const rows = paths
  .flatMap((path) => {
    const bytes = readFileSync(path);
    return (path.endsWith('.gz') ? gunzipSync(bytes) : bytes)
      .toString('utf8')
      .trim()
      .split('\n')
      .map((r) => JSON.parse(r) as Result);
  })
  .sort((a, b) => a.i - b.i);
assert.equal(rows.length, jobs.length, 'Missing or duplicated games');
for (const [i, r] of rows.entries()) {
  const { expected, ...job } = jobs[i];
  assert.equal(i, r.i);
  for (const [k, v] of Object.entries(job)) assert.deepEqual(r[k as keyof Result], v);
  if (expected) {
    for (const [k, v] of Object.entries(expected)) assert.deepEqual(r[k as keyof Result], v, k + ' at ' + i);
    assert.equal(r.exact, true);
  }
  assert.equal(r.model, models[r.candidate].fingerprint);
  assert(/^[0-9a-f]{16}$/.test(r.digest) && r.reason && [0, 1, 2].includes(r.winner));
  assert(Number.isSafeInteger(r.tick) && r.tick > 0 && r.reviews === Math.floor((r.tick + 80) / 100));
  assert(
    [r.accepted, r.transfers, r.candGeneralDecisions, r.candCommanderDecisions, ...r.remaining].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    ),
  );
  if (!expected) {
    assert(r.points && r.points.length === 2 && r.points.every((v) => Number.isInteger(v) && v >= 0));
    assert(['control-time', 'control-target', 'level-time', 'empty'].includes(r.reason));
    assert.equal(r.winner, r.points[0] === r.points[1] ? 2 : r.points[0] > r.points[1] ? 0 : 1);
  }
}
const won = (g: Result) => g.winner === g.seat;
const margin = (g: Result) => (g.points ? g.points[g.seat] - g.points[1 - g.seat] : 0);
const names = (data: Result[]) => Array.from(new Set(data.map((g) => g.candidate)));
const mean = (ns: number[]) => Number((ns.reduce((a, b) => a + b, 0) / ns.length).toFixed(3));
const group = (data: Result[], f: (g: Result) => string | number) =>
  Object.fromEntries(
    Array.from(new Set(data.map(f))).map((k) => [k, summary(data.filter((r) => f(r) === k))]),
  );
function summary(data: Result[]) {
  const wins = data.filter(won).length,
    draws = data.filter((r) => r.winner === 2).length;
  return {
    games: data.length,
    wins,
    draws,
    losses: data.length - wins - draws,
    ...(data.every((g) => g.points) && { margin: mean(data.map(margin)) }),
    orders: mean(data.map((r) => r.accepted)),
    transfers: mean(data.map((g) => g.transfers)),
  };
}
function compare(data: Result[], candidate: Candidate) {
  const rows = data.filter((r) => r.candidate === candidate);
  const control = data.filter((r) => r.candidate === 'baseline_neural_v2');
  const pairs = rows.map((g) => {
    const baseline = control.filter(
      (b) => b.board === g.board && b.seed === g.seed && b.rival === g.rival && b.seat === g.seat,
    );
    assert.equal(baseline.length, 1);
    return { g, b: baseline[0] };
  });
  const score = (g: Result) => (won(g) ? 1 : g.winner === 2 ? 0.5 : 0);
  const seeds = Array.from(new Set(rows.map((r) => r.seed)));
  const byStart = seeds.map((seed) =>
    pairs.filter(({ g }) => g.seed === seed).reduce((a, { g, b }) => a + score(g) - score(b), 0),
  );
  return {
    ...summary(rows),
    byOpponent: group(rows, (g) => g.rival),
    bySeat: group(rows, (g) => g.seat),
    byMap: group(rows, (g) => g.board),
    ahead: pairs.filter(({ g, b }) => score(g) > score(b)).length,
    behind: pairs.filter(({ g, b }) => score(g) < score(b)).length,
    betterStarts: byStart.filter((v) => v > 0).length,
    tiedStarts: byStart.filter((v) => v === 0).length,
    worseStarts: byStart.filter((v) => v < 0).length,
  };
}
const results = Object.fromEntries(
  Array.from(new Set(rows.map((r) => r.series))).map((series) => {
    const data = rows.filter((r) => r.series === series);
    if (series === 'fresh')
      for (const map of maps)
        for (const rival of opponents) {
          const g = data.filter((r) => r.board === map && r.rival === rival);
          assert.equal(g.length, 64);
          if (rival === 'neural-v2')
            for (const seed of new Set(g.map((r) => r.seed))) {
              const mirrors = g.filter((r) => r.candidate === 'baseline_neural_v2' && r.seed === seed);
              assert.equal(mirrors.length, 2);
              assert.equal(mirrors[0].digest, mirrors[1].digest);
              assert.deepEqual(mirrors[0].remaining, mirrors[1].remaining.slice().reverse());
            }
        }
    return [
      series,
      {
        starts: new Set(data.map((g) => g.seed)).size,
        games: data.length,
        ...(series === 'r3t3' && {
          mixedOnly: group(
            data.filter((r) => r.points),
            (r) => r.candidate,
          ),
        }),
        candidates: Object.fromEntries(names(data).map((n) => [n, compare(data, n)])),
      },
    ];
  }),
);
console.log(JSON.stringify(results, null, 2));
