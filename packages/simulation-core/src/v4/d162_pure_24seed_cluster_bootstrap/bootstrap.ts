import { mulberry32 } from '../d113_attention_memory_v3/index.js';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import {
  D162_BOOTSTRAP_SEED,
  D162_DEFAULT_BOOTSTRAP_REPLICATES,
} from './seeds.js';
import type {
  D162Ci95,
  D162ClusterBootstrapResult,
  D162MatchResult,
  D162SeedClusterSummary,
} from './types.js';

export function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

export function round6(v: number): number {
  return Math.round(v * 1_000_000) / 1_000_000;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Convert head-to-head score rate `p` in (0, 1) to logistic Elo difference vs opponent.
 * Clamps `p` strictly inside [1e-6, 1 - 1e-6] to avoid infinities in degenerate bootstrap draws.
 */
export function scoreRateToEloDiff(scoreRate: number): number {
  const eps = 1e-6;
  const p = Math.min(1 - eps, Math.max(eps, scoreRate));
  return 400 * Math.log10(p / (1 - p));
}

/**
 * Wilson 95% score confidence interval (z = 1.959963984540054) for proportion k / n.
 */
export function wilsonCi95(successes: number, total: number): [number, number] {
  if (total <= 0) return [0, 0];
  const z = 1.959963984540054;
  const z2 = z * z;
  const p = successes / total;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return [round4(Math.max(0, center - half)), round4(Math.min(1, center + half))];
}

function summarizeDistribution(values: Float64Array, rounder: (v: number) => number): D162Ci95 {
  const n = values.length;
  if (n === 0) return { lower: 0, upper: 0, mean: 0, std: 0 };
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += values[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i += 1) {
    const d = values[i] - mean;
    sq += d * d;
  }
  const std = Math.sqrt(sq / Math.max(1, n - 1));
  const sorted = Float64Array.from(values).sort();
  const quantile = (q: number): number => {
    const pos = q * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(n - 1, lo + 1);
    const frac = pos - lo;
    return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
  };
  return {
    lower: rounder(quantile(0.025)),
    upper: rounder(quantile(0.975)),
    mean: rounder(mean),
    std: rounder(std),
  };
}

export function buildSeedClusterSummaries(
  matches: readonly D162MatchResult[],
): D162SeedClusterSummary[] {
  const map = new Map<number, D162MatchResult[]>();
  for (const m of matches) {
    const arr = map.get(m.seed);
    if (arr) arr.push(m);
    else map.set(m.seed, [m]);
  }
  const seeds = [...map.keys()].sort((a, b) => a - b);
  return seeds.map((seed) => {
    const group = map.get(seed)!;
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let seat0Wins = 0;
    let seat1Wins = 0;
    let marginSum = 0;
    const byArena = {
      v4_true_symmetric_crossing: {
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        seat0Wins: 0,
        seat1Wins: 0,
      },
      v4_true_symmetric_ridge: {
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        seat0Wins: 0,
        seat1Wins: 0,
      },
      v4_true_symmetric_supply: {
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        seat0Wins: 0,
        seat1Wins: 0,
      },
    } as D162SeedClusterSummary['byArena'];

    for (const m of group) {
      const a = byArena[m.arena];
      a.games += 1;
      if (m.routerV4Outcome === 'win') {
        wins += 1;
        a.wins += 1;
      } else if (m.routerV4Outcome === 'draw') {
        draws += 1;
        a.draws += 1;
      } else {
        losses += 1;
        a.losses += 1;
      }
      if (m.winnerSide === 0) {
        seat0Wins += 1;
        a.seat0Wins += 1;
      } else if (m.winnerSide === 1) {
        seat1Wins += 1;
        a.seat1Wins += 1;
      }
      marginSum += m.routerV4Margin;
    }

    const games = group.length;
    return {
      seed,
      games,
      wins,
      draws,
      losses,
      scoreRate: games > 0 ? round6((wins + 0.5 * draws) / games) : 0,
      seat0Wins,
      seat1Wins,
      seat0Bias: games > 0 ? round4((seat0Wins - seat1Wins) / games) : 0,
      meanRouterV4Margin: games > 0 ? round6(marginSum / games) : 0,
      byArena,
    };
  });
}

/**
 * Pure per-seed cluster bootstrap over ALL 24 seed clusters.
 * ZERO hybrid approximation: every resample draws `k` complete seed clusters
 * with replacement from the actual per-seed match summaries.
 */
export function runPureSeedClusterBootstrap(
  clusters: readonly D162SeedClusterSummary[],
  options?: {
    replicates?: number;
    rngSeed?: number;
  },
): D162ClusterBootstrapResult {
  const k = clusters.length;
  if (k === 0) {
    throw new Error('Cannot run cluster bootstrap with 0 seed clusters');
  }
  const replicates = options?.replicates ?? D162_DEFAULT_BOOTSTRAP_REPLICATES;
  const rngSeed = options?.rngSeed ?? D162_BOOTSTRAP_SEED;
  const rng = mulberry32(rngSeed >>> 0);

  const overallWr = new Float64Array(replicates);
  const overallEloDiff = new Float64Array(replicates);
  const overallRulesElo = new Float64Array(replicates);
  const overallBias = new Float64Array(replicates);

  const arenaWr: Record<D142TrueSymmetricArenaId, Float64Array> = {
    v4_true_symmetric_crossing: new Float64Array(replicates),
    v4_true_symmetric_ridge: new Float64Array(replicates),
    v4_true_symmetric_supply: new Float64Array(replicates),
  };
  const arenaEloDiff: Record<D142TrueSymmetricArenaId, Float64Array> = {
    v4_true_symmetric_crossing: new Float64Array(replicates),
    v4_true_symmetric_ridge: new Float64Array(replicates),
    v4_true_symmetric_supply: new Float64Array(replicates),
  };
  const arenaBias: Record<D142TrueSymmetricArenaId, Float64Array> = {
    v4_true_symmetric_crossing: new Float64Array(replicates),
    v4_true_symmetric_ridge: new Float64Array(replicates),
    v4_true_symmetric_supply: new Float64Array(replicates),
  };

  for (let r = 0; r < replicates; r += 1) {
    let gAll = 0;
    let wAll = 0;
    let dAll = 0;
    let s0All = 0;
    let s1All = 0;

    let gC = 0, wC = 0, dC = 0, s0C = 0, s1C = 0;
    let gR = 0, wR = 0, dR = 0, s0R = 0, s1R = 0;
    let gS = 0, wS = 0, dS = 0, s0S = 0, s1S = 0;

    for (let i = 0; i < k; i += 1) {
      const c = clusters[Math.floor(rng() * k)];
      gAll += c.games;
      wAll += c.wins;
      dAll += c.draws;
      s0All += c.seat0Wins;
      s1All += c.seat1Wins;

      const ac = c.byArena.v4_true_symmetric_crossing;
      gC += ac.games; wC += ac.wins; dC += ac.draws; s0C += ac.seat0Wins; s1C += ac.seat1Wins;
      const ar = c.byArena.v4_true_symmetric_ridge;
      gR += ar.games; wR += ar.wins; dR += ar.draws; s0R += ar.seat0Wins; s1R += ar.seat1Wins;
      const as = c.byArena.v4_true_symmetric_supply;
      gS += as.games; wS += as.wins; dS += as.draws; s0S += as.seat0Wins; s1S += as.seat1Wins;
    }

    const pAll = (wAll + 0.5 * dAll) / gAll;
    const eloAll = scoreRateToEloDiff(pAll);
    overallWr[r] = pAll;
    overallEloDiff[r] = eloAll;
    overallRulesElo[r] = 1500 + eloAll;
    overallBias[r] = (s0All - s1All) / gAll;

    const pC = (wC + 0.5 * dC) / gC;
    arenaWr.v4_true_symmetric_crossing[r] = pC;
    arenaEloDiff.v4_true_symmetric_crossing[r] = scoreRateToEloDiff(pC);
    arenaBias.v4_true_symmetric_crossing[r] = (s0C - s1C) / gC;

    const pR = (wR + 0.5 * dR) / gR;
    arenaWr.v4_true_symmetric_ridge[r] = pR;
    arenaEloDiff.v4_true_symmetric_ridge[r] = scoreRateToEloDiff(pR);
    arenaBias.v4_true_symmetric_ridge[r] = (s0R - s1R) / gR;

    const pS = (wS + 0.5 * dS) / gS;
    arenaWr.v4_true_symmetric_supply[r] = pS;
    arenaEloDiff.v4_true_symmetric_supply[r] = scoreRateToEloDiff(pS);
    arenaBias.v4_true_symmetric_supply[r] = (s0S - s1S) / gS;
  }

  const byArena = {} as D162ClusterBootstrapResult['byArena'];
  for (const arena of D142_TRUE_SYMMETRIC_ARENAS) {
    byArena[arena] = {
      winRateCi95: summarizeDistribution(arenaWr[arena], round4),
      eloDiffCi95: summarizeDistribution(arenaEloDiff[arena], round2),
      seat0BiasCi95: summarizeDistribution(arenaBias[arena], round4),
    };
  }

  return {
    method: 'pure_24_seed_cluster_bootstrap',
    hybridApproximationUsed: false,
    clusterCount: k,
    replicates,
    rngSeed,
    overallWinRateCi95: summarizeDistribution(overallWr, round4),
    overallEloDiffCi95: summarizeDistribution(overallEloDiff, round2),
    overallRules1500EloCi95: summarizeDistribution(overallRulesElo, round2),
    overallSeat0BiasCi95: summarizeDistribution(overallBias, round4),
    byArena,
  };
}
