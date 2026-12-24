import type {
  D90CommanderId,
  D90DecisionLatencyStats,
  D90MatchResult,
  D90RecordWDL,
  D90SideSwapFairnessSummary,
} from './types.js';

export function computeLatencyStats(
  samples: readonly number[],
  budgetMs = 0.5,
): D90DecisionLatencyStats {
  const count = samples.length;
  if (count === 0) {
    return {
      count: 0,
      totalMs: 0,
      meanMs: 0,
      medianMs: 0,
      p95Ms: 0,
      maxMs: 0,
      budgetExceeded: 0,
    };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  let totalMs = 0;
  let budgetExceeded = 0;
  for (const s of sorted) {
    totalMs += s;
    if (s > budgetMs) budgetExceeded += 1;
  }
  const mid = Math.floor(count / 2);
  const medianMs =
    count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid];
  const p95Idx = Math.min(count - 1, Math.floor(count * 0.95));
  return {
    count,
    totalMs,
    meanMs: totalMs / count,
    medianMs,
    p95Ms: sorted[p95Idx],
    maxMs: sorted[count - 1],
    budgetExceeded,
  };
}

export function computeBradleyTerryElo(
  commanders: readonly D90CommanderId[],
  matches: readonly D90MatchResult[],
  baseElo = 1500,
): Record<D90CommanderId, number> {
  const n = commanders.length;
  const idxMap = new Map<D90CommanderId, number>();
  commanders.forEach((id, i) => idxMap.set(id, i));

  const wins = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const games = Array.from({ length: n }, () => new Array<number>(n).fill(0));

  for (const m of matches) {
    const i = idxMap.get(m.seat0);
    const j = idxMap.get(m.seat1);
    if (i === undefined || j === undefined || i === j) continue;
    games[i][j] += 1;
    games[j][i] += 1;
    if (m.outcome === 'seat0_win') {
      wins[i][j] += 1;
    } else if (m.outcome === 'seat1_win') {
      wins[j][i] += 1;
    } else {
      wins[i][j] += 0.5;
      wins[j][i] += 0.5;
    }
  }

  // Regularized Minorization-Maximization (MM) Bradley-Terry solver (handles 100%/0% cleanly)
  const priorGames = 0.5;
  const p = new Array<number>(n).fill(1);

  for (let iter = 0; iter < 250; iter += 1) {
    const next = new Array<number>(n).fill(1);
    for (let i = 0; i < n; i += 1) {
      let wSum = priorGames * 0.5;
      let denom = 0;
      for (let j = 0; j < n; j += 1) {
        if (i === j) continue;
        wSum += wins[i][j];
        const nij = games[i][j] + (j === 0 || i === 0 ? 0 : 0);
        if (nij > 0) {
          denom += nij / (p[i] + p[j]);
        }
      }
      // Small shrinkage to anchor against infinite Elo separation
      denom += priorGames / (p[i] + 1);
      next[i] = denom > 0 ? Math.max(1e-4, wSum / denom) : 1;
    }
    // Geometric mean normalization
    let logSum = 0;
    for (let i = 0; i < n; i += 1) logSum += Math.log(next[i]);
    const scale = Math.exp(logSum / Math.max(1, n));
    for (let i = 0; i < n; i += 1) p[i] = next[i] / scale;
  }

  const out = {} as Record<D90CommanderId, number>;
  for (let i = 0; i < n; i += 1) {
    out[commanders[i]] = Number((baseElo + (400 / Math.LN10) * Math.log(p[i])).toFixed(2));
  }
  return out;
}

export function computeSequentialElo(
  commanders: readonly D90CommanderId[],
  matches: readonly D90MatchResult[],
  baseElo = 1500,
  kFactor = 24,
): Record<D90CommanderId, number> {
  const ratings = {} as Record<D90CommanderId, number>;
  for (const id of commanders) ratings[id] = baseElo;
  for (const m of matches) {
    const r0 = ratings[m.seat0] ?? baseElo;
    const r1 = ratings[m.seat1] ?? baseElo;
    const e0 = 1 / (1 + Math.pow(10, (r1 - r0) / 400));
    const s0 = m.outcome === 'seat0_win' ? 1 : m.outcome === 'seat1_win' ? 0 : 0.5;
    const delta = kFactor * (s0 - e0);
    ratings[m.seat0] = r0 + delta;
    ratings[m.seat1] = r1 - delta;
  }
  for (const id of commanders) {
    ratings[id] = Number(ratings[id].toFixed(2));
  }
  return ratings;
}

