import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { interval95 } from '../neural/summary.js';
import type { Row } from './bench.js';
import { movement } from './transfer.js';
import { players, value, result, type Game } from './duel.js';

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function combine(items: Record<string, number>[]) {
  const counts: Record<string, number> = {};
  for (const item of items)
    for (const [key, n] of Object.entries(item)) {
      assert(Number.isSafeInteger(n) && n >= 0);
      counts[key] = (counts[key] ?? 0) + n;
    }
  return counts;
}
function record(games: Game[]) {
  const values = games.map(value);
  return {
    wins: values.filter((x) => x === 1).length,
    draws: values.filter((x) => x === 0.5).length,
    losses: values.filter((x) => x === 0).length,
    score: avg(values),
    margin: games.every((g) => g.margin !== null) ? avg(games.map((g) => g.margin!)) : null,
  };
}

export function checkPairs(rows: Row[]) {
  const [first] = rows;
  assert(first && players.includes(first.candidate) && players.includes(first.opponent));
  assert(first.opening === 'free' || first.opening === 'release');
  for (const [i, p] of rows.entries()) {
    assert.equal(p.seed, first.seed + i, 'Expected consecutive seeds');
    assert.equal(p.id, first.id);
    assert.equal(p.candidate, first.candidate);
    assert.equal(p.opponent, first.opponent);
    assert.equal(p.weights, first.weights);
    assert.equal(p.version, 1);
    assert.equal(p.v1, '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
    assert.equal(p.opening, first.opening);
    assert.deepEqual(
      p.games.map((g) => g.seat),
      [0, 1],
    );
    for (const g of p.games) {
      assert([0, 1, 2].includes(g.winner) && g.reason && Number.isSafeInteger(g.tick) && g.tick > 0);
      assert(g.digest && g.orders && g.opponentOrders);
      if (p.opening === 'release')
        assert(g.common && p.games[0].common === g.common, 'Shared opening changed');
      else assert(!g.common);
      assert.equal(g.margin, g.points ? g.points[g.seat] - g.points[1 - g.seat] : null);
      // Some development screens predate the transfer observer.
      if (g.membership) {
        assert.equal(g.membership.moves.length, g.candidate.transfers);
        for (const t of g.membership.moves) {
          assert(t.id && t.from >= 0 && t.to >= 0 && t.from !== t.to);
          assert(t.tick >= 20 && t.tick % 100 === 20 && t.tick <= t.end && t.end <= g.tick);
          assert(t.startDistance >= t.bestDistance && t.bestDistance >= 0 && t.startInside >= 0);
          for (const d of [t.entry, t.moved, t.revision, t.arrived, t.leading]) {
            if (d !== undefined) assert(d > t.tick && d <= t.end);
          }
          if (t.arrived) assert(t.entry && t.arrived >= t.entry + 19);
          if (t.leading) assert(t.arrived && t.leading >= t.arrived && g.points);
        }
      }
      for (const r of [g.candidate, g.opponent]) {
        assert(r.reviews === 1 + Math.floor((g.tick - 20) / 100) - Number(p.opening === 'release'));
        assert(
          r.reviews >= r.generalChoices &&
            r.orders >= r.routes &&
            r.routes >= r.arrived &&
            r.arrived >= r.scoring,
        );
        assert(r.orders >= r.transfers + r.releases);
      }
    }
  }
}

export function summarize(rows: Row[]) {
  checkPairs(rows);
  const g = rows.flatMap((r) => r.games);
  const { id, opening, candidate, opponent, seed: first, weights } = rows[0];
  return {
    id,
    opening,
    candidate,
    opponent,
    weights,
    first,
    pairs: rows.length,
    ...record(g),
    interval95: interval95(rows.map(result)),
    seats: [0, 1].map((side) => record(g.filter((a) => a.seat === side))),
    ...(g.every((game) => game.membership) && {
      membership: {
        sizes: combine(g.map((game) => game.membership.sizes)),
        ...movement(g.flatMap((game) => game.membership.moves)),
      },
    }),
    candidateTotals: combine(g.map((a) => a.candidate)),
    opponentTotals: combine(g.map((a) => a.opponent)),
    directives: combine(g.map((a) => a.directives)),
    tactics: combine(g.map((a) => a.tactics)),
    assignments: combine(g.map((a) => a.assignments)),
  };
}

export function difference(test: Row[], base: Row[]) {
  checkPairs(test);
  checkPairs(base);
  assert.equal(test.length, base.length);
  let changed = 0,
    winnerChanged = 0,
    better = 0,
    worse = 0;
  const diffs = test.map((row, i) => {
    const ref = base[i];
    assert(
      row.id === ref.id &&
        row.seed === ref.seed &&
        row.opening === ref.opening &&
        row.opponent === ref.opponent,
    );
    for (const [j, g] of row.games.entries()) {
      const h = ref.games[j];
      assert.equal(g.common, h.common, 'Shared opening changed across treatments');
      changed += Number(g.orders !== h.orders);
      winnerChanged += Number(g.winner !== h.winner);
      better += Number(value(g) > value(h));
      worse += Number(value(g) < value(h));
    }
    return result(row) - result(ref);
  });
  return { delta: avg(diffs), interval95: interval95(diffs), changed, winnerChanged, better, worse };
}

export function readRows(file: string) {
  const raw = readFileSync(file);
  const data = (file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8');
  assert(data.endsWith('\n'), 'Incomplete match file');
  const groups = new Map<string, Row[]>();
  for (const line of data.trim().split('\n')) {
    const row = JSON.parse(line) as Row,
      key = row.id + '/' + row.opening;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  for (const rows of groups.values()) checkPairs(rows);
  return groups;
}
