import {
  buildWdlMatrix,
  computeBootstrapEloCi,
  computeBradleyTerryElo,
  computeLatencyStats,
  computeSequentialElo,
  computeSideSwapFairness,
  D113_ATTENTION_V3_BUNDLE,
  D97_ATTENTION_V2_BUNDLE,
  getD113CommanderProfile,
  hashStringHex,
} from '../d113_attention_memory_v3/index.js';
import {
  D116_BOOTSTRAP_SEED,
  D116_COMMANDERS,
  D116_DEFAULT_BOOTSTRAP_RESAMPLES,
  D116_DEFAULT_DECISION_INTERVAL_TICKS,
  D116_DEFAULT_MAX_TICKS,
  D116_SEALED_EVAL_SEEDS,
  D116_SEALED_SEED_MAX,
  D116_SEALED_SEED_MIN,
  D116_THEATERS,
} from './seeds.js';
import type {
  D113MatchResult,
  D113RecordWDL,
  D116CommanderId,
  D116HeadToHeadEntry,
  D116LadderRow,
  D116PerSeedRow,
  D116PerSeedSummary,
  D116PerTheaterSummary,
  D116TournamentReport,
  D97TheaterId,
} from './types.js';

function computeH2HEntry(
  challenger: D116CommanderId,
  baseline: D116CommanderId,
  matches: readonly D113MatchResult[],
  eloMle: Record<D116CommanderId, number>,
): D116HeadToHeadEntry {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let deltaSum = 0;
  let count = 0;

  for (const m of matches) {
    if (m.seat0 === challenger && m.seat1 === baseline) {
      count += 1;
      deltaSum += m.seat0Score - m.seat1Score;
      if (m.outcome === 'seat0_win') wins += 1;
      else if (m.outcome === 'seat1_win') losses += 1;
      else draws += 1;
    } else if (m.seat0 === baseline && m.seat1 === challenger) {
      count += 1;
      deltaSum += m.seat1Score - m.seat0Score;
      if (m.outcome === 'seat1_win') wins += 1;
      else if (m.outcome === 'seat0_win') losses += 1;
      else draws += 1;
    }
  }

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
    eloDiffFromOverall: Number((eloMle[challenger] - eloMle[baseline]).toFixed(2)),
  };
}

