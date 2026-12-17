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
      assert([0, 1, 2].includes(g.winner));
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
