import { getCommanderProfile } from './commanders';
import { getTheaterConfig } from './theaters';
import type {
  D75CommanderId,
  D75DecisionLatencyStats,
  D75EloRow,
  D75MatchResult,
  D75RecordWDL,
  D75SideSwapFairnessSummary,
  D75TheaterId,
  D75TheaterSummary,
} from './types';

function expectedScore(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

function zeroMeanCenter(ratings: Map<D75CommanderId, number>, targetMean = 1500): Map<D75CommanderId, number> {
  const keys = Array.from(ratings.keys());
  if (keys.length === 0) return ratings;
  const mean = keys.reduce((acc, k) => acc + (ratings.get(k) ?? targetMean), 0) / keys.length;
  const out = new Map<D75CommanderId, number>();
  for (const k of keys) {
    out.set(k, Number(((ratings.get(k) ?? targetMean) - mean + targetMean).toFixed(2)));
  }
  return out;
}

/**
 * Iterative Bradley-Terry / MLE Elo solver anchored at mean = 1500.
 * Deterministic and order-independent.
 */
export function computeMleElo(
  commanders: readonly D75CommanderId[],
  matches: readonly D75MatchResult[],
  iterations = 120,
): Map<D75CommanderId, number> {
  const ratings = new Map<D75CommanderId, number>();
  for (const c of commanders) ratings.set(c, 1500);
  if (matches.length === 0) return ratings;

  const kStep = 12.0;
  for (let it = 0; it < iterations; it += 1) {
    const grad = new Map<D75CommanderId, number>();
    const counts = new Map<D75CommanderId, number>();
    for (const c of commanders) {
      grad.set(c, 0);
      counts.set(c, 0);
    }

    for (const m of matches) {
      const r0 = ratings.get(m.seat0) ?? 1500;
      const r1 = ratings.get(m.seat1) ?? 1500;
      const e0 = expectedScore(r0, r1);
      const s0 = m.outcome === 'seat0_win' ? 1 : m.outcome === 'seat1_win' ? 0 : 0.5;
      const diff = s0 - e0;
      grad.set(m.seat0, (grad.get(m.seat0) ?? 0) + diff);
      grad.set(m.seat1, (grad.get(m.seat1) ?? 0) - diff);
      counts.set(m.seat0, (counts.get(m.seat0) ?? 0) + 1);
      counts.set(m.seat1, (counts.get(m.seat1) ?? 0) + 1);
    }

    const lr = kStep * Math.pow(0.985, it);
    for (const c of commanders) {
      const cnt = Math.max(1, counts.get(c) ?? 0);
      const next = (ratings.get(c) ?? 1500) + lr * ((grad.get(c) ?? 0) / Math.sqrt(cnt));
      // Mild L2 regularization toward 1500 prevents divergence on undefeated/winless extremes.
      const regularized = next - 0.015 * (next - 1500);
      ratings.set(c, Math.max(800, Math.min(2200, regularized)));
    }
  }

  return zeroMeanCenter(ratings, 1500);
}

/**
 * Standard sequential K-factor Elo over the match stream (K=32, start 1500).
 */
export function computeSequentialElo(
  commanders: readonly D75CommanderId[],
  matches: readonly D75MatchResult[],
  kFactor = 32,
): Map<D75CommanderId, number> {
  const ratings = new Map<D75CommanderId, number>();
  for (const c of commanders) ratings.set(c, 1500);

  for (const m of matches) {
    const r0 = ratings.get(m.seat0) ?? 1500;
    const r1 = ratings.get(m.seat1) ?? 1500;
    const e0 = expectedScore(r0, r1);
    const s0 = m.outcome === 'seat0_win' ? 1 : m.outcome === 'seat1_win' ? 0 : 0.5;
    const delta = kFactor * (s0 - e0);
    ratings.set(m.seat0, r0 + delta);
    ratings.set(m.seat1, r1 - delta);
  }

  return zeroMeanCenter(ratings, 1500);
}

function emptyWDL(): D75RecordWDL {
  return { wins: 0, draws: 0, losses: 0, matches: 0, winRate: 0, scoreRate: 0 };
}

export function buildWdlMatrix(
  commanders: readonly D75CommanderId[],
  matches: readonly D75MatchResult[],
): Record<D75CommanderId, Record<D75CommanderId, D75RecordWDL>> {
  const matrix = {} as Record<D75CommanderId, Record<D75CommanderId, D75RecordWDL>>;
  for (const a of commanders) {
    matrix[a] = {} as Record<D75CommanderId, D75RecordWDL>;
    for (const b of commanders) {
      matrix[a][b] = emptyWDL();
    }
  }

  for (const m of matches) {
    const cell0 = matrix[m.seat0][m.seat1];
    const cell1 = matrix[m.seat1][m.seat0];
    cell0.matches += 1;
    cell1.matches += 1;
    if (m.outcome === 'seat0_win') {
      cell0.wins += 1;
      cell1.losses += 1;
    } else if (m.outcome === 'seat1_win') {
      cell0.losses += 1;
      cell1.wins += 1;
    } else {
      cell0.draws += 1;
      cell1.draws += 1;
    }
  }

  for (const a of commanders) {
    for (const b of commanders) {
      const c = matrix[a][b];
      if (c.matches > 0) {
        c.winRate = Number((c.wins / c.matches).toFixed(4));
        c.scoreRate = Number(((c.wins + 0.5 * c.draws) / c.matches).toFixed(4));
      }
    }
  }

  return matrix;
}

function mergeLatency(items: D75DecisionLatencyStats[]): D75DecisionLatencyStats {
  let count = 0;
  let totalMs = 0;
  let maxMs = 0;
  let p95Max = 0;
  let budgetExceeded = 0;
  for (const item of items) {
    count += item.count;
    totalMs += item.totalMs;
    if (item.maxMs > maxMs) maxMs = item.maxMs;
    if (item.p95Ms > p95Max) p95Max = item.p95Ms;
    budgetExceeded += item.budgetExceeded;
  }
  return {
    count,
    totalMs: Number(totalMs.toFixed(4)),
    meanMs: count > 0 ? Number((totalMs / count).toFixed(4)) : 0,
    p95Ms: Number(p95Max.toFixed(4)),
    maxMs: Number(maxMs.toFixed(4)),
    budgetExceeded,
  };
}

export function buildEloLadder(
  commanders: readonly D75CommanderId[],
  theaters: readonly D75TheaterId[],
  matches: readonly D75MatchResult[],
): {
  ladder: D75EloRow[];
  fairness: D75SideSwapFairnessSummary;
  perTheater: D75TheaterSummary[];
} {
  const mle = computeMleElo(commanders, matches);
  const seq = computeSequentialElo(commanders, matches);

  const rows: D75EloRow[] = [];
  for (const id of commanders) {
    const profile = getCommanderProfile(id);
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let scoreSum = 0;
    let seat0Count = 0;
    let seat0Wins = 0;
    let seat1Count = 0;
    let seat1Wins = 0;
    let consViol = 0;
    let fogViol = 0;
    const latencies: D75DecisionLatencyStats[] = [];

    const tStats: Record<D75TheaterId, { w: number; d: number; n: number }> = {
      contested_ridge: { w: 0, d: 0, n: 0 },
      river_crossing: { w: 0, d: 0, n: 0 },
      supply_lines: { w: 0, d: 0, n: 0 },
    };

    for (const m of matches) {
      if (m.seat0 !== id && m.seat1 !== id) continue;
      consViol += m.conservationViolations;
      fogViol += m.fogLeakViolations;
      const isSeat0 = m.seat0 === id;
      latencies.push(isSeat0 ? m.seat0Latency : m.seat1Latency);
      scoreSum += isSeat0 ? m.seat0Score : m.seat1Score;
      tStats[m.theater].n += 1;
      if (isSeat0) seat0Count += 1;
      else seat1Count += 1;

      if (m.outcome === 'draw') {
        draws += 1;
        tStats[m.theater].d += 1;
      } else if ((isSeat0 && m.outcome === 'seat0_win') || (!isSeat0 && m.outcome === 'seat1_win')) {
        wins += 1;
        tStats[m.theater].w += 1;
        if (isSeat0) seat0Wins += 1;
        else seat1Wins += 1;
      } else {
        losses += 1;
      }
    }

    const totalMatches = wins + draws + losses;
    const wr0 = seat0Count > 0 ? seat0Wins / seat0Count : 0;
    const wr1 = seat1Count > 0 ? seat1Wins / seat1Count : 0;
    const perTheaterWinRate = {} as Record<D75TheaterId, number>;
    for (const t of theaters) {
      const ts = tStats[t];
      perTheaterWinRate[t] = ts.n > 0 ? Number((ts.w / ts.n).toFixed(4)) : 0;
    }

    rows.push({
      rank: 0,
      commanderId: id,
      label: profile.label,
      lineage: profile.lineage,
      paramCount: profile.paramCount,
      eloMle: mle.get(id) ?? 1500,
      eloSequential: seq.get(id) ?? 1500,
      wins,
      draws,
      losses,
      matches: totalMatches,
      winRate: totalMatches > 0 ? Number((wins / totalMatches).toFixed(4)) : 0,
      scoreRate: totalMatches > 0 ? Number(((wins + 0.5 * draws) / totalMatches).toFixed(4)) : 0,
      meanScore: totalMatches > 0 ? Number((scoreSum / totalMatches).toFixed(4)) : 0,
      winRateAsSeat0: Number(wr0.toFixed(4)),
      winRateAsSeat1: Number(wr1.toFixed(4)),
      seatBiasAbs: Number(Math.abs(wr0 - wr1).toFixed(4)),
      perTheaterWinRate,
      latency: mergeLatency(latencies),
      conservationViolations: consViol,
      fogLeakViolations: fogViol,
    });
  }

  rows.sort((a, b) => b.eloMle - a.eloMle || b.scoreRate - a.scoreRate || a.commanderId.localeCompare(b.commanderId));
  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  let seat0Wins = 0;
  let seat1Wins = 0;
  let draws = 0;
  let marginSum = 0;
  const pairs = new Map<string, D75MatchResult[]>();
  for (const m of matches) {
    if (m.outcome === 'seat0_win') seat0Wins += 1;
    else if (m.outcome === 'seat1_win') seat1Wins += 1;
    else draws += 1;
    marginSum += m.scoreMargin;
    const arr = pairs.get(m.pairId) ?? [];
    arr.push(m);
    pairs.set(m.pairId, arr);
  }

  let consistentFlips = 0;
  let pairedCount = 0;
  for (const arr of pairs.values()) {
    if (arr.length === 2) {
      pairedCount += 1;
      const [a, b] = arr;
      const winnerA = a.outcome === 'seat0_win' ? a.seat0 : a.outcome === 'seat1_win' ? a.seat1 : 'draw';
      const winnerB = b.outcome === 'seat0_win' ? b.seat0 : b.outcome === 'seat1_win' ? b.seat1 : 'draw';
      if (winnerA === winnerB) consistentFlips += 1;
    }
  }

  const n = Math.max(1, matches.length);
  const s0Rate = seat0Wins / n;
  const s1Rate = seat1Wins / n;
  const maxBias = rows.reduce((acc, r) => Math.max(acc, r.seatBiasAbs), 0);
  const meanBias = rows.length > 0 ? rows.reduce((acc, r) => acc + r.seatBiasAbs, 0) / rows.length : 0;

  const fairness: D75SideSwapFairnessSummary = {
    totalMatches: matches.length,
    pairedMatches: pairedCount,
    seat0Wins,
    seat1Wins,
    draws,
    seat0WinRate: Number(s0Rate.toFixed(4)),
    seat1WinRate: Number(s1Rate.toFixed(4)),
    drawRate: Number((draws / n).toFixed(4)),
    seat0Bias: Number((s0Rate - s1Rate).toFixed(4)),
    meanPairedScoreDelta: Number((marginSum / n).toFixed(4)),
    maxCommanderSeatBiasAbs: Number(maxBias.toFixed(4)),
    meanCommanderSeatBiasAbs: Number(meanBias.toFixed(4)),
    consistentPairFlipRate: pairedCount > 0 ? Number((consistentFlips / pairedCount).toFixed(4)) : 0,
  };

  const perTheater: D75TheaterSummary[] = [];
  for (const t of theaters) {
    const tMatches = matches.filter((m) => m.theater === t);
    const tMle = computeMleElo(commanders, tMatches);
    const tConfig = getTheaterConfig(t);
    let tS0 = 0;
    let tS1 = 0;
    let tD = 0;
    let tCons = 0;
    let tFog = 0;
    const winRates = {} as Record<D75CommanderId, number>;
    const eloMap = {} as Record<D75CommanderId, number>;

    for (const m of tMatches) {
      if (m.outcome === 'seat0_win') tS0 += 1;
      else if (m.outcome === 'seat1_win') tS1 += 1;
      else tD += 1;
      tCons += m.conservationViolations;
      tFog += m.fogLeakViolations;
    }

    for (const c of commanders) {
      const played = tMatches.filter((m) => m.seat0 === c || m.seat1 === c);
      const won = played.filter(
        (m) => (m.seat0 === c && m.outcome === 'seat0_win') || (m.seat1 === c && m.outcome === 'seat1_win'),
      ).length;
      winRates[c] = played.length > 0 ? Number((won / played.length).toFixed(4)) : 0;
      eloMap[c] = tMle.get(c) ?? 1500;
    }

    const tn = Math.max(1, tMatches.length);
    perTheater.push({
      theater: t,
      label: tConfig.label,
      matches: tMatches.length,
      seat0Wins: tS0,
      seat1Wins: tS1,
      draws: tD,
      seat0Bias: Number(((tS0 - tS1) / tn).toFixed(4)),
      conservationViolations: tCons,
      fogLeakViolations: tFog,
      winRates,
      eloMle: eloMap,
    });
  }

  return { ladder: rows, fairness, perTheater };
}
