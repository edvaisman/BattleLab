import {
  computeLatencyStats,
  D113_ATTENTION_V3_BUNDLE,
  D97_ATTENTION_V2_BUNDLE,
  hashStringHex,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { D123_ROUTER_POLICY, getD123CommanderProfile } from './router.js';
import {
  D123_BOOTSTRAP_SEED,
  D123_COMMANDERS,
  D123_DEFAULT_BOOTSTRAP_RESAMPLES,
  D123_DEFAULT_DECISION_INTERVAL_TICKS,
  D123_DEFAULT_MAX_TICKS,
  D123_SEALED_EVAL_SEEDS,
  D123_SEALED_SEED_MAX,
  D123_SEALED_SEED_MIN,
  D123_SINGLE_DOCTRINES,
  D123_THEATERS,
} from './seeds.js';
import type {
  D113EloConfidenceInterval,
  D113RecordWDL,
  D113SideSwapFairnessSummary,
  D123CommanderId,
  D123HeadToHeadEntry,
  D123LadderRow,
  D123MatchResult,
  D123PerSeedRow,
  D123PerSeedSummary,
  D123PerTheaterSummary,
  D123RoutedDoctrineId,
  D123ScoreDeltaCi,
  D123TournamentReport,
  D123Verdict,
  D97TheaterId,
} from './types.js';

export function computeD123BradleyTerryElo(
  commanders: readonly D123CommanderId[],
  matches: readonly D123MatchResult[],
  baseElo = 1500,
): Record<D123CommanderId, number> {
  const n = commanders.length;
  const idxMap = new Map<D123CommanderId, number>();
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
        const nij = games[i][j];
        if (nij > 0) {
          denom += nij / (p[i] + p[j]);
        }
      }
      denom += priorGames / (p[i] + 1);
      next[i] = denom > 0 ? Math.max(1e-4, wSum / denom) : 1;
    }
    let logSum = 0;
    for (let i = 0; i < n; i += 1) logSum += Math.log(next[i]);
    const scale = Math.exp(logSum / Math.max(1, n));
    for (let i = 0; i < n; i += 1) p[i] = next[i] / scale;
  }

  const out = {} as Record<D123CommanderId, number>;
  for (let i = 0; i < n; i += 1) {
    out[commanders[i]] = Number((baseElo + (400 / Math.LN10) * Math.log(p[i])).toFixed(2));
  }
  return out;
}

export function computeD123BootstrapEloCi(
  commanders: readonly D123CommanderId[],
  matches: readonly D123MatchResult[],
  options?: {
    resamples?: number;
    baseElo?: number;
    bootstrapSeed?: number;
    confidenceLevel?: number;
  },
): Record<D123CommanderId, D113EloConfidenceInterval> {
  const resamples = options?.resamples ?? D123_DEFAULT_BOOTSTRAP_RESAMPLES;
  const baseElo = options?.baseElo ?? 1500;
  const bootstrapSeed = options?.bootstrapSeed ?? D123_BOOTSTRAP_SEED;
  const confidenceLevel = options?.confidenceLevel ?? 0.95;

  const pairMap = new Map<string, D123MatchResult[]>();
  for (const m of matches) {
    const arr = pairMap.get(m.pairId);
    if (arr) arr.push(m);
    else pairMap.set(m.pairId, [m]);
  }
  const pairs = Array.from(pairMap.values());
  const numPairs = pairs.length;
  const samplesById = new Map<D123CommanderId, number[]>();
  for (const id of commanders) samplesById.set(id, []);

  const rng = mulberry32(bootstrapSeed >>> 0);
  if (numPairs > 0) {
    for (let b = 0; b < resamples; b += 1) {
      const drawn: D123MatchResult[] = [];
      for (let k = 0; k < numPairs; k += 1) {
        const idx = Math.floor(rng() * numPairs);
        const pair = pairs[idx];
        for (let mIdx = 0; mIdx < pair.length; mIdx += 1) {
          drawn.push(pair[mIdx]);
        }
      }
      const elo = computeD123BradleyTerryElo(commanders, drawn, baseElo);
      for (const id of commanders) {
        samplesById.get(id)!.push(elo[id]);
      }
    }
  }

  const alpha = (1 - confidenceLevel) / 2;
  const out = {} as Record<D123CommanderId, D113EloConfidenceInterval>;
  for (const id of commanders) {
    const vals = samplesById.get(id)!.sort((a, b) => a - b);
    if (vals.length === 0) {
      out[id] = { low: baseElo, high: baseElo, stdErr: 0, resamples: 0, confidenceLevel };
      continue;
    }
    const lowIdx = Math.max(0, Math.floor(alpha * (vals.length - 1)));
    const highIdx = Math.min(vals.length - 1, Math.ceil((1 - alpha) * (vals.length - 1)));
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const variance = vals.reduce((s, v) => s + (v - mean) * (v - mean), 0) / vals.length;
    out[id] = {
      low: Number(vals[lowIdx].toFixed(2)),
      high: Number(vals[highIdx].toFixed(2)),
      stdErr: Number(Math.sqrt(variance).toFixed(2)),
      resamples: vals.length,
      confidenceLevel,
    };
  }
  return out;
}

