/** Screening guides development. A checkpoint's score here is never an
 * estimate of its performance on the locked test sample. */
import assert from 'node:assert/strict';
import { difference, readRows, summarize } from './results.js';
import type { Row } from './bench.js';

export const screen = [
  { id: 'v3_district', opening: 'release', pairs: 8, weight: 45 },
  { id: 'v3_district', opening: 'free', pairs: 5, weight: 15 },
  { id: 'neon_salt_plain_standard', opening: 'free', pairs: 20, weight: 8 },
  { id: 'neon_four_bells_standard', opening: 'free', pairs: 20, weight: 8 },
  { id: 'v3_court', opening: 'free', pairs: 12, weight: 8 },
  { id: 'neon_league_games', opening: 'free', pairs: 12, weight: 8 },
  { id: 'neon_long_orchard_clearing', opening: 'free', pairs: 12, weight: 8 },
] as const;
type Series = Map<string, Row[]>;
export function rank(trials: Map<string, Series>, reference: string, first = 16500000, scale = 1) {
  const control = trials.get(reference);
  assert(control);
  const records = Array.from(trials, ([name, groups]) => {
    assert.equal(groups.size, screen.length);
    let score = 0;
    const hashes = new Set<string | null>();
    const boards = screen.map(({ id, opening, pairs, weight }) => {
      const key = id + '/' + opening,
        rows = groups.get(key),
        before = control.get(key);
      assert(rows && before && rows.length === pairs * scale);
      const s = summarize(rows);
      assert(s.first === first && s.first + s.pairs < 20000000 && s.opponent === 'fair');
      hashes.add(s.weights);
      const d = difference(rows, before);
      score += (s.score * weight) / 100;
      return {
        id,
        opening,
        pairs: s.pairs,
        wins: s.wins,
        draws: s.draws,
        losses: s.losses,
        margin: s.margin,
        score: s.score,
        interval95: s.interval95,
        comparedToReference: d,
      };
    });
    assert.equal(hashes.size, 1);
    return { name, weights: [...hashes][0], score, boards };
  });
  return records.sort(
    (a, b) =>
      b.score - a.score ||
      b.boards[0].score - a.boards[0].score ||
      (b.boards[0].margin ?? 0) - (a.boards[0].margin ?? 0) ||
      a.name.localeCompare(b.name, 'en', { numeric: true }),
  );
}

export function collect(args: string[]) {
  const trials = new Map<string, Series>();
  for (const arg of args) {
    const [name, path] = arg.split('=');
    assert(name && path && !trials.has(name), 'Expected a unique alias=file for each trial');
    trials.set(name, readRows(path));
  }
  return trials;
}
