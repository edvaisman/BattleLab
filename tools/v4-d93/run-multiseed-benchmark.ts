import fs from 'node:fs';
import path from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  buildWdlMatrix,
  computeBootstrapEloCi,
  computeBradleyTerryElo,
  computeLatencyStats,
  computeSequentialElo,
  computeSideSwapFairness,
  D93_DEFAULT_BOOTSTRAP_RESAMPLES,
  D93_DEFAULT_COMMANDERS,
  D93_DEFAULT_DECISION_INTERVAL_TICKS,
  D93_DEFAULT_DEV_EVAL_SEEDS,
  D93_DEFAULT_MAX_TICKS,
  D93_DEFAULT_SEALED_EVAL_SEEDS,
  D93_DEFAULT_THEATERS,
  D93_DEV_SEED_MAX,
  D93_DEV_SEED_MIN,
  D93_DISTILLED_V3_BUNDLE,
  D93_SEALED_SEED_MAX,
  D93_SEALED_SEED_MIN,
  getD93CommanderProfile,
  hashStringHex,
  runLiveMatch,
  runLiveSplitTournament,
  type D93CommanderId,
  type D93EloRow,
  type D93MatchResult,
  type D93SeedSummary,
  type D93Split,
  type D93SplitReport,
  type D93TheaterId,
  type D93TheaterSummary,
} from '../../packages/simulation-core/src/v4/d93_multiseed_neural_v3/index.js';