export function computeD123SequentialElo(
  commanders: readonly D123CommanderId[],
  matches: readonly D123MatchResult[],
  baseElo = 1500,
  kFactor = 24,
): Record<D123CommanderId, number> {
  const ratings = {} as Record<D123CommanderId, number>;
  for (const c of commanders) ratings[c] = baseElo;
  for (const m of matches) {
    const r0 = ratings[m.seat0];
    const r1 = ratings[m.seat1];
    if (r0 === undefined || r1 === undefined) continue;
    const e0 = 1 / (1 + Math.pow(10, (r1 - r0) / 400));
    const s0 = m.outcome === 'seat0_win' ? 1 : m.outcome === 'seat1_win' ? 0 : 0.5;
    const delta = kFactor * (s0 - e0);
    ratings[m.seat0] = r0 + delta;
    ratings[m.seat1] = r1 - delta;
  }
  for (const c of commanders) {
    ratings[c] = Number(ratings[c].toFixed(2));
  }
  return ratings;
}

function buildD123WdlMatrix(
  commanders: readonly D123CommanderId[],
  matches: readonly D123MatchResult[],
): Record<D123CommanderId, Record<D123CommanderId, D113RecordWDL>> {
  const mat = {} as Record<D123CommanderId, Record<D123CommanderId, D113RecordWDL>>;
  for (const a of commanders) {
    mat[a] = {} as Record<D123CommanderId, D113RecordWDL>;
    for (const b of commanders) {
      mat[a][b] = { wins: 0, draws: 0, losses: 0, matches: 0, winRate: 0, scoreRate: 0 };
    }
  }
  for (const m of matches) {
    const ab = mat[m.seat0][m.seat1];
    const ba = mat[m.seat1][m.seat0];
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
      const r = mat[a][b];
      const d = Math.max(1, r.matches);
      r.winRate = Number((r.wins / d).toFixed(4));
      r.scoreRate = Number(((r.wins + 0.5 * r.draws) / d).toFixed(4));
    }
  }
  return mat;
}