export function buildWdlMatrix(
  commanders: readonly D90CommanderId[],
  matches: readonly D90MatchResult[],
): Record<D90CommanderId, Record<D90CommanderId, D90RecordWDL>> {
  const matrix = {} as Record<D90CommanderId, Record<D90CommanderId, D90RecordWDL>>;
  for (const a of commanders) {
    matrix[a] = {} as Record<D90CommanderId, D90RecordWDL>;
    for (const b of commanders) {
      matrix[a][b] = {
        wins: 0,
        draws: 0,
        losses: 0,
        matches: 0,
        winRate: 0,
        scoreRate: 0,
      };
    }
  }
  for (const m of matches) {
    const ab = matrix[m.seat0][m.seat1];
    const ba = matrix[m.seat1][m.seat0];
    ab.matches += 1;
    ba.matches += 1;
    if (m.outcome === 'seat0_win') {
      ab.wins += 1;
      ba.losses += 1;
    } else if (m.outcome === 'seat1_win') {
      ab.losses += 1;
      ba.wins += 1;
    } else {
      ab.draws += 1;
      ba.draws += 1;
    }
  }
  for (const a of commanders) {
    for (const b of commanders) {
      const r = matrix[a][b];
      if (r.matches > 0) {
        r.winRate = Number((r.wins / r.matches).toFixed(4));
        r.scoreRate = Number(((r.wins + 0.5 * r.draws) / r.matches).toFixed(4));
      }
    }
  }
  return matrix;
}

export function computeSideSwapFairness(
  commanders: readonly D90CommanderId[],
  matches: readonly D90MatchResult[],
): D90SideSwapFairnessSummary {
  const totalMatches = matches.length;
  let seat0Wins = 0;
  let seat1Wins = 0;
  let draws = 0;
  let scoreDeltaSum = 0;

  const byPair = new Map<string, D90MatchResult[]>();
  const seatStats = new Map<D90CommanderId, { s0W: number; s0N: number; s1W: number; s1N: number }>();
  for (const c of commanders) {
    seatStats.set(c, { s0W: 0, s0N: 0, s1W: 0, s1N: 0 });
  }

  for (const m of matches) {
    if (m.outcome === 'seat0_win') seat0Wins += 1;
    else if (m.outcome === 'seat1_win') seat1Wins += 1;
    else draws += 1;
    scoreDeltaSum += m.seat0Score - m.seat1Score;

    const s0 = seatStats.get(m.seat0)!;
    const s1 = seatStats.get(m.seat1)!;
    s0.s0N += 1;
    s1.s1N += 1;
    if (m.outcome === 'seat0_win') s0.s0W += 1;
    else if (m.outcome === 'seat1_win') s1.s1W += 1;

    const list = byPair.get(m.pairId) ?? [];
    list.push(m);
    byPair.set(m.pairId, list);
  }

  let pairedMatches = 0;
  let consistentFlips = 0;
  for (const pair of byPair.values()) {
    if (pair.length !== 2) continue;
    pairedMatches += 1;
    const [a, b] = pair;
    const winnerA =
      a.outcome === 'seat0_win' ? a.seat0 : a.outcome === 'seat1_win' ? a.seat1 : null;
    const winnerB =
      b.outcome === 'seat0_win' ? b.seat0 : b.outcome === 'seat1_win' ? b.seat1 : null;
    if (winnerA === winnerB) consistentFlips += 1;
  }

  let maxBias = 0;
  let sumBias = 0;
  for (const st of seatStats.values()) {
    const r0 = st.s0N > 0 ? st.s0W / st.s0N : 0;
    const r1 = st.s1N > 0 ? st.s1W / st.s1N : 0;
    const bias = Math.abs(r0 - r1);
    if (bias > maxBias) maxBias = bias;
    sumBias += bias;
  }

  const denom = Math.max(1, totalMatches);
  return {
    totalMatches,
    pairedMatches,
    seat0Wins,
    seat1Wins,
    draws,
    seat0WinRate: Number((seat0Wins / denom).toFixed(4)),
    seat1WinRate: Number((seat1Wins / denom).toFixed(4)),
    drawRate: Number((draws / denom).toFixed(4)),
    seat0Bias: Number(((seat0Wins - seat1Wins) / denom).toFixed(4)),
    meanPairedScoreDelta: Number((scoreDeltaSum / denom).toFixed(4)),
    maxCommanderSeatBiasAbs: Number(maxBias.toFixed(4)),
    meanCommanderSeatBiasAbs: Number((sumBias / Math.max(1, commanders.length)).toFixed(4)),
    consistentPairFlipRate:
      pairedMatches > 0 ? Number((consistentFlips / pairedMatches).toFixed(4)) : 1,
  };
}
