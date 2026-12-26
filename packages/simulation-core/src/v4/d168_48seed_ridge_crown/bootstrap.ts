import { mulberry32 } from '../d113_attention_memory_v3/index.js';
import type {
  D168ClusterBootstrapSummary,
  D168ConfidenceInterval,
  D168MatchResult,
  D168SeedClusterRecord,
} from './types.js';

export function d168Round(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function d168EloFromScoreRate(scoreRate: number): number {
  const p = Math.min(0.999999, Math.max(0.000001, scoreRate));
  return 400 * Math.log10(p / (1 - p));
}

export function d168Wilson95(scoreRate: number, n: number): D168ConfidenceInterval {
  if (n <= 0) return { lower: 0, upper: 1 };
  const z = 1.959963984540054;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (scoreRate + z2 / (2 * n)) / denom;
  const halfWidth =
    (z * Math.sqrt((scoreRate * (1 - scoreRate)) / n + z2 / (4 * n * n))) / denom;
  return {
    lower: d168Round(Math.max(0, center - halfWidth), 6),
    upper: d168Round(Math.min(1, center + halfWidth), 6),
  };
}

function logGamma(x: number): number {
  const coeffs = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  }
  const z = x - 1;
  let a = 0.99999999999980993;
  for (let i = 0; i < coeffs.length; i += 1) {
    a += coeffs[i] / (z + i + 1);
  }
  const t = z + coeffs.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

function logBinomPmf(k: number, n: number, p: number): number {
  return (
    logGamma(n + 1) -
    logGamma(k + 1) -
    logGamma(n - k + 1) +
    k * Math.log(p) +
    (n - k) * Math.log(1 - p)
  );
}

export function d168ExactTwoSidedBinomialP(wins: number, losses: number): number {
  const n = wins + losses;
  if (n <= 0) return 1;
  const kMin = Math.min(wins, losses);
  let tail = 0;
  for (let k = 0; k <= kMin; k += 1) {
    tail += Math.exp(logBinomPmf(k, n, 0.5));
  }
  return d168Round(Math.min(1, 2 * tail), 6);
}

function percentileSorted(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function buildD168SeedClusters(
  matches: readonly D168MatchResult[],
): D168SeedClusterRecord[] {
  const bySeed = new Map<number, D168MatchResult[]>();
  for (const m of matches) {
    const list = bySeed.get(m.seed) ?? [];
    list.push(m);
    bySeed.set(m.seed, list);
  }

  const seeds = [...bySeed.keys()].sort((a, b) => a - b);
  return seeds.map((seed) => {
    const pair = (bySeed.get(seed) ?? []).slice().sort((a, b) => a.matchIndex - b.matchIndex);
    if (pair.length !== 2) {
      throw new Error(`Expected 2 matches for seed ${seed}, found ${pair.length}`);
    }
    let v4v3Wins = 0;
    let draws = 0;
    let v4Wins = 0;
    let seat0Wins = 0;
    let seat1Wins = 0;
    let marginSum = 0;
    for (const m of pair) {
      if (m.winnerCommander === 'theater_meta_router_v4_v3') v4v3Wins += 1;
      else if (m.winnerCommander === 'theater_meta_router_v4') v4Wins += 1;
      else draws += 1;

      if (m.winnerArmyId === 0) seat0Wins += 1;
      else if (m.winnerArmyId === 1) seat1Wins += 1;

      const marginV4V3MinusV4 =
        m.seat0 === 'theater_meta_router_v4_v3'
          ? m.scoreMarginSeat0MinusSeat1
          : -m.scoreMarginSeat0MinusSeat1;
      marginSum += marginV4V3MinusV4;
    }
    const n = pair.length;
    return {
      seed,
      seat0Commander: pair[0].seat0,
      seat1Commander: pair[0].seat1,
      v4v3Wins,
      draws,
      v4Wins,
      scoreRateV4V3: d168Round((v4v3Wins + 0.5 * draws) / n, 6),
      seat0Wins,
      seat1Wins,
      seat0Bias: d168Round((seat0Wins - seat1Wins) / n, 6),
      meanScoreMarginV4V3MinusV4: d168Round(marginSum / n, 6),
      matchIndices: [pair[0].matchIndex, pair[1].matchIndex],
    };
  });
}

export function computeD168ClusterBootstrap(
  clusters: readonly D168SeedClusterRecord[],
  replicates: number,
  rngSeed: number,
): D168ClusterBootstrapSummary {
  const n = clusters.length;
  if (n === 0) {
    throw new Error('Cannot compute D168 cluster bootstrap with 0 seed clusters');
  }
  const rng = mulberry32(rngSeed >>> 0);
  const scoreSamples = new Float64Array(replicates);
  const eloSamples = new Float64Array(replicates);
  const biasSamples = new Float64Array(replicates);

  let scoreSum = 0;
  let eloSum = 0;
  let biasSum = 0;

  for (let r = 0; r < replicates; r += 1) {
    let w = 0;
    let d = 0;
    let s0 = 0;
    let s1 = 0;
    let totalMatches = 0;
    for (let i = 0; i < n; i += 1) {
      const c = clusters[Math.floor(rng() * n)];
      w += c.v4v3Wins;
      d += c.draws;
      s0 += c.seat0Wins;
      s1 += c.seat1Wins;
      totalMatches += c.v4v3Wins + c.draws + c.v4Wins;
    }
    const sr = (w + 0.5 * d) / totalMatches;
    const elo = d168EloFromScoreRate(sr);
    const bias = (s0 - s1) / totalMatches;
    scoreSamples[r] = sr;
    eloSamples[r] = elo;
    biasSamples[r] = bias;
    scoreSum += sr;
    eloSum += elo;
    biasSum += bias;
  }

  const scoreSorted = Array.from(scoreSamples).sort((a, b) => a - b);
  const eloSorted = Array.from(eloSamples).sort((a, b) => a - b);
  const biasSorted = Array.from(biasSamples).sort((a, b) => a - b);

  return {
    method: 'pure_48_seed_cluster_bootstrap',
    replicates,
    rngSeed,
    clusterCount: n,
    matchesPerCluster: 2,
    hybridApproximationUsed: false,
    v4v3ScoreRateMean: d168Round(scoreSum / replicates, 6),
    v4v3ScoreRateCi95: {
      lower: d168Round(percentileSorted(scoreSorted, 0.025), 6),
      upper: d168Round(percentileSorted(scoreSorted, 0.975), 6),
    },
    eloDiffV4V3MinusV4Mean: d168Round(eloSum / replicates, 2),
    eloDiffV4V3MinusV4Ci95: {
      lower: d168Round(percentileSorted(eloSorted, 0.025), 2),
      upper: d168Round(percentileSorted(eloSorted, 0.975), 2),
    },
    seat0BiasMean: d168Round(biasSum / replicates, 6),
    seat0BiasCi95: {
      lower: d168Round(percentileSorted(biasSorted, 0.025), 6),
      upper: d168Round(percentileSorted(biasSorted, 0.975), 6),
    },
  };
}