function computeD123SideSwapFairness(
  commanders: readonly D123CommanderId[],
  matches: readonly D123MatchResult[],
): D113SideSwapFairnessSummary {
  let seat0Wins = 0;
  let seat1Wins = 0;
  let draws = 0;
  const pairMap = new Map<string, D123MatchResult[]>();
  for (const m of matches) {
    if (m.outcome === 'seat0_win') seat0Wins += 1;
    else if (m.outcome === 'seat1_win') seat1Wins += 1;
    else draws += 1;
    const arr = pairMap.get(m.pairId);
    if (arr) arr.push(m);
    else pairMap.set(m.pairId, [m]);
  }
  let pairedMatches = 0;
  let consistentPairFlipCount = 0;
  let pairedDeltaSum = 0;
  const cmdSeatStats = new Map<D123CommanderId, { s0W: number; s0N: number; s1W: number; s1N: number }>();
  for (const c of commanders) {
    cmdSeatStats.set(c, { s0W: 0, s0N: 0, s1W: 0, s1N: 0 });
  }
  for (const m of matches) {
    const cs0 = cmdSeatStats.get(m.seat0)!;
    const cs1 = cmdSeatStats.get(m.seat1)!;
    cs0.s0N += 1;
    cs1.s1N += 1;
    if (m.outcome === 'seat0_win') cs0.s0W += 1;
    else if (m.outcome === 'seat1_win') cs1.s1W += 1;
  }
  for (const pair of pairMap.values()) {
    if (pair.length !== 2) continue;
    pairedMatches += 1;
    const a = pair[0];
    const b = pair[1];
    pairedDeltaSum += a.scoreMargin + b.scoreMargin;
    const aWin = a.outcome === 'seat0_win' ? a.seat0 : a.outcome === 'seat1_win' ? a.seat1 : 'draw';
    const bWin = b.outcome === 'seat0_win' ? b.seat0 : b.outcome === 'seat1_win' ? b.seat1 : 'draw';
    if (aWin === bWin) consistentPairFlipCount += 1;
  }
  let maxCmdBiasAbs = 0;
  let sumCmdBiasAbs = 0;
  for (const c of commanders) {
    const st = cmdSeatStats.get(c)!;
    const r0 = st.s0N > 0 ? st.s0W / st.s0N : 0;
    const r1 = st.s1N > 0 ? st.s1W / st.s1N : 0;
    const b = Math.abs(r0 - r1);
    if (b > maxCmdBiasAbs) maxCmdBiasAbs = b;
    sumCmdBiasAbs += b;
  }
  const total = Math.max(1, matches.length);
  return {
    totalMatches: matches.length,
    pairedMatches,
    seat0Wins,
    seat1Wins,
    draws,
    seat0WinRate: Number((seat0Wins / total).toFixed(4)),
    seat1WinRate: Number((seat1Wins / total).toFixed(4)),
    drawRate: Number((draws / total).toFixed(4)),
    seat0Bias: Number(((seat0Wins - seat1Wins) / total).toFixed(4)),
    meanPairedScoreDelta: pairedMatches > 0 ? Number((pairedDeltaSum / (2 * pairedMatches)).toFixed(4)) : 0,
    maxCommanderSeatBiasAbs: Number(maxCmdBiasAbs.toFixed(4)),
    meanCommanderSeatBiasAbs: Number((sumCmdBiasAbs / Math.max(1, commanders.length)).toFixed(4)),
    consistentPairFlipRate: pairedMatches > 0 ? Number((consistentPairFlipCount / pairedMatches).toFixed(4)) : 0,
  };
}

function ciSeparated(a: D113EloConfidenceInterval, b: D113EloConfidenceInterval): boolean {
  return a.low > b.high || b.low > a.high;
}

function computePairScoreDeltaCi(
  deltasByPair: number[],
  resamples: number,
  seed: number,
): D123ScoreDeltaCi {
  const n = deltasByPair.length;
  if (n === 0) return { low: 0, high: 0, mean: 0 };
  const mean = deltasByPair.reduce((s, v) => s + v, 0) / n;
  const rng = mulberry32(seed >>> 0);
  const bootMeans: number[] = [];
  for (let b = 0; b < resamples; b += 1) {
    let sum = 0;
    for (let k = 0; k < n; k += 1) {
      sum += deltasByPair[Math.floor(rng() * n)];
    }
    bootMeans.push(sum / n);
  }
  bootMeans.sort((a, b) => a - b);
  const lowIdx = Math.max(0, Math.floor(0.025 * (bootMeans.length - 1)));
  const highIdx = Math.min(bootMeans.length - 1, Math.ceil(0.975 * (bootMeans.length - 1)));
  return {
    low: Number(bootMeans[lowIdx].toFixed(4)),
    high: Number(bootMeans[highIdx].toFixed(4)),
    mean: Number(mean.toFixed(4)),
  };
}