function assembleSplitReport(
  split: D93Split,
  seeds: readonly number[],
  matches: readonly D93MatchResult[],
): D93SplitReport {
  const commanders = [...D93_DEFAULT_COMMANDERS];
  const theaters = [...D93_DEFAULT_THEATERS];
  const maxTicks = D93_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks = D93_DEFAULT_DECISION_INTERVAL_TICKS;
  const decisionBudgetMs = 0.5;
  const bootstrapResamples = D93_DEFAULT_BOOTSTRAP_RESAMPLES;

  const eloMle = computeBradleyTerryElo(commanders, matches, 1500);
  const eloCi95 = computeBootstrapEloCi(commanders, matches, {
    resamples: bootstrapResamples,
    baseElo: 1500,
    bootstrapSeed: split === 'dev' ? 161_093_001 : 161_893_002,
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
        v3_contested_ridge: Number(
          (st.theaterW.v3_contested_ridge / Math.max(1, st.theaterN.v3_contested_ridge)).toFixed(4),
        ),
        v3_mixed_crossing: Number(
          (st.theaterW.v3_mixed_crossing / Math.max(1, st.theaterN.v3_mixed_crossing)).toFixed(4),
        ),
        v4_supply_lines: Number(
          (st.theaterW.v4_supply_lines / Math.max(1, st.theaterN.v4_supply_lines)).toFixed(4),
        ),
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
      bootstrapSeed: (split === 'dev' ? 161_193_000 : 161_993_000) + tIdx * 31,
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
      winRates[c] = Number((winsMap[c] / Math.max(1, gamesMap[c])).toFixed(4));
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

  const perSeed: D93SeedSummary[] = seeds.map((seed) => {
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
      winRates[c] = Number((winsMap[c] / Math.max(1, gamesMap[c])).toFixed(4));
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
    split,
    seedStart: split === 'dev' ? D93_DEV_SEED_MIN : D93_SEALED_SEED_MIN,
    seedEnd: split === 'dev' ? D93_DEV_SEED_MAX : D93_SEALED_SEED_MAX,
    seedsUsed: [...seeds],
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
  };
}

function printReport(report: D93SplitReport): void {
  console.log(`\n=== D93 ${report.split.toUpperCase()} MULTI-SEED TOURNAMENT ===`);
  console.log(
    `Seeds (${report.seedsUsed.length}): ${report.seedsUsed.join(', ')} | Matches: ${report.decisiveMatches}/${report.totalMatches} decisive (${(report.decisiveRate * 100).toFixed(1)}%) | Decisions: ${report.totalDecisions}`,
  );
  console.log(
    `Violations: conservation=${report.conservationViolations}, trueDead=${report.trueDeadViolations}, fogLeak=${report.fogLeakViolations} | Seat-0 bias=${report.sideSwapFairness.seat0Bias.toFixed(4)} | Digest=${report.reportDigest}`,
  );
  console.log('Rank | Commander | Params | BT Elo [95% CI] | W-D-L | WR | Med ms | p95 ms');
  for (const r of report.ladder) {
    console.log(
      `${r.rank} | ${r.commanderId} | ${r.paramCount} | ${r.eloMle.toFixed(2)} [${r.eloCi95.low.toFixed(2)}, ${r.eloCi95.high.toFixed(2)}] | ${r.wins}-${r.draws}-${r.losses} | ${(r.winRate * 100).toFixed(1)}% | ${r.latency.medianMs.toFixed(4)} | ${r.latency.p95Ms.toFixed(4)}`,
    );
  }
  console.log('Per-Theater:');
  for (const t of report.perTheater) {
    const line = report.commanders
      .map(
        (c) =>
          `${c}=${t.eloMle[c].toFixed(1)} (${(t.winRates[c] * 100).toFixed(1)}%, ${t.wdl[c].wins}-${t.wdl[c].draws}-${t.wdl[c].losses})`,
      )
      .join(' | ');
    console.log(
      `  ${t.theater} (${t.decisiveMatches}/${t.matches}, bias=${t.seat0Bias.toFixed(4)}, avgDeaths=${t.avgTotalDeaths}): ${line}`,
    );
  }
  console.log('Per-Seed Elo:');
  for (const s of report.perSeed) {
    const line = report.commanders.map((c) => `${c}=${s.eloMle[c].toFixed(1)}`).join(' | ');
    console.log(`  seed ${s.seed} (${s.decisiveMatches}/${s.matches}, bias=${s.seat0Bias.toFixed(4)}): ${line}`);
  }
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return undefined;
}

function main(): void {
  const mode = getArg('--split') ?? 'all';
  const theaterArg = getArg('--theater') as D93TheaterId | undefined;
  const outDir = path.resolve(process.cwd(), 'evidence-d93');
  fs.mkdirSync(outDir, { recursive: true });

  if ((mode === 'dev' || mode === 'sealed') && theaterArg) {
    const seeds = mode === 'dev' ? D93_DEFAULT_DEV_EVAL_SEEDS : D93_DEFAULT_SEALED_EVAL_SEEDS;
    const out = runLiveSplitTournament({
      split: mode,
      seeds,
      commanders: D93_DEFAULT_COMMANDERS,
      theaters: [theaterArg],
      maxTicks: D93_DEFAULT_MAX_TICKS,
      decisionIntervalTicks: D93_DEFAULT_DECISION_INTERVAL_TICKS,
      bootstrapResamples: 200,
    });
    const filePath = path.join(outDir, `partial-${mode}-${theaterArg}.json`);
    fs.writeFileSync(filePath, JSON.stringify(out.matches), 'utf8');
    console.log(
      `Done ${mode}/${theaterArg}: ${out.report.decisiveMatches}/${out.report.totalMatches} decisive, digest=${out.report.reportDigest} -> ${filePath}`,
    );
    return;
  }

  if (mode === 'merge') {
    const devMatches: D93MatchResult[] = [];
    const sealedMatches: D93MatchResult[] = [];
    for (const theater of D93_DEFAULT_THEATERS) {
      devMatches.push(
        ...(JSON.parse(
          fs.readFileSync(path.join(outDir, `partial-dev-${theater}.json`), 'utf8'),
        ) as D93MatchResult[]),
      );
      sealedMatches.push(
        ...(JSON.parse(
          fs.readFileSync(path.join(outDir, `partial-sealed-${theater}.json`), 'utf8'),
        ) as D93MatchResult[]),
      );
    }

    const devReport = assembleSplitReport('dev', D93_DEFAULT_DEV_EVAL_SEEDS, devMatches);
    const sealedReport = assembleSplitReport('sealed', D93_DEFAULT_SEALED_EVAL_SEEDS, sealedMatches);
    printReport(devReport);
    printReport(sealedReport);

    const v3Sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let i = 0; i < 200; i += 1) v3Sim.step(undefined, false);
    const v3Digest = v3Sim.getStateDigest();
    console.log(`\nV3 Parity contestedRidge(133000010) tick 200 digest: ${v3Digest}`);

    const replayA = runLiveMatch({
      pairId: 'replay-check',
      isSwapped: false,
      seed: D93_DEFAULT_DEV_EVAL_SEEDS[0],
      split: 'dev',
      theater: 'v3_contested_ridge',
      seat0: 'distilled_45k_v3',
      seat1: 'rules_baseline',
      maxTicks: 400,
      decisionIntervalTicks: D93_DEFAULT_DECISION_INTERVAL_TICKS,
    });
    const replayB = runLiveMatch({
      pairId: 'replay-check',
      isSwapped: false,
      seed: D93_DEFAULT_DEV_EVAL_SEEDS[0],
      split: 'dev',
      theater: 'v3_contested_ridge',
      seat0: 'distilled_45k_v3',
      seat1: 'rules_baseline',
      maxTicks: 400,
      decisionIntervalTicks: D93_DEFAULT_DECISION_INTERVAL_TICKS,
    });
    const replayParity = replayA.finalStateDigest === replayB.finalStateDigest;
    console.log(
      `Deterministic Replay Parity: ${replayA.finalStateDigest} === ${replayB.finalStateDigest} (${replayParity ? 'PASS' : 'FAIL'})`,
    );

    const combined = {
      delivery: 93,
      seedPartition: '161000000-161999999',
      sealedPartition: '161850000-161999999',
      distilledV3Meta: {
        version: D93_DISTILLED_V3_BUNDLE.version,
        paramCount: D93_DISTILLED_V3_BUNDLE.paramCount,
        weightDigest: D93_DISTILLED_V3_BUNDLE.weightDigest,
        devCalibrationSeeds: D93_DISTILLED_V3_BUNDLE.devCalibrationSeeds,
        sealedSeedsAccessed: D93_DISTILLED_V3_BUNDLE.sealedSeedsAccessed,
        ridgeSampleWeight: D93_DISTILLED_V3_BUNDLE.ridgeSampleWeight,
        samplesCollected: D93_DISTILLED_V3_BUNDLE.samplesCollected,
        ridgeSamplesCollected: D93_DISTILLED_V3_BUNDLE.ridgeSamplesCollected,
        weightedSampleTotal: D93_DISTILLED_V3_BUNDLE.weightedSampleTotal,
        epochs: D93_DISTILLED_V3_BUNDLE.epochs,
        preCalibrationAgreement: D93_DISTILLED_V3_BUNDLE.preCalibrationAgreement,
        postCalibrationAgreement: D93_DISTILLED_V3_BUNDLE.postCalibrationAgreement,
        preRidgeAgreement: D93_DISTILLED_V3_BUNDLE.preRidgeAgreement,
        postRidgeAgreement: D93_DISTILLED_V3_BUNDLE.postRidgeAgreement,
      },
      v3ParityDigest: v3Digest,
      v3ParityExact: v3Digest === '261fe2f9743dce02',
      replayParityDigest: replayA.finalStateDigest,
      replayParityExact: replayParity,
      totalMatches: devReport.totalMatches + sealedReport.totalMatches,
      totalDecisions: devReport.totalDecisions + sealedReport.totalDecisions,
      dev: devReport,
      sealed: sealedReport,
    };

    fs.writeFileSync(path.join(outDir, 'd93-dev-report.json'), JSON.stringify(devReport, null, 2), 'utf8');
    fs.writeFileSync(
      path.join(outDir, 'd93-sealed-report.json'),
      JSON.stringify(sealedReport, null, 2),
      'utf8',
    );
    fs.writeFileSync(
      path.join(outDir, 'd93-multiseed-benchmark-report.json'),
      JSON.stringify(combined, null, 2),
      'utf8',
    );
    console.log(`\nWrote combined report to ${outDir}/d93-multiseed-benchmark-report.json`);
    return;
  }

  console.error('Usage: --split dev|sealed --theater <theater> | --split merge');
  process.exit(1);
}

main();
