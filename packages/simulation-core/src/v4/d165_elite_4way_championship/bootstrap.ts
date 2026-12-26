import { mulberry32 } from '../d113_attention_memory_v3/index.js';
import { exactTwoSidedBinomialP } from '../d130_router_v2_tournament/report.js';
import { D142_TRUE_SYMMETRIC_ARENAS } from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import { D165_BOOTSTRAP_SEED, D165_DEFAULT_BOOTSTRAP_REPLICATES } from './seeds.js';
import type {
  D165Ci95,
  D165ClusterBootstrapResult,
  D165CommanderId,
  D165MatchResult,
} from './types.js';

export function d165Round(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function d165EloFromScoreRate(scoreRate: number): number {
  const clamped = Math.min(1 - 1e-4, Math.max(1e-4, scoreRate));
  return 400 * Math.log10(clamped / (1 - clamped));
}

export function d165Wilson95(scoreRate: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  const z = 1.959963984540054;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (scoreRate + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((scoreRate * (1 - scoreRate) + z2 / (4 * n)) / n)) / denom;
  return [
    d165Round(Math.max(0, center - margin), 4),
    d165Round(Math.min(1, center + margin), 4),
  ];
}

export function d165ExactTwoSidedBinomialP(wins: number, losses: number): number {
  return exactTwoSidedBinomialP(wins, losses);
}

export function d165Ci95FromSamples(samples: Float64Array, digits = 4): D165Ci95 {
  const n = samples.length;
  if (n === 0) return { lower: 0, upper: 0, mean: 0, std: 0 };
  const sorted = Float64Array.from(samples).sort();
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += samples[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i += 1) {
    const d = samples[i] - mean;
    sq += d * d;
  }
  const std = Math.sqrt(sq / n);
  const loIdx = Math.max(0, Math.min(n - 1, Math.floor(0.025 * (n - 1))));
  const hiIdx = Math.max(0, Math.min(n - 1, Math.ceil(0.975 * (n - 1))));
  return {
    lower: d165Round(sorted[loIdx], digits),
    upper: d165Round(sorted[hiIdx], digits),
    mean: d165Round(mean, digits),
    std: d165Round(std, digits),
  };
}

/**
 * Dual-anchored Bradley-Terry Elo solver for a small k×k win/total matrix.
 * Smoothing matches D158 (`0.05`).
 */
export function solveBradleyTerryDualAnchored(
  wins: Float64Array,
  totals: Float64Array,
  k: number,
  anchorIdx: number,
): { rulesAnchored: Float64Array; meanAnchored: Float64Array } {
  const strength = new Float64Array(k).fill(1.0);
  const smoothing = 0.05;
  for (let iter = 0; iter < 400; iter += 1) {
    let maxDelta = 0;
    for (let i = 0; i < k; i += 1) {
      let wi = smoothing * (k - 1) * 0.5;
      let denom = 0;
      const rowOff = i * k;
      for (let j = 0; j < k; j += 1) {
        if (i === j) continue;
        const n = totals[rowOff + j];
        wi += wins[rowOff + j];
        denom += (n + smoothing) / (strength[i] + strength[j]);
      }
      const next = denom > 0 ? wi / denom : 1.0;
      const rel = Math.abs(next - strength[i]) / Math.max(1e-9, strength[i]);
      if (rel > maxDelta) maxDelta = rel;
      strength[i] = next;
    }
    if (maxDelta < 1e-8) break;
  }

  const logS = new Float64Array(k);
  let meanLog = 0;
  for (let i = 0; i < k; i += 1) {
    logS[i] = Math.log(Math.max(1e-12, strength[i]));
    meanLog += logS[i];
  }
  meanLog /= Math.max(1, k);
  const anchorLog = logS[anchorIdx] ?? 0;
  const scale = 400 / Math.log(10);

  const rulesAnchored = new Float64Array(k);
  const meanAnchored = new Float64Array(k);
  for (let i = 0; i < k; i += 1) {
    rulesAnchored[i] = 1500 + scale * (logS[i] - anchorLog);
    meanAnchored[i] = 1500 + scale * (logS[i] - meanLog);
  }
  return { rulesAnchored, meanAnchored };
}

export function h2hKey(a: D165CommanderId, b: D165CommanderId): string {
  return `${a}__vs__${b}`;
}

export function computeD165ClusterBootstrap(options: {
  commanders: readonly D165CommanderId[];
  matches: readonly D165MatchResult[];
  anchorCommander?: D165CommanderId;
  replicates?: number;
  rngSeed?: number;
}): D165ClusterBootstrapResult {
  const { commanders, matches } = options;
  const anchorCommander = options.anchorCommander ?? 'rules_baseline';
  const replicates = options.replicates ?? D165_DEFAULT_BOOTSTRAP_REPLICATES;
  const rngSeed = options.rngSeed ?? D165_BOOTSTRAP_SEED;
  const arenas = D142_TRUE_SYMMETRIC_ARENAS;
  const k = commanders.length;
  const aCount = arenas.length;

  const cmdIdx = new Map<D165CommanderId, number>();
  commanders.forEach((c, i) => cmdIdx.set(c, i));
  const arenaIdx = new Map<D142TrueSymmetricArenaId, number>();
  arenas.forEach((a, i) => arenaIdx.set(a, i));
  const anchorIdx = cmdIdx.get(anchorCommander) ?? 0;

  const seedSet = new Set<number>();
  for (const m of matches) seedSet.add(m.seed);
  const seeds = Array.from(seedSet).sort((x, y) => x - y);
  const cCount = seeds.length;
  const seedToIdx = new Map<number, number>();
  seeds.forEach((s, i) => seedToIdx.set(s, i));

  // Pre-aggregate per-seed-cluster stats for fast resampling
  const clusterWinsMatrix = Array.from({ length: cCount }, () => new Float64Array(k * k));
  const clusterTotalsMatrix = Array.from({ length: cCount }, () => new Float64Array(k * k));
  const clusterCmdPoints = Array.from({ length: cCount }, () => new Float64Array(k));
  const clusterCmdGames = Array.from({ length: cCount }, () => new Float64Array(k));
  const clusterArenaCmdPoints = Array.from({ length: cCount }, () => new Float64Array(aCount * k));
  const clusterArenaCmdGames = Array.from({ length: cCount }, () => new Float64Array(aCount * k));
  const clusterSeat0Diff = new Float64Array(cCount);
  const clusterSeatGames = new Float64Array(cCount);
  const clusterArenaSeat0Diff = Array.from({ length: cCount }, () => new Float64Array(aCount));
  const clusterArenaSeatGames = Array.from({ length: cCount }, () => new Float64Array(aCount));

  for (const m of matches) {
    const si = seedToIdx.get(m.seed)!;
    const ai = arenaIdx.get(m.arena)!;
    const i0 = cmdIdx.get(m.seat0)!;
    const i1 = cmdIdx.get(m.seat1)!;
    const p0 = m.winnerArmyId === 0 ? 1 : m.winnerArmyId === -1 ? 0.5 : 0;
    const p1 = 1 - p0;

    clusterWinsMatrix[si][i0 * k + i1] += p0;
    clusterWinsMatrix[si][i1 * k + i0] += p1;
    clusterTotalsMatrix[si][i0 * k + i1] += 1;
    clusterTotalsMatrix[si][i1 * k + i0] += 1;

    clusterCmdPoints[si][i0] += p0;
    clusterCmdPoints[si][i1] += p1;
    clusterCmdGames[si][i0] += 1;
    clusterCmdGames[si][i1] += 1;

    clusterArenaCmdPoints[si][ai * k + i0] += p0;
    clusterArenaCmdPoints[si][ai * k + i1] += p1;
    clusterArenaCmdGames[si][ai * k + i0] += 1;
    clusterArenaCmdGames[si][ai * k + i1] += 1;

    const sDiff = m.winnerArmyId === 0 ? 1 : m.winnerArmyId === 1 ? -1 : 0;
    clusterSeat0Diff[si] += sDiff;
    clusterSeatGames[si] += 1;
    clusterArenaSeat0Diff[si][ai] += sDiff;
    clusterArenaSeatGames[si][ai] += 1;
  }

  // Output sample arrays
  const overallSeat0BiasSamples = new Float64Array(replicates);
  const arenaSeat0BiasSamples = arenas.map(() => new Float64Array(replicates));
  const cmdWrSamples = commanders.map(() => new Float64Array(replicates));
  const cmdRulesEloSamples = commanders.map(() => new Float64Array(replicates));
  const cmdMeanEloSamples = commanders.map(() => new Float64Array(replicates));
  const arenaCmdWrSamples = Array.from({ length: aCount }, () =>
    commanders.map(() => new Float64Array(replicates)),
  );

  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) pairs.push([i, j]);
  }
  const h2hWrSamples = pairs.map(() => new Float64Array(replicates));
  const h2hEloSamples = pairs.map(() => new Float64Array(replicates));

  // Scratch accumulators
  const aggWins = new Float64Array(k * k);
  const aggTotals = new Float64Array(k * k);
  const aggCmdPts = new Float64Array(k);
  const aggCmdGms = new Float64Array(k);
  const aggArenaCmdPts = new Float64Array(aCount * k);
  const aggArenaCmdGms = new Float64Array(aCount * k);
  const aggArenaSeatDiff = new Float64Array(aCount);
  const aggArenaSeatGms = new Float64Array(aCount);

  const rng = mulberry32(rngSeed >>> 0);
  for (let r = 0; r < replicates; r += 1) {
    aggWins.fill(0);
    aggTotals.fill(0);
    aggCmdPts.fill(0);
    aggCmdGms.fill(0);
    aggArenaCmdPts.fill(0);
    aggArenaCmdGms.fill(0);
    aggArenaSeatDiff.fill(0);
    aggArenaSeatGms.fill(0);
    let aggSeatDiff = 0;
    let aggSeatGms = 0;

    for (let d = 0; d < cCount; d += 1) {
      const si = Math.floor(rng() * cCount);
      const cw = clusterWinsMatrix[si];
      const ct = clusterTotalsMatrix[si];
      for (let x = 0; x < k * k; x += 1) {
        aggWins[x] += cw[x];
        aggTotals[x] += ct[x];
      }
      const cp = clusterCmdPoints[si];
      const cg = clusterCmdGames[si];
      for (let i = 0; i < k; i += 1) {
        aggCmdPts[i] += cp[i];
        aggCmdGms[i] += cg[i];
      }
      const acp = clusterArenaCmdPoints[si];
      const acg = clusterArenaCmdGames[si];
      for (let x = 0; x < aCount * k; x += 1) {
        aggArenaCmdPts[x] += acp[x];
        aggArenaCmdGms[x] += acg[x];
      }
      aggSeatDiff += clusterSeat0Diff[si];
      aggSeatGms += clusterSeatGames[si];
      const asd = clusterArenaSeat0Diff[si];
      const asg = clusterArenaSeatGames[si];
      for (let a = 0; a < aCount; a += 1) {
        aggArenaSeatDiff[a] += asd[a];
        aggArenaSeatGms[a] += asg[a];
      }
    }

    overallSeat0BiasSamples[r] = aggSeatGms > 0 ? aggSeatDiff / aggSeatGms : 0;
    for (let a = 0; a < aCount; a += 1) {
      arenaSeat0BiasSamples[a][r] =
        aggArenaSeatGms[a] > 0 ? aggArenaSeatDiff[a] / aggArenaSeatGms[a] : 0;
    }

    const { rulesAnchored, meanAnchored } = solveBradleyTerryDualAnchored(
      aggWins,
      aggTotals,
      k,
      anchorIdx,
    );
    for (let i = 0; i < k; i += 1) {
      cmdWrSamples[i][r] = aggCmdGms[i] > 0 ? aggCmdPts[i] / aggCmdGms[i] : 0.5;
      cmdRulesEloSamples[i][r] = rulesAnchored[i];
      cmdMeanEloSamples[i][r] = meanAnchored[i];
      for (let a = 0; a < aCount; a += 1) {
        const g = aggArenaCmdGms[a * k + i];
        arenaCmdWrSamples[a][i][r] = g > 0 ? aggArenaCmdPts[a * k + i] / g : 0.5;
      }
    }

    for (let pIdx = 0; pIdx < pairs.length; pIdx += 1) {
      const [i, j] = pairs[pIdx];
      const t = aggTotals[i * k + j];
      const wr = t > 0 ? aggWins[i * k + j] / t : 0.5;
      h2hWrSamples[pIdx][r] = wr;
      h2hEloSamples[pIdx][r] = d165EloFromScoreRate(wr);
    }
  }

  const standings = {} as D165ClusterBootstrapResult['standings'];
  for (let i = 0; i < k; i += 1) {
    const byArenaWinRateCi95 = {} as Record<D142TrueSymmetricArenaId, D165Ci95>;
    for (let a = 0; a < aCount; a += 1) {
      byArenaWinRateCi95[arenas[a]] = d165Ci95FromSamples(arenaCmdWrSamples[a][i], 4);
    }
    standings[commanders[i]] = {
      winRateCi95: d165Ci95FromSamples(cmdWrSamples[i], 4),
      eloRules1500Ci95: d165Ci95FromSamples(cmdRulesEloSamples[i], 2),
      eloMean1500Ci95: d165Ci95FromSamples(cmdMeanEloSamples[i], 2),
      byArenaWinRateCi95,
    };
  }

  const byArenaSeat0BiasCi95 = {} as Record<D142TrueSymmetricArenaId, D165Ci95>;
  for (let a = 0; a < aCount; a += 1) {
    byArenaSeat0BiasCi95[arenas[a]] = d165Ci95FromSamples(arenaSeat0BiasSamples[a], 4);
  }

  const h2h: D165ClusterBootstrapResult['h2h'] = {};
  for (let pIdx = 0; pIdx < pairs.length; pIdx += 1) {
    const [i, j] = pairs[pIdx];
    const key = h2hKey(commanders[i], commanders[j]);
    h2h[key] = {
      winRateACi95: d165Ci95FromSamples(h2hWrSamples[pIdx], 4),
      eloDiffAminusBCi95: d165Ci95FromSamples(h2hEloSamples[pIdx], 2),
    };
  }

  return {
    method: 'pure_12_seed_cluster_bootstrap',
    hybridApproximationUsed: false,
    clusterCount: cCount,
    replicates,
    rngSeed,
    overallSeat0BiasCi95: d165Ci95FromSamples(overallSeat0BiasSamples, 4),
    standings,
    byArenaSeat0BiasCi95,
    h2h,
  };
}
