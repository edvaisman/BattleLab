import assert from 'node:assert/strict';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import type { PairResult } from './match.js';

interface Tally {
  win: number;
  draw: number;
  loss: number;
}
function tally(): Tally {
  return { win: 0, draw: 0, loss: 0 };
}
export function summarize(rows: PairResult[]) {
  assert(rows.length && rows.every((r) => r.id === rows[0].id && r.people === rows[0].people));
  assert.equal(new Set(rows.map((r) => r.seed)).size, rows.length, 'Duplicate pair');
  const starts = [tally(), tally()];
  const total = tally(),
    scores: number[] = [];
  const stats = (player: 'candidate' | 'opponent') => {
    const all = rows.flatMap((r) => r.games.map((g) => g[player]));
    const sum = (key: keyof (typeof all)[number]) => all.reduce((n, s) => n + s[key], 0);
    return {
      reviews: sum('reviews'),
      policyChoices: sum('policyChoices'),
      changed: sum('changed'),
      accepted: sum('accepted'),
      newOrders: sum('newOrders'),
      arrived: sum('arrived'),
      scoring: sum('scoring'),
    };
  };
  let splits = 0;
  for (const r of rows) {
    assert.deepEqual(
      r.games.map((g) => g.side),
      [0, 1],
    );
    let score = 0;
    for (const g of r.games) {
      assert(
        Number.isSafeInteger(g.tick) && g.tick > 0 && g.reason && g.digest && g.orders && g.opponentOrders,
      );
      assert([0, 1, 2].includes(g.winner));
      for (const c of [g.candidate, g.opponent]) {
        assert(Object.values(c).every((n) => Number.isSafeInteger(n) && n >= 0));
        assert(c.reviews >= c.changed && c.accepted >= c.changed && c.accepted >= c.newOrders);
        assert(c.policyChoices <= c.reviews);
        assert(c.newOrders >= c.arrived && c.arrived >= c.scoring, 'Invalid assignment counts');
      }
      const result = g.winner === 2 ? 'draw' : g.winner === g.side ? 'win' : 'loss';
      total[result]++;
      starts[g.side][result]++;
      score += result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
    }
    if (score === 1 && r.games[0].winner !== 2) splits++;
    scores.push(score / 2);
  }
  return {
    id: rows[0].id,
    people: rows[0].people,
    pairs: rows.length,
    ...total,
    starts,
    sweeps: scores.filter((x) => x === 1).length,
    swept: scores.filter((x) => x === 0).length,
    splits,
    score: (total.win + total.draw / 2) / (2 * rows.length),
    interval95: interval95(scores),
    candidate: stats('candidate'),
    opponent: stats('opponent'),
  };
}

/** Resample whole seeds, including both controller seats. */
export function interval95(scores: number[]) {
  assert(scores.length);
  const rng = new SeededRng('pair-bootstrap-v1');
  const boots = Array.from({ length: 10000 }, () => {
    let n = 0;
    for (let j = 0; j < scores.length; j++) n += scores[rng.int(0, scores.length)];
    return n / scores.length;
  }).sort((a, b) => a - b);
  return [boots[249], boots[9749]];
}

function score(pair: PairResult) {
  return pair.games.reduce((sum, g) => sum + (g.side === g.winner ? 1 : g.winner === 2 ? 0.5 : 0), 0) / 2;
}
export function pairedDifference(target: PairResult[], control: PairResult[]) {
  assert(target.length && target.length === control.length, 'Expected two equal nonempty samples');
  for (const [i, pair] of target.entries()) {
    assert(
      pair.id === control[i].id && pair.seed === control[i].seed && pair.people === control[i].people,
      'Expected the same game and seed order',
    );
    assert.deepEqual(
      pair.games.map((g) => g.side),
      [0, 1],
    );
    assert.deepEqual(
      control[i].games.map((g) => g.side),
      [0, 1],
    );
  }
  const diff = target.map((r, i) => score(r) - score(control[i]));
  const changed = (field: 'orders' | 'winner') =>
    target.reduce(
      (sum, r, i) => sum + r.games.filter((g, j) => g[field] !== control[i].games[j][field]).length,
      0,
    );
  return {
    delta: diff.reduce((a, b) => a + b, 0) / diff.length,
    interval95: interval95(diff),
    ordersDiffer: changed('orders'),
    winnerDiffers: changed('winner'),
  };
}
