import type { CommanderId, EloCi95, MatchOutcome } from './types.js';

/** Deterministic mulberry32 PRNG for reproducible bootstrap resampling. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic 64-bit FNV-1a hex digest (16 lowercase hex chars). */
export function fnv1a64Hex(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

export function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Iterative Bradley-Terry MLE (Minorization-Maximization) returning Elo ratings
 * centered around a mean of 1500.
 */
export function computeBradleyTerryElo(
  commanders: CommanderId[],
  outcomes: MatchOutcome[],
  maxIterations = 500,
  tolerance = 1e-10,
): Record<CommanderId, number> {
  const n = commanders.length;
  const indexOf = new Map<CommanderId, number>();
  commanders.forEach((c, i) => indexOf.set(c, i));

  const wins = Array.from({ length: n }, () => 0);
  const pairGames = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));

  for (const m of outcomes) {
    const i = indexOf.get(m.a);
    const j = indexOf.get(m.b);
    if (i === undefined || j === undefined || i === j) continue;
    wins[i] += m.scoreA;
    wins[j] += 1 - m.scoreA;
    pairGames[i][j] += 1;
    pairGames[j][i] += 1;
  }

  let strengths = Array.from({ length: n }, () => 1.0);
  const smallReg = 1e-6;

  for (let iter = 0; iter < maxIterations; iter++) {
    const next = Array.from({ length: n }, () => 0);
    for (let i = 0; i < n; i++) {
      let denom = 0;
      for (let j = 0; j < n; j++) {
        if (i === j || pairGames[i][j] === 0) continue;
        denom += pairGames[i][j] / (strengths[i] + strengths[j]);
      }
      next[i] = (wins[i] + smallReg) / Math.max(denom, smallReg);
    }

    // Geometric mean normalization to 1.0
    const logMean = next.reduce((acc, s) => acc + Math.log(s), 0) / n;
    const scale = Math.exp(logMean);
    let maxDiff = 0;
    for (let i = 0; i < n; i++) {
      next[i] /= scale;
      maxDiff = Math.max(maxDiff, Math.abs(next[i] - strengths[i]));
    }
    strengths = next;
    if (maxDiff < tolerance) break;
  }

  const out = {} as Record<CommanderId, number>;
  const scaleElo = 400 / Math.LN10;
  for (let i = 0; i < n; i++) {
    out[commanders[i]] = roundTo(1500 + scaleElo * Math.log(strengths[i]), 2);
  }
  return out;
}

/**
 * Deterministic pair-stratified bootstrap 95% confidence intervals for Bradley-Terry MLE Elo.
 * Resamples with replacement within each unordered commander pair to preserve tournament balance.
 */
export function computePairBootstrapEloCi95(
  commanders: CommanderId[],
  outcomes: MatchOutcome[],
  bootstrapSeed: number,
  resamples = 1000,
): Record<CommanderId, EloCi95> {
  const rng = mulberry32(bootstrapSeed);

  // Group outcomes by canonical unordered pair key
  const pairBuckets = new Map<string, MatchOutcome[]>();
  for (const m of outcomes) {
    const key = m.a < m.b ? `${m.a}|${m.b}` : `${m.b}|${m.a}`;
    const list = pairBuckets.get(key) ?? [];
    list.push(m);
    pairBuckets.set(key, list);
  }
  const bucketKeys = Array.from(pairBuckets.keys()).sort();
  const buckets = bucketKeys.map((k) => pairBuckets.get(k)!);

  const samples = new Map<CommanderId, number[]>();
  for (const c of commanders) samples.set(c, []);

  for (let r = 0; r < resamples; r++) {
    const draw: MatchOutcome[] = [];
    for (const bucket of buckets) {
      const len = bucket.length;
      for (let i = 0; i < len; i++) {
        draw.push(bucket[Math.floor(rng() * len)]);
      }
    }
    const elo = computeBradleyTerryElo(commanders, draw, 120, 1e-6);
    for (const c of commanders) {
      samples.get(c)!.push(elo[c]);
    }
  }

  const out = {} as Record<CommanderId, EloCi95>;
  for (const c of commanders) {
    const arr = samples.get(c)!.sort((x, y) => x - y);
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const variance =
      arr.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / Math.max(1, arr.length - 1);
    const lowIdx = Math.floor(0.025 * (arr.length - 1));
    const highIdx = Math.ceil(0.975 * (arr.length - 1));
    out[c] = {
      low: roundTo(arr[lowIdx], 2),
      high: roundTo(arr[highIdx], 2),
      stdErr: roundTo(Math.sqrt(variance), 2),
      resamples,
      confidenceLevel: 0.95,
    };
  }
  return out;
}

/** Log-gamma approximation isn't needed for small n; compute exact binomial PMF in log space. */
function logFactorial(n: number): number {
  let sum = 0;
  for (let i = 2; i <= n; i++) sum += Math.log(i);
  return sum;
}

/**
 * Exact two-sided binomial p-value for H0: p = 0.5 given `wins` successes out of `n = wins + losses`
 * decisive matches (draws excluded, standard sign test).
 */
export function exactBinomialPValueTwoSided(wins: number, losses: number): number {
  const n = wins + losses;
  if (n === 0) return 1;
  const k = Math.min(wins, losses);
  const logHalfN = n * Math.log(0.5);
  const logFactN = logFactorial(n);
  let tail = 0;
  for (let i = 0; i <= k; i++) {
    const logP = logFactN - logFactorial(i) - logFactorial(n - i) + logHalfN;
    tail += Math.exp(logP);
  }
  return roundTo(Math.min(1, 2 * tail), 6);
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function populationVariance(values: number[]): number {
  if (values.length === 0) return 0;
  const m = mean(values);
  return values.reduce((acc, v) => acc + (v - m) * (v - m), 0) / values.length;
}
