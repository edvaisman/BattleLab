import { getD93CommanderProfile } from './commanders.js';
import {
  buildWdlMatrix,
  computeBootstrapEloCi,
  computeBradleyTerryElo,
  computeLatencyStats,
  computeSequentialElo,
  computeSideSwapFairness,
} from './elo.js';
import { runLiveMatch } from './liveArena.js';
import {
  assertD93SeedInSplit,
  D93_DEFAULT_BOOTSTRAP_RESAMPLES,
  D93_DEFAULT_COMMANDERS,
  D93_DEFAULT_DECISION_INTERVAL_TICKS,
  D93_DEFAULT_MAX_TICKS,
  D93_DEFAULT_THEATERS,
  D93_DEV_SEED_MAX,
  D93_DEV_SEED_MIN,
  D93_SEALED_SEED_MAX,
  D93_SEALED_SEED_MIN,
  hashStringHex,
} from './seeds.js';
import type {
  D93CommanderId,
  D93EloRow,
  D93MatchResult,
  D93SeedSummary,
  D93Split,
  D93SplitReport,
  D93TheaterId,
  D93TheaterSummary,
} from './types.js';

export interface D93SplitTournamentConfig {
  split: D93Split;
  seeds: readonly number[];
  commanders?: readonly D93CommanderId[];
  theaters?: readonly D93TheaterId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
  bootstrapResamples?: number;
}

export interface D93SplitTournamentOutput {
  report: D93SplitReport;
  matches: D93MatchResult[];
}

