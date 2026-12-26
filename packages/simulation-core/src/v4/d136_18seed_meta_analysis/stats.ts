export const ELO_SCALE = 400 / Math.log(10);

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

/** Deterministic Mulberry32 PRNG for reproducible cluster bootstrap. */
export function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal CDF approximation (Abramowitz & Stegun 26.2.17). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

/** Exact two-sided binomial p-value for p0 = 0.5 using log-gamma stability. */
function logGamma(x: number): number {
  const coeffs = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.001208650973866179,
    -0.000005395239384953,
  ];
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < coeffs.length; j += 1) {
    y += 1;
    ser += coeffs[j]! / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function logBinomPmfHalf(k: number, n: number): number {
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) - n * Math.LN2;
}

export function exactBinomialPValueTwoSided(winsA: number, winsB: number): number {
  const n = winsA + winsB;
  if (n <= 0) return 1;
  const kObs = Math.min(winsA, winsB);
  let tail = 0;
  for (let k = 0; k <= kObs; k += 1) {
    tail += Math.exp(logBinomPmfHalf(k, n));
  }
  return Math.min(1, 2 * tail);
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const k = rhs.length;
  const A = matrix.map((row) => [...row]);
  const b = [...rhs];

  for (let col = 0; col < k; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < k; r += 1) {
      if (Math.abs(A[r]![col]!) > Math.abs(A[pivot]![col]!)) {
        pivot = r;
      }
    }
    const tmpRow = A[col]!;
    A[col] = A[pivot]!;
    A[pivot] = tmpRow;
    const tmpVal = b[col]!;
    b[col] = b[pivot]!;
    b[pivot] = tmpVal;

    const diag = A[col]![col]!;
    for (let r = col + 1; r < k; r += 1) {
      const factor = A[r]![col]! / diag;
      for (let c = col; c < k; c += 1) {
        A[r]![c] = A[r]![c]! - factor * A[col]![c]!;
      }
      b[r] = b[r]! - factor * b[col]!;
    }
  }

  const x = new Array<number>(k).fill(0);
  for (let r = k - 1; r >= 0; r -= 1) {
    let sum = b[r]!;
    for (let c = r + 1; c < k; c += 1) {
      sum -= A[r]![c]! * x[c]!;
    }
    x[r] = sum / A[r]![r]!;
  }
  return x;
}

export interface BtPairObservation {
  readonly a: string;
  readonly b: string;
  readonly winsA: number;
  readonly draws: number;
  readonly winsB: number;
}

/** Standard Bradley-Terry MLE centered at 1500 Elo using damped Newton-Raphson. */
export function fitBradleyTerryElo(
  players: readonly string[],
  pairs: readonly BtPairObservation[],
): Record<string, number> {
  const n = players.length;
  const idx = new Map<string, number>(players.map((p, i) => [p, i]));
  const theta = new Array<number>(n).fill(0);

  for (let iter = 0; iter < 250; iter += 1) {
    const grad = new Array<number>(n).fill(0);
    const info = Array.from({ length: n }, () => new Array<number>(n).fill(0));

    for (const pair of pairs) {
      const i = idx.get(pair.a);
      const j = idx.get(pair.b);
      if (i === undefined || j === undefined) continue;
      const m = pair.winsA + pair.draws + pair.winsB;
      if (m <= 0) continue;
      const s = pair.winsA + 0.5 * pair.draws;
      const p = sigmoid(theta[i]! - theta[j]!);
      const g = s - m * p;
      const h = m * p * (1 - p);

      grad[i] = grad[i]! + g;
      grad[j] = grad[j]! - g;
      info[i]![i] = info[i]![i]! + h;
      info[j]![j] = info[j]![j]! + h;
      info[i]![j] = info[i]![j]! - h;
      info[j]![i] = info[j]![i]! - h;
    }

    const k = n - 1;
    const A = Array.from({ length: k }, (_, r) =>
      Array.from({ length: k }, (_, c) => info[r + 1]![c + 1]! + (r === c ? 1e-8 : 0)),
    );
    const rhs = grad.slice(1);
    const delta = solveLinearSystem(A, rhs);

    let maxStep = 0;
    for (let i = 0; i < k; i += 1) {
      const step = Math.max(-2, Math.min(2, delta[i]!));
      theta[i + 1] = theta[i + 1]! + step;
      if (Math.abs(step) > maxStep) maxStep = Math.abs(step);
    }
    const mean = theta.reduce((acc, v) => acc + v, 0) / n;
    for (let i = 0; i < n; i += 1) theta[i] = theta[i]! - mean;
    if (maxStep < 1e-11) break;
  }

  const out: Record<string, number> = {};
  for (let i = 0; i < n; i += 1) {
    out[players[i]!] = 1500 + ELO_SCALE * theta[i]!;
  }
  return out;
}

