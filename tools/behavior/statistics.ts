// No pooling of repeated seeds, alternate profiles or scripted controls.
// Wilson describes a single win fraction. The exact sign test uses only
// discordant, matched pairs. A draw counts as a non-win in both analyses.
export function median(values: number[]) {
  if (!values.length) return null;
  const v = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
export function wilson(wins: number, n: number) {
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(wins) || wins < 0 || wins > n)
    throw Error('Invalid binomial counts');
  const z = 1.959963984540054,
    z2 = z * z,
    p = wins / n,
    d = 1 + z2 / n;
  const c = (p + z2 / (2 * n)) / d,
    r = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / d;
  return [wins === 0 ? 0 : c - r, wins === n ? 1 : c + r];
}
export function exactSign(gains: number, losses: number) {
  if (![gains, losses].every((n) => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid sign counts');
  const n = gains + losses;
  let sum = 0,
    logp = -n * Math.LN2;
  for (let k = 0; k <= Math.min(gains, losses); k++) {
    sum += Math.exp(logp);
    logp += Math.log(n - k) - Math.log(k + 1);
  }
  return Math.min(1, 2 * sum);
}

export interface Outcome {
  seed: number;
  winner: number;
}
function unique<T extends Outcome>(rows: T[]) {
  if (!rows.length || rows.some((r) => !Number.isSafeInteger(r.seed) || ![-1, 0, 1, 2].includes(r.winner)))
    throw Error('Invalid outcomes');
  const index = new Map(rows.map((r) => [r.seed, r]));
  if (index.size !== rows.length) throw Error('Repeated seed within condition');
  return index;
}
export function tally(rows: Outcome[]) {
  const n = unique(rows).size;
  const count = (w: number) => rows.filter((r) => r.winner === w).length;
  const garrison = count(1);
  return {
    n,
    visitors: count(0),
    garrison,
    draws: count(2),
    timeouts: count(-1),
    rate: garrison / n,
    interval: wilson(garrison, n),
  };
}
export function paired<T extends Outcome>(treatment: T[], comparison: T[]) {
  const b = unique(comparison);
  if (b.size !== unique(treatment).size) throw Error('Unequal number of draws');
  let gains = 0,
    losses = 0,
    both = 0,
    neither = 0;
  for (const r of treatment) {
    const c = b.get(r.seed);
    if (!c) throw Error('Missing matching seed ' + r.seed);
    if (r.winner === 1) {
      if (c.winner === 1) both++;
      else gains++;
    } else if (c.winner === 1) losses++;
    else neither++;
  }
  return {
    n: b.size,
    both,
    neither,
    gains,
    losses,
    delta: (gains - losses) / b.size,
    p: exactSign(gains, losses),
  };
}
export function advantage(intact: Outcome[], open: Outcome[]) {
  const a = tally(intact),
    b = tally(open),
    test = paired(intact, open);
  const unresolved = Math.max((a.draws + a.timeouts) / a.n, (b.draws + b.timeouts) / b.n);
  const meets = a.rate >= 0.65 && test.delta >= 0.15 && a.interval[0] > 0.5 && test.p < 0.05;
  return {
    intact: a,
    open: b,
    paired: test,
    unresolved,
    decision: unresolved > 0.05 ? 'inconclusive' : meets ? 'supported' : 'not demonstrated',
  };
}
