import { mulberry32 } from '../d113_attention_memory_v3/index.js';
import { exactTwoSidedBinomialP } from '../d130_router_v2_tournament/report.js';
import {
  round2,
  round4,
  round6,
  scoreRateToEloDiff,
  wilsonCi95,
} from '../d162_pure_24seed_cluster_bootstrap/bootstrap.js';
import type {
  D169Ci95,
  D169ClusterBootstrapResult,
  D169DeliveryId,
  D169H2HSummary,
  D169SeedClusterSummary,
} from './types.js';

export const D169_BOOTSTRAP_RNG_SEED = 238_999_001;
export const D169_DEFAULT_BOOTSTRAP_REPLICATES = 10_000;

export function computeH2HSummary(params: {
  label: string;
  commanderA: string;
  commanderB: string;
  winsA: number;
  draws: number;
  winsB: number;
  anchorToRules1500?: boolean;
}): D169H2HSummary {
  const { label, commanderA, commanderB, winsA, draws, winsB, anchorToRules1500 } = params;
  const games = winsA + draws + winsB;
  const scorePoints = winsA + 0.5 * draws;
  const scoreRateA = games > 0 ? scorePoints / games : 0.5;
  const decisive = winsA + winsB;
  const decisiveWinRateA = decisive > 0 ? winsA / decisive : 0.5;
  const eloDiffAminusB = round2(scoreRateToEloDiff(scoreRateA));
  return {
    label,
    commanderA,
    commanderB,
    games,
    winsA,
    draws,
    winsB,
    scoreRateA: round6(scoreRateA),
    decisiveWinRateA: round6(decisiveWinRateA),
    wilson95ScoreRateA: wilsonCi95(scorePoints, games),
    exactBinomialP: round6(exactTwoSidedBinomialP(winsA, winsB)),
    eloDiffAminusB,
    eloRulesAnchored: anchorToRules1500 ? round2(1500 + eloDiffAminusB) : null,
  };
}

function summarizeCi95(values: Float64Array, rounder: (v: number) => number): D169Ci95 {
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
    return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
  };
  return {
    lower: rounder(quantile(0.025)),
    upper: rounder(quantile(0.975)),
    mean: rounder(mean),
    std: rounder(std),
  };
}

export function runSeedClusterBootstrap(params: {
  method: string;
  sourceDeliveries: D169DeliveryId[];
  seedClusters: D169SeedClusterSummary[];
  replicates?: number;
  rngSeed?: number;
  anchorToRules1500?: boolean;
}): D169ClusterBootstrapResult {
  const replicates = params.replicates ?? D169_DEFAULT_BOOTSTRAP_REPLICATES;
  const rngSeed = params.rngSeed ?? D169_BOOTSTRAP_RNG_SEED;
  const clusters = [...params.seedClusters].sort((a, b) => a.seed - b.seed);
  const k = clusters.length;
  const rng = mulberry32(rngSeed);

  const scoreDist = new Float64Array(replicates);
  const eloDist = new Float64Array(replicates);
  const anchoredDist = params.anchorToRules1500 ? new Float64Array(replicates) : null;
  const seatBiasDist = new Float64Array(replicates);

  for (let r = 0; r < replicates; r += 1) {
    let totalGames = 0;
    let totalPoints = 0;
    let seat0W = 0;
    let seat1W = 0;
    for (let i = 0; i < k; i += 1) {
      const idx = Math.floor(rng() * k);
      const c = clusters[idx];
      totalGames += c.games;
      totalPoints += c.winsA + 0.5 * c.draws;
      seat0W += c.seat0Wins;
      seat1W += c.seat1Wins;
    }
    const sr = totalGames > 0 ? totalPoints / totalGames : 0.5;
    const elo = scoreRateToEloDiff(sr);
    scoreDist[r] = sr;
    eloDist[r] = elo;
    if (anchoredDist) anchoredDist[r] = 1500 + elo;
    const decisiveSeat = seat0W + seat1W;
    seatBiasDist[r] = decisiveSeat > 0 ? (seat0W - seat1W) / totalGames : 0;
  }

  let totalMatches = 0;
  for (const c of clusters) totalMatches += c.games;

  return {
    method: params.method,
    hybridApproximationUsed: false,
    sourceDeliveries: params.sourceDeliveries,
    clusterCount: k,
    totalMatches,
    replicates,
    rngSeed,
    scoreRateACi95: summarizeCi95(scoreDist, round4),
    eloDiffAminusBCi95: summarizeCi95(eloDist, round2),
    eloRulesAnchoredCi95: anchoredDist ? summarizeCi95(anchoredDist, round2) : null,
    seat0BiasCi95: summarizeCi95(seatBiasDist, round4),
    seedClusters: clusters,
  };
}