export interface BtSeatTheaterBlock {
  readonly theater: string;
  readonly players: readonly string[];
  readonly matchesPerPair: number;
  readonly scoresByPlayer: Record<string, number>;
}

/**
 * Side-swapped Seat-Adjusted Bradley-Terry (BT-Seat) MLE.
 * Under a balanced round-robin where every pair (i, j) plays m/2 legs with i=seat0
 * and m/2 legs with j=seat0 in theater t with seat-0 log-odds gamma_t:
 *   E[score_i vs j | t] = (m/2) * (sigmoid(d + gamma_t) + sigmoid(d - gamma_t))
 * The observed per-player, per-theater total score is an exact sufficient statistic
 * for theta_i given gamma_t.
 */
export function fitBtSeatElo(
  players: readonly string[],
  blocks: readonly BtSeatTheaterBlock[],
  gammasByTheater: Record<string, number>,
): Record<string, number> {
  const n = players.length;
  const idx = new Map<string, number>(players.map((p, i) => [p, i]));
  const theta = new Array<number>(n).fill(0);
  const obsScore = new Array<number>(n).fill(0);

  for (const block of blocks) {
    for (const p of block.players) {
      const i = idx.get(p);
      if (i !== undefined) {
        obsScore[i] = obsScore[i]! + (block.scoresByPlayer[p] ?? 0);
      }
    }
  }

  for (let iter = 0; iter < 300; iter += 1) {
    const grad = [...obsScore];
    const info = Array.from({ length: n }, () => new Array<number>(n).fill(0));

    for (const block of blocks) {
      const gT = gammasByTheater[block.theater] ?? 0;
      const mpp = block.matchesPerPair;
      const dp = block.players;
      for (let a = 0; a < dp.length; a += 1) {
        for (let b = a + 1; b < dp.length; b += 1) {
          const i = idx.get(dp[a]!);
          const j = idx.get(dp[b]!);
          if (i === undefined || j === undefined) continue;
          const d = theta[i]! - theta[j]!;
          const p0 = sigmoid(d + gT);
          const p1 = sigmoid(d - gT);
          const expI = 0.5 * mpp * (p0 + p1);
          const h = 0.5 * mpp * (p0 * (1 - p0) + p1 * (1 - p1));

          grad[i] = grad[i]! - expI;
          grad[j] = grad[j]! - (mpp - expI);
          info[i]![i] = info[i]![i]! + h;
          info[j]![j] = info[j]![j]! + h;
          info[i]![j] = info[i]![j]! - h;
          info[j]![i] = info[j]![i]! - h;
        }
      }
    }

    const k = n - 1;
    const A = Array.from({ length: k }, (_, r) =>
      Array.from({ length: k }, (_, c) => info[r + 1]![c + 1]! + (r === c ? 1e-8 : 0)),
    );
    const delta = solveLinearSystem(A, grad.slice(1));

    let maxStep = 0;
    for (let i = 0; i < k; i += 1) {
      const step = Math.max(-2, Math.min(2, delta[i]!));
      theta[i + 1] = theta[i + 1]! + step;
      if (Math.abs(step) > maxStep) maxStep = Math.abs(step);
    }
    const mean = theta.reduce((acc, v) => acc + v, 0) / n;
    for (let i = 0; i < n; i += 1) theta[i] = theta[i]! - mean;
    if (maxStep < 1e-11) break;
  }

  const out: Record<string, number> = {};
  for (let i = 0; i < n; i += 1) {
    out[players[i]!] = 1500 + ELO_SCALE * theta[i]!;
  }
  return out;
}

export function percentile(sortedValues: readonly number[], q: number): number {
  if (sortedValues.length === 0) return 0;
  const pos = (sortedValues.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedValues[lo]!;
  const frac = pos - lo;
  return sortedValues[lo]! * (1 - frac) + sortedValues[hi]! * frac;
}

export function sampleSd(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const ss = values.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  return Math.sqrt(ss / (values.length - 1));
}