function summarizePerSeed(
  seed: number,
  matches: readonly D113MatchResult[],
  commanders: readonly D116CommanderId[],
): D116PerSeedSummary {
  const eloRaw = computeBradleyTerryElo(commanders, matches, 1500);
  const wdlMatrix = buildWdlMatrix(commanders, matches);
  let decisiveMatches = 0;
  let totalDeaths = 0;
  let seat0Wins = 0;
  let seat1Wins = 0;

  const stats = new Map<D116CommanderId, { w: number; d: number; l: number; n: number }>();
  for (const c of commanders) stats.set(c, { w: 0, d: 0, l: 0, n: 0 });

  for (const m of matches) {
    if (m.outcome !== 'draw') decisiveMatches += 1;
    if (m.outcome === 'seat0_win') seat0Wins += 1;
    else if (m.outcome === 'seat1_win') seat1Wins += 1;
    totalDeaths += m.totalDeaths;

    const s0 = stats.get(m.seat0 as D116CommanderId)!;
    const s1 = stats.get(m.seat1 as D116CommanderId)!;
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

  void wdlMatrix;
  const rows: D116PerSeedRow[] = commanders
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

export function aggregateD116Tournament(options: {
  matches: readonly D113MatchResult[];
  seeds?: readonly number[];
  commanders?: readonly D116CommanderId[];
  theaters?: readonly D97TheaterId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapResamples?: number;
  v3ParityDigest: string;
  replayParityDigest: string;
}): D116TournamentReport {
  const matches = options.matches;
  const seeds = options.seeds ?? D116_SEALED_EVAL_SEEDS;
  const commanders = options.commanders ?? D116_COMMANDERS;
  const theaters = options.theaters ?? D116_THEATERS;
  const maxTicks = options.maxTicks ?? D116_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D116_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapResamples =
    options.bootstrapResamples ?? D116_DEFAULT_BOOTSTRAP_RESAMPLES;

  const eloMleRaw = computeBradleyTerryElo(commanders, matches, 1500);
  const eloCiRaw = computeBootstrapEloCi(commanders, matches, {
    resamples: bootstrapResamples,
    baseElo: 1500,
    bootstrapSeed: D116_BOOTSTRAP_SEED,
  });
  const eloSeqRaw = computeSequentialElo(commanders, matches, 1500);
  const wdlMatrixRaw = buildWdlMatrix(commanders, matches);
  const sideSwapFairness = computeSideSwapFairness(commanders, matches);

  const eloMle = eloMleRaw as Record<D116CommanderId, number>;
  const wdlMatrix = {} as Record<D116CommanderId, Record<D116CommanderId, D113RecordWDL>>;
  for (const a of commanders) {
    wdlMatrix[a] = {} as Record<D116CommanderId, D113RecordWDL>;
    for (const b of commanders) {
      wdlMatrix[a][b] = wdlMatrixRaw[a][b];
    }
  }

  // Per-seed summaries
  const perSeed: D116PerSeedSummary[] = seeds.map((seed) =>
    summarizePerSeed(
      seed,
      matches.filter((m) => m.seed === seed),
      commanders,
    ),
  );

  const seedsWonCount = new Map<D116CommanderId, number>();
  const seedsTop2Count = new Map<D116CommanderId, number>();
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

  // Aggregate per-commander stats & latency
  let decisiveMatches = 0;
  let drawMatches = 0;
  let totalDecisions = 0;
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;

  const cmdStats = new Map<
    D116CommanderId,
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

    const s0 = cmdStats.get(m.seat0 as D116CommanderId)!;
    const s1 = cmdStats.get(m.seat1 as D116CommanderId)!;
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

  const ladder: D116LadderRow[] = commanders
    .map((c) => {
      const profile = getD113CommanderProfile(c);
      const st = cmdStats.get(c)!;
      const denom = Math.max(1, st.n);
      return {
        rank: 0,
        commanderId: c,
        label: profile.label,
        paramCount: profile.paramCount,
        eloMle: eloMle[c],
        eloCi95: eloCiRaw[c],
        eloSequential: eloSeqRaw[c],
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

  // Full unique upper-triangular H2H matrix
  const h2hMatrix: D116HeadToHeadEntry[] = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = i + 1; j < commanders.length; j += 1) {
      h2hMatrix.push(computeH2HEntry(commanders[i], commanders[j], matches, eloMle));
    }
  }

  // Per-theater summaries
  const perTheater: D116PerTheaterSummary[] = theaters.map((theater) => {
    const tMatches = matches.filter((m) => m.theater === theater);
    const tEloRaw = computeBradleyTerryElo(commanders, tMatches, 1500);
    const tElo = {} as Record<D116CommanderId, number>;
    const tWr = {} as Record<D116CommanderId, number>;
    const tWdl = {} as Record<D116CommanderId, D113RecordWDL>;

    let tDecisive = 0;
    let tSeat0W = 0;
    let tSeat1W = 0;
    let tDeaths = 0;
    for (const c of commanders) {
      tElo[c] = tEloRaw[c];
      tWdl[c] = { wins: 0, draws: 0, losses: 0, matches: 0, winRate: 0, scoreRate: 0 };
    }
    for (const m of tMatches) {
      if (m.outcome !== 'draw') tDecisive += 1;
      if (m.outcome === 'seat0_win') tSeat0W += 1;
      else if (m.outcome === 'seat1_win') tSeat1W += 1;
      tDeaths += m.totalDeaths;

      const s0 = tWdl[m.seat0 as D116CommanderId];
      const s1 = tWdl[m.seat1 as D116CommanderId];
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
      matches: tMatches.length,
      decisiveMatches: tDecisive,
      seat0Bias: Number(((tSeat0W - tSeat1W) / denom).toFixed(4)),
      avgTotalDeaths: Number((tDeaths / denom).toFixed(1)),
      eloMle: tElo,
      winRates: tWr,
      wdl: tWdl,
    };
  });

  const digestSource = JSON.stringify({
    delivery: 116,
    seeds,
    commanders,
    theaters,
    matchDigests: matches.map((m) => [m.pairId, m.isSwapped, m.outcome, m.finalStateDigest]),
  });

  return {
    delivery: 116,
    name: '116-high-power-6seed-tournament',
    split: 'sealed',
    seedRange: { min: D116_SEALED_SEED_MIN, max: D116_SEALED_SEED_MAX },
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
    ladder,
    wdlMatrix,
    h2hMatrix,
    perSeed,
    perTheater,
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