function computeH2HEntry(
  challenger: D123CommanderId,
  baseline: D123CommanderId,
  matches: readonly D123MatchResult[],
  eloMle: Record<D123CommanderId, number>,
  eloCi95: Record<D123CommanderId, D113EloConfidenceInterval>,
  resamples: number,
  seed: number,
): D123HeadToHeadEntry {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let deltaSum = 0;
  let count = 0;
  const pairDeltaMap = new Map<string, number[]>();

  for (const m of matches) {
    let delta: number | null = null;
    if (m.seat0 === challenger && m.seat1 === baseline) {
      count += 1;
      delta = m.seat0Score - m.seat1Score;
      deltaSum += delta;
      if (m.outcome === 'seat0_win') wins += 1;
      else if (m.outcome === 'seat1_win') losses += 1;
      else draws += 1;
    } else if (m.seat0 === baseline && m.seat1 === challenger) {
      count += 1;
      delta = m.seat1Score - m.seat0Score;
      deltaSum += delta;
      if (m.outcome === 'seat1_win') wins += 1;
      else if (m.outcome === 'seat0_win') losses += 1;
      else draws += 1;
    }
    if (delta !== null) {
      const arr = pairDeltaMap.get(m.pairId);
      if (arr) arr.push(delta);
      else pairDeltaMap.set(m.pairId, [delta]);
    }
  }

  const pairMeanDeltas = Array.from(pairDeltaMap.values()).map(
    (vals) => vals.reduce((s, v) => s + v, 0) / vals.length,
  );
  const scoreDeltaCi95 = computePairScoreDeltaCi(pairMeanDeltas, resamples, seed);
  const scoreDeltaSignificant = scoreDeltaCi95.low > 0 || scoreDeltaCi95.high < 0;

  return {
    challenger,
    baseline,
    wins,
    draws,
    losses,
    matches: count,
    winRate: count > 0 ? Number((wins / count).toFixed(4)) : 0,
    scoreRate: count > 0 ? Number(((wins + 0.5 * draws) / count).toFixed(4)) : 0,
    meanScoreDelta: count > 0 ? Number((deltaSum / count).toFixed(4)) : 0,
    scoreDeltaCi95,
    eloDiffFromOverall: Number((eloMle[challenger] - eloMle[baseline]).toFixed(2)),
    overallCiSeparated: ciSeparated(eloCi95[challenger], eloCi95[baseline]),
    scoreDeltaSignificant,
  };
}

function summarizePerSeed(
  seed: number,
  matches: readonly D123MatchResult[],
  commanders: readonly D123CommanderId[],
): D123PerSeedSummary {
  const eloRaw = computeD123BradleyTerryElo(commanders, matches, 1500);
  let decisiveMatches = 0;
  let totalDeaths = 0;
  let seat0Wins = 0;
  let seat1Wins = 0;

  const stats = new Map<D123CommanderId, { w: number; d: number; l: number; n: number }>();
  for (const c of commanders) stats.set(c, { w: 0, d: 0, l: 0, n: 0 });

  for (const m of matches) {
    if (m.outcome !== 'draw') decisiveMatches += 1;
    if (m.outcome === 'seat0_win') seat0Wins += 1;
    else if (m.outcome === 'seat1_win') seat1Wins += 1;
    totalDeaths += m.totalDeaths;

    const s0 = stats.get(m.seat0)!;
    const s1 = stats.get(m.seat1)!;
    s0.n += 1;
    s1.n += 1;
    if (m.outcome === 'seat0_win') {
      s0.w += 1;
      s1.l += 1;
    } else if (m.outcome === 'seat1_win') {
      s0.l += 1;
      s1.w += 1;
    } else {
      s0.d += 1;
      s1.d += 1;
    }
  }

  const rows: D123PerSeedRow[] = commanders
    .map((c) => {
      const st = stats.get(c)!;
      return {
        commanderId: c,
        rank: 0,
        eloMle: eloRaw[c],
        wins: st.w,
        draws: st.d,
        losses: st.l,
        matches: st.n,
        winRate: st.n > 0 ? Number((st.w / st.n).toFixed(4)) : 0,
        scoreRate: st.n > 0 ? Number(((st.w + 0.5 * st.d) / st.n).toFixed(4)) : 0,
      };
    })
    .sort((a, b) => {
      if (b.eloMle !== a.eloMle) return b.eloMle - a.eloMle;
      if (b.scoreRate !== a.scoreRate) return b.scoreRate - a.scoreRate;
      return b.wins - a.wins;
    });
  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  return {
    seed,
    matches: matches.length,
    decisiveMatches,
    seat0Bias: matches.length > 0 ? Number(((seat0Wins - seat1Wins) / matches.length).toFixed(4)) : 0,
    avgTotalDeaths: matches.length > 0 ? Number((totalDeaths / matches.length).toFixed(1)) : 0,
    rankings: rows,
    winner: rows[0].commanderId,
    top2: [rows[0].commanderId, rows[1].commanderId],
  };
}