export function runLiveSplitTournament(
  config: D93SplitTournamentConfig,
): D93SplitTournamentOutput {
  const commanders = [...(config.commanders ?? D93_DEFAULT_COMMANDERS)];
  const theaters = [...(config.theaters ?? D93_DEFAULT_THEATERS)];
  const maxTicks = config.maxTicks ?? D93_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    config.decisionIntervalTicks ?? D93_DEFAULT_DECISION_INTERVAL_TICKS;
  const decisionBudgetMs = config.decisionBudgetMs ?? 0.5;
  const bootstrapResamples = config.bootstrapResamples ?? D93_DEFAULT_BOOTSTRAP_RESAMPLES;

  for (const seed of config.seeds) {
    assertD93SeedInSplit(seed, config.split);
  }

  const matches: D93MatchResult[] = [];
  let pairCounter = 0;

  for (const theater of theaters) {
    for (const seed of config.seeds) {
      for (let i = 0; i < commanders.length; i += 1) {
        for (let j = i + 1; j < commanders.length; j += 1) {
          pairCounter += 1;
          const pairId = `${config.split}-${theater}-${seed}-p${pairCounter}`;
          const a = commanders[i];
          const b = commanders[j];

          matches.push(
            runLiveMatch({
              pairId,
              isSwapped: false,
              seed,
              split: config.split,
              theater,
              seat0: a,
              seat1: b,
              maxTicks,
              decisionIntervalTicks,
              decisionBudgetMs,
            }),
          );
          matches.push(
            runLiveMatch({
              pairId,
              isSwapped: true,
              seed,
              split: config.split,
              theater,
              seat0: b,
              seat1: a,
              maxTicks,
              decisionIntervalTicks,
              decisionBudgetMs,
            }),
          );
        }
      }
    }
  }

  const eloMle = computeBradleyTerryElo(commanders, matches, 1500);
  const eloCi95 = computeBootstrapEloCi(commanders, matches, {
    resamples: bootstrapResamples,
    baseElo: 1500,
    bootstrapSeed: config.split === 'dev' ? 161_093_001 : 161_893_002,
  });
  const eloSeq = computeSequentialElo(commanders, matches, 1500, 24);
  const wdlMatrix = buildWdlMatrix(commanders, matches);
  const sideSwapFairness = computeSideSwapFairness(commanders, matches);

  let totalDecisions = 0;
  let decisiveMatches = 0;
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;

  const latByCmd = new Map<D93CommanderId, number[]>();
  const statsByCmd = new Map<
    D93CommanderId,
    {
      wins: number;
      draws: number;
      losses: number;
      matches: number;
      scoreSum: number;
      s0W: number;
      s0N: number;
      s1W: number;
      s1N: number;
      consV: number;
      deadV: number;
      fogV: number;
      theaterW: Record<D93TheaterId, number>;
      theaterD: Record<D93TheaterId, number>;
      theaterL: Record<D93TheaterId, number>;
      theaterN: Record<D93TheaterId, number>;
    }
  >();

  for (const c of commanders) {
    latByCmd.set(c, []);
    statsByCmd.set(c, {
      wins: 0,
      draws: 0,
      losses: 0,
      matches: 0,
      scoreSum: 0,
      s0W: 0,
      s0N: 0,
      s1W: 0,
      s1N: 0,
      consV: 0,
      deadV: 0,
      fogV: 0,
      theaterW: { v3_contested_ridge: 0, v3_mixed_crossing: 0, v4_supply_lines: 0 },
      theaterD: { v3_contested_ridge: 0, v3_mixed_crossing: 0, v4_supply_lines: 0 },
      theaterL: { v3_contested_ridge: 0, v3_mixed_crossing: 0, v4_supply_lines: 0 },
      theaterN: { v3_contested_ridge: 0, v3_mixed_crossing: 0, v4_supply_lines: 0 },
    });
  }

  for (const m of matches) {
    totalDecisions += m.seat0Decisions + m.seat1Decisions;
    if (m.outcome !== 'draw') decisiveMatches += 1;
    conservationViolations += m.conservationViolations;
    trueDeadViolations += m.trueDeadViolations;
    fogLeakViolations += m.fogLeakViolations;

    const a = statsByCmd.get(m.seat0)!;
    const b = statsByCmd.get(m.seat1)!;
    latByCmd.get(m.seat0)!.push(...m.seat0LatenciesMs);
    latByCmd.get(m.seat1)!.push(...m.seat1LatenciesMs);

    a.matches += 1;
    b.matches += 1;
    a.s0N += 1;
    b.s1N += 1;
    a.scoreSum += m.seat0Score;
    b.scoreSum += m.seat1Score;
    a.theaterN[m.theater] += 1;
    b.theaterN[m.theater] += 1;
    a.consV += m.conservationViolations;
    b.consV += m.conservationViolations;
    a.deadV += m.trueDeadViolations;
    b.deadV += m.trueDeadViolations;
    a.fogV += m.fogLeakViolations;
    b.fogV += m.fogLeakViolations;

    if (m.outcome === 'seat0_win') {
      a.wins += 1;
      a.s0W += 1;
      a.theaterW[m.theater] += 1;
      b.losses += 1;
      b.theaterL[m.theater] += 1;
    } else if (m.outcome === 'seat1_win') {
      b.wins += 1;
      b.s1W += 1;
      b.theaterW[m.theater] += 1;
      a.losses += 1;
      a.theaterL[m.theater] += 1;
    } else {
      a.draws += 1;
      b.draws += 1;
      a.theaterD[m.theater] += 1;
      b.theaterD[m.theater] += 1;
    }
  }

  const ladderUnsorted: D93EloRow[] = commanders.map((id) => {
    const profile = getD93CommanderProfile(id);
    const st = statsByCmd.get(id)!;
    const denom = Math.max(1, st.matches);
    const r0 = st.s0N > 0 ? st.s0W / st.s0N : 0;
    const r1 = st.s1N > 0 ? st.s1W / st.s1N : 0;
    return {
      rank: 0,
      commanderId: id,
      label: profile.label,
      lineage: profile.lineage,
      paramCount: profile.paramCount,
      isNeuralTrained: profile.isNeuralTrained,
      eloMle: eloMle[id],
      eloCi95: eloCi95[id],
      eloSequential: eloSeq[id],
      wins: st.wins,
      draws: st.draws,
      losses: st.losses,
      matches: st.matches,
      winRate: Number((st.wins / denom).toFixed(4)),
      drawRate: Number((st.draws / denom).toFixed(4)),
      lossRate: Number((st.losses / denom).toFixed(4)),
      scoreRate: Number(((st.wins + 0.5 * st.draws) / denom).toFixed(4)),
      meanScore: Number((st.scoreSum / denom).toFixed(4)),
      winRateAsSeat0: Number(r0.toFixed(4)),
      winRateAsSeat1: Number(r1.toFixed(4)),
      seatBiasAbs: Number(Math.abs(r0 - r1).toFixed(4)),
      perTheaterWinRate: {
        v3_contested_ridge:
          st.theaterN.v3_contested_ridge > 0
            ? Number((st.theaterW.v3_contested_ridge / st.theaterN.v3_contested_ridge).toFixed(4))
            : 0,
        v3_mixed_crossing:
          st.theaterN.v3_mixed_crossing > 0
            ? Number((st.theaterW.v3_mixed_crossing / st.theaterN.v3_mixed_crossing).toFixed(4))
            : 0,
        v4_supply_lines:
          st.theaterN.v4_supply_lines > 0
            ? Number((st.theaterW.v4_supply_lines / st.theaterN.v4_supply_lines).toFixed(4))
            : 0,
      },
      perTheaterWdl: {
        v3_contested_ridge: {
          wins: st.theaterW.v3_contested_ridge,
          draws: st.theaterD.v3_contested_ridge,
          losses: st.theaterL.v3_contested_ridge,
        },
        v3_mixed_crossing: {
          wins: st.theaterW.v3_mixed_crossing,
          draws: st.theaterD.v3_mixed_crossing,
          losses: st.theaterL.v3_mixed_crossing,
        },
        v4_supply_lines: {
          wins: st.theaterW.v4_supply_lines,
          draws: st.theaterD.v4_supply_lines,
          losses: st.theaterL.v4_supply_lines,
        },
      },
      latency: computeLatencyStats(latByCmd.get(id)!, decisionBudgetMs),
      conservationViolations: st.consV,
      trueDeadViolations: st.deadV,
      fogLeakViolations: st.fogV,
    };
  });

  ladderUnsorted.sort((a, b) => b.eloMle - a.eloMle || b.winRate - a.winRate);
  ladderUnsorted.forEach((row, idx) => {
    row.rank = idx + 1;
  });

  const perTheater: D93TheaterSummary[] = theaters.map((theater, tIdx) => {
    const tm = matches.filter((m) => m.theater === theater);
    const tElo = computeBradleyTerryElo(commanders, tm, 1500);
    const tCi = computeBootstrapEloCi(commanders, tm, {
      resamples: bootstrapResamples,
      baseElo: 1500,
      bootstrapSeed: (config.split === 'dev' ? 161_193_000 : 161_993_000) + tIdx * 31,
    });
    let s0W = 0;
    let s1W = 0;
    let dr = 0;
    let dec = 0;
    let tickSum = 0;
    let deathSum = 0;
    let consV = 0;
    let deadV = 0;
    let fogV = 0;
    const winsMap = {} as Record<D93CommanderId, number>;
    const drawsMap = {} as Record<D93CommanderId, number>;
    const lossesMap = {} as Record<D93CommanderId, number>;
    const gamesMap = {} as Record<D93CommanderId, number>;
    for (const c of commanders) {
      winsMap[c] = 0;
      drawsMap[c] = 0;
      lossesMap[c] = 0;
      gamesMap[c] = 0;
    }
    for (const m of tm) {
      consV += m.conservationViolations;
      deadV += m.trueDeadViolations;
      fogV += m.fogLeakViolations;
      tickSum += m.ticksPlayed;
      deathSum += m.totalDeaths;
      gamesMap[m.seat0] += 1;
      gamesMap[m.seat1] += 1;
      if (m.outcome === 'seat0_win') {
        s0W += 1;
        dec += 1;
        winsMap[m.seat0] += 1;
        lossesMap[m.seat1] += 1;
      } else if (m.outcome === 'seat1_win') {
        s1W += 1;
        dec += 1;
        winsMap[m.seat1] += 1;
        lossesMap[m.seat0] += 1;
      } else {
        dr += 1;
        drawsMap[m.seat0] += 1;
        drawsMap[m.seat1] += 1;
      }
    }
    const winRates = {} as Record<D93CommanderId, number>;
    const wdl = {} as Record<D93CommanderId, { wins: number; draws: number; losses: number }>;
    for (const c of commanders) {
      winRates[c] =
        gamesMap[c] > 0 ? Number((winsMap[c] / gamesMap[c]).toFixed(4)) : 0;
      wdl[c] = { wins: winsMap[c], draws: drawsMap[c], losses: lossesMap[c] };
    }
    const denom = Math.max(1, tm.length);
    return {
      theater,
      matches: tm.length,
      decisiveMatches: dec,
      decisiveRate: Number((dec / denom).toFixed(4)),
      avgTicksPlayed: Number((tickSum / denom).toFixed(1)),
      avgTotalDeaths: Number((deathSum / denom).toFixed(1)),
      seat0Wins: s0W,
      seat1Wins: s1W,
      draws: dr,
      seat0Bias: Number(((s0W - s1W) / denom).toFixed(4)),
      conservationViolations: consV,
      trueDeadViolations: deadV,
      fogLeakViolations: fogV,
      winRates,
      wdl,
      eloMle: tElo,
      eloCi95: tCi,
    };
  });

  const perSeed: D93SeedSummary[] = config.seeds.map((seed) => {
    const sm = matches.filter((m) => m.seed === seed);
    const sElo = computeBradleyTerryElo(commanders, sm, 1500);
    let s0W = 0;
    let s1W = 0;
    let dec = 0;
    const winsMap = {} as Record<D93CommanderId, number>;
    const gamesMap = {} as Record<D93CommanderId, number>;
    for (const c of commanders) {
      winsMap[c] = 0;
      gamesMap[c] = 0;
    }
    for (const m of sm) {
      gamesMap[m.seat0] += 1;
      gamesMap[m.seat1] += 1;
      if (m.outcome === 'seat0_win') {
        s0W += 1;
        dec += 1;
        winsMap[m.seat0] += 1;
      } else if (m.outcome === 'seat1_win') {
        s1W += 1;
        dec += 1;
        winsMap[m.seat1] += 1;
      }
    }
    const winRates = {} as Record<D93CommanderId, number>;
    for (const c of commanders) {
      winRates[c] = gamesMap[c] > 0 ? Number((winsMap[c] / gamesMap[c]).toFixed(4)) : 0;
    }
    const denom = Math.max(1, sm.length);
    return {
      seed,
      matches: sm.length,
      decisiveMatches: dec,
      eloMle: sElo,
      winRates,
      seat0Bias: Number(((s0W - s1W) / denom).toFixed(4)),
    };
  });

  const reportDigest = hashStringHex(
    matches
      .map(
        (m) =>
          `${m.pairId}:${m.isSwapped ? 1 : 0}:${m.outcome}:${m.seat0Score}:${m.seat1Score}:${m.finalStateDigest}`,
      )
      .join('|'),
  );

  return {
    report: {
      split: config.split,
      seedStart: config.split === 'dev' ? D93_DEV_SEED_MIN : D93_SEALED_SEED_MIN,
      seedEnd: config.split === 'dev' ? D93_DEV_SEED_MAX : D93_SEALED_SEED_MAX,
      seedsUsed: [...config.seeds],
      commanders,
      theaters,
      maxTicksPerMatch: maxTicks,
      decisionIntervalTicks,
      bootstrapResamples,
      totalMatches: matches.length,
      decisiveMatches,
      decisiveRate: Number((decisiveMatches / Math.max(1, matches.length)).toFixed(4)),
      totalDecisions,
      conservationViolations,
      trueDeadViolations,
      fogLeakViolations,
      ladder: ladderUnsorted,
      wdlMatrix,
      sideSwapFairness,
      perTheater,
      perSeed,
      reportDigest,
    },
    matches,
  };
}
