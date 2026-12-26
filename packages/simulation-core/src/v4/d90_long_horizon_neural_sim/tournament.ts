import { getD90CommanderProfile } from './commanders.js';
import {
  buildWdlMatrix,
  computeBradleyTerryElo,
  computeLatencyStats,
  computeSequentialElo,
  computeSideSwapFairness,
} from './elo.js';
import { runLiveMatch } from './liveArena.js';
import {
  assertD90SeedInSplit,
  D90_DEFAULT_COMMANDERS,
  D90_DEFAULT_DECISION_INTERVAL_TICKS,
  D90_DEFAULT_MAX_TICKS,
  D90_DEFAULT_THEATERS,
  D90_DEV_SEED_MAX,
  D90_DEV_SEED_MIN,
  D90_SEALED_SEED_MAX,
  D90_SEALED_SEED_MIN,
  hashStringHex,
} from './seeds.js';
import type {
  D90CommanderId,
  D90EloRow,
  D90MatchResult,
  D90Split,
  D90SplitReport,
  D90TheaterId,
  D90TheaterSummary,
} from './types.js';

export interface D90SplitTournamentConfig {
  split: D90Split;
  seeds: readonly number[];
  commanders?: readonly D90CommanderId[];
  theaters?: readonly D90TheaterId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  decisionBudgetMs?: number;
}

export interface D90SplitTournamentOutput {
  report: D90SplitReport;
  matches: D90MatchResult[];
}

export function runLiveSplitTournament(
  config: D90SplitTournamentConfig,
): D90SplitTournamentOutput {
  const commanders = [...(config.commanders ?? D90_DEFAULT_COMMANDERS)];
  const theaters = [...(config.theaters ?? D90_DEFAULT_THEATERS)];
  const maxTicks = config.maxTicks ?? D90_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    config.decisionIntervalTicks ?? D90_DEFAULT_DECISION_INTERVAL_TICKS;
  const decisionBudgetMs = config.decisionBudgetMs ?? 0.5;

  for (const seed of config.seeds) {
    assertD90SeedInSplit(seed, config.split);
  }

  const matches: D90MatchResult[] = [];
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
  const eloSeq = computeSequentialElo(commanders, matches, 1500, 24);
  const wdlMatrix = buildWdlMatrix(commanders, matches);
  const sideSwapFairness = computeSideSwapFairness(commanders, matches);

  let totalDecisions = 0;
  let decisiveMatches = 0;
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;

  const latByCmd = new Map<D90CommanderId, number[]>();
  const statsByCmd = new Map<
    D90CommanderId,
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
      theaterW: Record<D90TheaterId, number>;
      theaterN: Record<D90TheaterId, number>;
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
    } else if (m.outcome === 'seat1_win') {
      b.wins += 1;
      b.s1W += 1;
      b.theaterW[m.theater] += 1;
      a.losses += 1;
    } else {
      a.draws += 1;
      b.draws += 1;
    }
  }

  const ladderUnsorted: D90EloRow[] = commanders.map((id) => {
    const profile = getD90CommanderProfile(id);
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

  const perTheater: D90TheaterSummary[] = theaters.map((theater) => {
    const tm = matches.filter((m) => m.theater === theater);
    const tElo = computeBradleyTerryElo(commanders, tm, 1500);
    let s0W = 0;
    let s1W = 0;
    let dr = 0;
    let dec = 0;
    let tickSum = 0;
    let deathSum = 0;
    let consV = 0;
    let deadV = 0;
    let fogV = 0;
    const winsMap = {} as Record<D90CommanderId, number>;
    const gamesMap = {} as Record<D90CommanderId, number>;
    for (const c of commanders) {
      winsMap[c] = 0;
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
      } else if (m.outcome === 'seat1_win') {
        s1W += 1;
        dec += 1;
        winsMap[m.seat1] += 1;
      } else {
        dr += 1;
      }
    }
    const winRates = {} as Record<D90CommanderId, number>;
    for (const c of commanders) {
      winRates[c] =
        gamesMap[c] > 0 ? Number((winsMap[c] / gamesMap[c]).toFixed(4)) : 0;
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
      eloMle: tElo,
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
      seedStart: config.split === 'dev' ? D90_DEV_SEED_MIN : D90_SEALED_SEED_MIN,
      seedEnd: config.split === 'dev' ? D90_DEV_SEED_MAX : D90_SEALED_SEED_MAX,
      seedsUsed: [...config.seeds],
      commanders,
      theaters,
      maxTicksPerMatch: maxTicks,
      decisionIntervalTicks,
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
      reportDigest,
    },
    matches,
  };
}