export function aggregateD123Tournament(options: {
  matches: readonly D123MatchResult[];
  seeds?: readonly number[];
  commanders?: readonly D123CommanderId[];
  theaters?: readonly D97TheaterId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapResamples?: number;
  v3ParityDigest: string;
  replayParityDigest: string;
}): D123TournamentReport {
  const matches = options.matches;
  const seeds = options.seeds ?? D123_SEALED_EVAL_SEEDS;
  const commanders = options.commanders ?? D123_COMMANDERS;
  const theaters = options.theaters ?? D123_THEATERS;
  const maxTicks = options.maxTicks ?? D123_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D123_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapResamples =
    options.bootstrapResamples ?? D123_DEFAULT_BOOTSTRAP_RESAMPLES;

  const eloMle = computeD123BradleyTerryElo(commanders, matches, 1500);
  const eloCi95 = computeD123BootstrapEloCi(commanders, matches, {
    resamples: bootstrapResamples,
    baseElo: 1500,
    bootstrapSeed: D123_BOOTSTRAP_SEED,
  });
  const eloSequential = computeD123SequentialElo(commanders, matches, 1500);
  const wdlMatrix = buildD123WdlMatrix(commanders, matches);
  const sideSwapFairness = computeD123SideSwapFairness(commanders, matches);

  const perSeed: D123PerSeedSummary[] = seeds.map((seed) =>
    summarizePerSeed(
      seed,
      matches.filter((m) => m.seed === seed),
      commanders,
    ),
  );

  const seedsWonCount = new Map<D123CommanderId, number>();
  const seedsTop2Count = new Map<D123CommanderId, number>();
  for (const c of commanders) {
    seedsWonCount.set(c, 0);
    seedsTop2Count.set(c, 0);
  }
  for (const ps of perSeed) {
    seedsWonCount.set(ps.winner, (seedsWonCount.get(ps.winner) ?? 0) + 1);
    for (const c of ps.top2) {
      seedsTop2Count.set(c, (seedsTop2Count.get(c) ?? 0) + 1);
    }
  }

  let decisiveMatches = 0;
  let drawMatches = 0;
  let totalDecisions = 0;
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;

  const cmdStats = new Map<
    D123CommanderId,
    { w: number; d: number; l: number; n: number; scoreSum: number; deltaSum: number; lats: number[] }
  >();
  for (const c of commanders) {
    cmdStats.set(c, { w: 0, d: 0, l: 0, n: 0, scoreSum: 0, deltaSum: 0, lats: [] });
  }

  for (const m of matches) {
    if (m.outcome === 'draw') drawMatches += 1;
    else decisiveMatches += 1;
    totalDecisions += m.seat0Decisions + m.seat1Decisions;
    conservationViolations += m.conservationViolations;
    trueDeadViolations += m.trueDeadViolations;
    fogLeakViolations += m.fogLeakViolations;
    nanViolations += m.nanViolations;

    const s0 = cmdStats.get(m.seat0)!;
    const s1 = cmdStats.get(m.seat1)!;
    s0.n += 1;
    s1.n += 1;
    s0.scoreSum += m.seat0Score;
    s1.scoreSum += m.seat1Score;
    s0.deltaSum += m.seat0Score - m.seat1Score;
    s1.deltaSum += m.seat1Score - m.seat0Score;
    s0.lats.push(...m.seat0LatenciesMs);
    s1.lats.push(...m.seat1LatenciesMs);

    if (m.outcome === 'seat0_win') {
      s0.w += 1;
      s1.l += 1;
    } else if (m.outcome === 'seat1_win') {
      s0.l += 1;
      s1.w += 1;
    } else {
      s0.d += 1;
      s1.d += 1;
    }
  }

  const ladder: D123LadderRow[] = commanders
    .map((c) => {
      const profile = getD123CommanderProfile(c);
      const st = cmdStats.get(c)!;
      const denom = Math.max(1, st.n);
      return {
        rank: 0,
        commanderId: c,
        label: profile.label,
        paramCount: profile.paramCount,
        eloMle: eloMle[c],
        eloCi95: eloCi95[c],
        eloSequential: eloSequential[c],
        wins: st.w,
        draws: st.d,
        losses: st.l,
        matches: st.n,
        winRate: Number((st.w / denom).toFixed(4)),
        scoreRate: Number(((st.w + 0.5 * st.d) / denom).toFixed(4)),
        meanScore: Number((st.scoreSum / denom).toFixed(4)),
        meanScoreDelta: Number((st.deltaSum / denom).toFixed(4)),
        seedsWon: seedsWonCount.get(c) ?? 0,
        seedsTop2: seedsTop2Count.get(c) ?? 0,
        latency: computeLatencyStats(st.lats, 0.5),
      };
    })
    .sort((a, b) => {
      if (b.eloMle !== a.eloMle) return b.eloMle - a.eloMle;
      if (b.scoreRate !== a.scoreRate) return b.scoreRate - a.scoreRate;
      return b.meanScoreDelta - a.meanScoreDelta;
    });
  ladder.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const h2hMatrix: D123HeadToHeadEntry[] = [];
  let pairIdx = 0;
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = i + 1; j < commanders.length; j += 1) {
      pairIdx += 1;
      h2hMatrix.push(
        computeH2HEntry(
          commanders[i],
          commanders[j],
          matches,
          eloMle,
          eloCi95,
          bootstrapResamples,
          D123_BOOTSTRAP_SEED + pairIdx * 997,
        ),
      );
    }
  }
  const metaRouterH2H = h2hMatrix.filter((h) => h.challenger === 'theater_meta_router_v1');

  const perTheater: D123PerTheaterSummary[] = theaters.map((theater) => {
    const tMatches = matches.filter((m) => m.theater === theater);
    const tElo = computeD123BradleyTerryElo(commanders, tMatches, 1500);
    const tWr = {} as Record<D123CommanderId, number>;
    const tWdl = {} as Record<D123CommanderId, D113RecordWDL>;

    let tDecisive = 0;
    let tSeat0W = 0;
    let tSeat1W = 0;
    let tDeaths = 0;
    for (const c of commanders) {
      tWdl[c] = { wins: 0, draws: 0, losses: 0, matches: 0, winRate: 0, scoreRate: 0 };
    }
    for (const m of tMatches) {
      if (m.outcome !== 'draw') tDecisive += 1;
      if (m.outcome === 'seat0_win') tSeat0W += 1;
      else if (m.outcome === 'seat1_win') tSeat1W += 1;
      tDeaths += m.totalDeaths;

      const s0 = tWdl[m.seat0];
      const s1 = tWdl[m.seat1];
      s0.matches += 1;
      s1.matches += 1;
      if (m.outcome === 'seat0_win') {
        s0.wins += 1;
        s1.losses += 1;
      } else if (m.outcome === 'seat1_win') {
        s0.losses += 1;
        s1.wins += 1;
      } else {
        s0.draws += 1;
        s1.draws += 1;
      }
    }
    for (const c of commanders) {
      const r = tWdl[c];
      const d = Math.max(1, r.matches);
      r.winRate = Number((r.wins / d).toFixed(4));
      r.scoreRate = Number(((r.wins + 0.5 * r.draws) / d).toFixed(4));
      tWr[c] = r.winRate;
    }

    const denom = Math.max(1, tMatches.length);
    return {
      theater,
      routedDoctrine: D123_ROUTER_POLICY.routingTable[theater],
      matches: tMatches.length,
      decisiveMatches: tDecisive,
      seat0Bias: Number(((tSeat0W - tSeat1W) / denom).toFixed(4)),
      avgTotalDeaths: Number((tDeaths / denom).toFixed(1)),
      eloMle: tElo,
      winRates: tWr,
      wdl: tWdl,
    };
  });

  const metaRow = ladder.find((r) => r.commanderId === 'theater_meta_router_v1')!;
  const singleRows = ladder.filter((r) => r.commanderId !== 'theater_meta_router_v1');
  const bestSingleRow = singleRows[0];
  const bestSingleId = bestSingleRow.commanderId as D123RoutedDoctrineId;
  const eloGap = Number((metaRow.eloMle - bestSingleRow.eloMle).toFixed(2));
  const ciSepBest = ciSeparated(metaRow.eloCi95, bestSingleRow.eloCi95);
  const sigOutperformed: D123RoutedDoctrineId[] = D123_SINGLE_DOCTRINES.filter((doc) => {
    const h = metaRouterH2H.find((e) => e.baseline === doc);
    return h !== undefined && h.eloDiffFromOverall > 0 && h.overallCiSeparated;
  });
  const sigVsAll = sigOutperformed.length === D123_SINGLE_DOCTRINES.length && eloGap > 0;

  const verdict: D123Verdict = {
    metaRouterRank: metaRow.rank,
    metaRouterElo: metaRow.eloMle,
    metaRouterCi95: metaRow.eloCi95,
    bestSingleDoctrine: bestSingleId,
    bestSingleElo: bestSingleRow.eloMle,
    bestSingleCi95: bestSingleRow.eloCi95,
    eloGapVsBestSingle: eloGap,
    ciSeparatedVsBestSingle: ciSepBest,
    statisticallySignificantVsAllSingles: sigVsAll,
    significantlyOutperformedDoctrines: sigOutperformed,
    summary: sigVsAll
      ? `theater_meta_router_v1 achieved a statistically significant Elo edge over all single doctrines (+${eloGap.toFixed(2)} Elo over best single ${bestSingleId}, non-overlapping 95% CIs).`
      : ciSepBest && eloGap > 0
        ? `theater_meta_router_v1 separated from best single doctrine ${bestSingleId} (+${eloGap.toFixed(2)} Elo, non-overlapping 95% CIs).`
        : `No statistically significant Elo separation between theater_meta_router_v1 (#${metaRow.rank}, ${metaRow.eloMle.toFixed(2)} [${metaRow.eloCi95.low.toFixed(2)}, ${metaRow.eloCi95.high.toFixed(2)}]) and best single doctrine ${bestSingleId} (#${bestSingleRow.rank}, ${bestSingleRow.eloMle.toFixed(2)} [${bestSingleRow.eloCi95.low.toFixed(2)}, ${bestSingleRow.eloCi95.high.toFixed(2)}]); 95% CIs overlap.`,
  };

  const digestSource = JSON.stringify({
    delivery: 123,
    routerDigest: D123_ROUTER_POLICY.routerDigest,
    seeds,
    commanders,
    theaters,
    matchDigests: matches.map((m) => [m.pairId, m.isSwapped, m.outcome, m.finalStateDigest]),
  });

  return {
    delivery: 123,
    name: '123-theater-meta-router-tournament',
    split: 'sealed',
    seedRange: { min: D123_SEALED_SEED_MIN, max: D123_SEALED_SEED_MAX },
    seedsUsed: seeds,
    commanders,
    theaters,
    maxTicks,
    decisionIntervalTicks,
    bootstrapResamples,
    totalMatches: matches.length,
    decisiveMatches,
    drawMatches,
    decisiveRate: matches.length > 0 ? Number((decisiveMatches / matches.length).toFixed(4)) : 0,
    totalDecisions,
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
    sideSwapFairness,
    routerPolicy: D123_ROUTER_POLICY,
    ladder,
    wdlMatrix,
    h2hMatrix,
    metaRouterH2H,
    perSeed,
    perTheater,
    verdict,
    v3ParityDigest: options.v3ParityDigest,
    replayParityDigest: options.replayParityDigest,
    frozenWeights: {
      v3Digest: D113_ATTENTION_V3_BUNDLE.weightDigest,
      v2Digest: D97_ATTENTION_V2_BUNDLE.weightDigest,
      v3ParamCount: D113_ATTENTION_V3_BUNDLE.paramCount,
      v2ParamCount: D97_ATTENTION_V2_BUNDLE.paramCount,
    },
    reportDigest: hashStringHex(digestSource),
  };
}
