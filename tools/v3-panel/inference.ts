import assert from 'node:assert/strict';

/** Treat a draw or missing finish as a non-win in the all-starts rate.
 * Keep both counts alongside it. Paired differences use paired outcomes. */
export type Winner = 0 | 1 | 2 | null;
export const round = (n: number) => Math.round(n * 1e6) / 1e6;
export function median(samples: number[]) {
  if (!samples.length) return null;
  const x = samples.slice().sort((a, b) => a - b);
  return (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2;
}
export function wilson(wins: number, n: number) {
  assert(Number.isSafeInteger(n) && n > 0 && Number.isSafeInteger(wins) && wins >= 0 && wins <= n);
  const z = 1.959963984540054,
    q = z * z,
    den = n + q;
  const mid = (wins + q / 2) / den,
    span = (z * Math.sqrt(wins * (1 - wins / n) + q / 4)) / den;
  return [round(Math.max(0, mid - span)), round(Math.min(1, mid + span))];
}
export function sign(twoA: number, twoB: number) {
  const n = twoA + twoB;
  assert(Number.isInteger(twoA) && Number.isInteger(twoB) && Math.min(twoA, twoB) >= 0 && n <= 512);
  let cell = 2 ** -n,
    tail = cell;
  for (let i = 1; i <= Math.min(twoA, twoB); i++) {
    cell *= (n - i + 1) / i;
    tail += cell;
  }
  return Math.min(1, tail * 2);
}
export function outcomes(xs: Winner[]) {
  const count = (k: Winner) => xs.filter((x) => x === k).length;
  const n = xs.length,
    holds = count(1),
    draws = count(2),
    missing = count(null);
  return {
    n,
    holds,
    visitors: count(0),
    draws,
    missing,
    rate: round(holds / n),
    wilson95: wilson(holds, n),
    unresolved: (draws + missing) / n,
  };
}
export function paired(contest: Winner[], open: Winner[]) {
  assert(contest.length === open.length && contest.length);
  const a = outcomes(contest),
    b = outcomes(open);
  let contestOnly = 0,
    openOnly = 0,
    both = 0;
  for (let i = 0; i < a.n; i++) {
    if (contest[i] === 1) {
      if (open[i] === 1) both++;
      else contestOnly++;
    } else if (open[i] === 1) openOnly++;
  }
  const exact = sign(contestOnly, openOnly);
  const gain = (contestOnly - openOnly) / a.n;
  const substantial = a.rate >= 0.65 && a.wilson95[0] > 0.5 && gain >= 0.15 && exact < 0.05;
  const determination =
    Math.max(a.unresolved, b.unresolved) > 0.05 ? 'inconclusive' : substantial ? 'meets' : 'misses';
  return {
    contest: a,
    open: b,
    contestOnly,
    openOnly,
    both,
    neither: a.n - both - contestOnly - openOnly,
    difference: round(gain),
    exact,
    determination,
  };
}
