import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  buildWdlMatrix,
  computeBootstrapEloCi,
  computeBradleyTerryElo,
  computeLatencyStats,
  computeSequentialElo,
  computeSideSwapFairness,
  D113_ATTENTION_V3_BUNDLE,
  D113_DEFAULT_BOOTSTRAP_RESAMPLES,
  D113_DEFAULT_COMMANDERS,
  D113_DEFAULT_DECISION_INTERVAL_TICKS,
  D113_DEFAULT_DEV_EVAL_SEEDS,
  D113_DEFAULT_MAX_TICKS,
  D113_DEFAULT_SEALED_EVAL_SEEDS,
  D113_DEFAULT_THEATERS,
  D113_DEV_SEED_MAX,
  D113_DEV_SEED_MIN,
  D113_SEALED_SEED_MAX,
  D113_SEALED_SEED_MIN,
  getD113CommanderProfile,
  hashStringHex,
  runLiveMatch,
  type D113CommanderId,
  type D113DirectH2HSummary,
  type D113EloRow,
  type D113MatchResult,
  type D113Split,
  type D113SplitReport,
  type D113TheaterSummary,
  type D97TheaterId,
} from '../../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';

function computeDirectH2H(
  matches: readonly D113MatchResult[],
  challenger: D113CommanderId,
  baseline: D113CommanderId,
  eloMle: Record<D113CommanderId, number>,
): D113DirectH2HSummary {
  const perTheater: D113DirectH2HSummary['perTheater'] = {
    v3_contested_ridge: { wins: 0, draws: 0, losses: 0, winRate: 0, meanScoreDelta: 0 },
    v3_mixed_crossing: { wins: 0, draws: 0, losses: 0, winRate: 0, meanScoreDelta: 0 },
    v4_supply_lines: { wins: 0, draws: 0, losses: 0, winRate: 0, meanScoreDelta: 0 },
  };
  const theaterDeltaSum: Record<D97TheaterId, number> = {
    v3_contested_ridge: 0,
    v3_mixed_crossing: 0,
    v4_supply_lines: 0,
  };
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let deltaSum = 0;
  for (const m of matches) {
    let chSeat: 0 | 1 | -1 = -1;
    if (m.seat0 === challenger && m.seat1 === baseline) chSeat = 0;
    else if (m.seat1 === challenger && m.seat0 === baseline) chSeat = 1;
    if (chSeat === -1) continue;
    const delta = chSeat === 0 ? m.seat0Score - m.seat1Score : m.seat1Score - m.seat0Score;
    deltaSum += delta;
    theaterDeltaSum[m.theater] += delta;
    const b = perTheater[m.theater];
    if (m.outcome === 'draw') {
      draws += 1;
      b.draws += 1;
    } else if (
      (chSeat === 0 && m.outcome === 'seat0_win') ||
      (chSeat === 1 && m.outcome === 'seat1_win')
    ) {
      wins += 1;
      b.wins += 1;
    } else {
      losses += 1;
      b.losses += 1;
    }
  }
  const total = wins + draws + losses;
  for (const t of D113_DEFAULT_THEATERS) {
    const b = perTheater[t];
    const tn = b.wins + b.draws + b.losses;
    b.winRate = tn > 0 ? Number((b.wins / tn).toFixed(4)) : 0;
    b.meanScoreDelta = tn > 0 ? Number((theaterDeltaSum[t] / tn).toFixed(4)) : 0;
  }
  return {
    challenger,
    baseline,
    matches: total,
    wins,
    draws,
    losses,
    winRate: total > 0 ? Number((wins / total).toFixed(4)) : 0,
    scoreRate: total > 0 ? Number(((wins + 0.5 * draws) / total).toFixed(4)) : 0,
    meanScoreDelta: total > 0 ? Number((deltaSum / total).toFixed(4)) : 0,
    eloDiffFromOverall: Number(((eloMle[challenger] ?? 1500) - (eloMle[baseline] ?? 1500)).toFixed(2)),
    perTheater,
  };
}

function summarizeSplit(split: D113Split, seeds: readonly number[], matches: readonly D113MatchResult[]): D113SplitReport {
  const commanders = D113_DEFAULT_COMMANDERS;
  const theaters = D113_DEFAULT_THEATERS;
  const boot = D113_DEFAULT_BOOTSTRAP_RESAMPLES;

  const eloMle = computeBradleyTerryElo(commanders, matches, 1500);
  const eloSeq = computeSequentialElo(commanders, matches, 1500, 24);
  const eloCi = computeBootstrapEloCi(commanders, matches, {
    resamples: boot,
    baseElo: 1500,
    bootstrapSeed: split === 'dev' ? 181130001 : 181130002,
    confidenceLevel: 0.95,
  });
  const wdlMatrix = buildWdlMatrix(commanders, matches);
  const sideSwapFairness = computeSideSwapFairness(commanders, matches);

  let decisiveMatches = 0;
  let totalDecisions = 0;
  let consV = 0;
  let deadV = 0;
  let fogV = 0;
  let nanV = 0;
  for (const m of matches) {
    if (m.outcome !== 'draw') decisiveMatches += 1;
    totalDecisions += m.seat0Decisions + m.seat1Decisions;
    consV += m.conservationViolations;
    deadV += m.trueDeadViolations;
    fogV += m.fogLeakViolations;
    nanV += m.nanViolations;
  }

  const ladder: D113EloRow[] = commanders.map((id) => {
    const profile = getD113CommanderProfile(id);
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let scoreSum = 0;
    let s0W = 0;
    let s0N = 0;
    let s1W = 0;
    let s1N = 0;
    let cV = 0;
    let dV = 0;
    let fV = 0;
    let nV = 0;
    const lats: number[] = [];
    const tw: Record<D97TheaterId, { wins: number; draws: number; losses: number }> = {
      v3_contested_ridge: { wins: 0, draws: 0, losses: 0 },
      v3_mixed_crossing: { wins: 0, draws: 0, losses: 0 },
      v4_supply_lines: { wins: 0, draws: 0, losses: 0 },
    };

    for (const m of matches) {
      if (m.seat0 !== id && m.seat1 !== id) continue;
      const is0 = m.seat0 === id;
      scoreSum += is0 ? m.seat0Score : m.seat1Score;
      lats.push(...(is0 ? m.seat0LatenciesMs : m.seat1LatenciesMs));
      cV += m.conservationViolations;
      dV += m.trueDeadViolations;
      fV += m.fogLeakViolations;
      nV += m.nanViolations;
      if (is0) s0N += 1;
      else s1N += 1;

      const bucket = tw[m.theater];
      if (m.outcome === 'draw') {
        draws += 1;
        bucket.draws += 1;
      } else if ((is0 && m.outcome === 'seat0_win') || (!is0 && m.outcome === 'seat1_win')) {
        wins += 1;
        bucket.wins += 1;
        if (is0) s0W += 1;
        else s1W += 1;
      } else {
        losses += 1;
        bucket.losses += 1;
      }
    }

    const total = wins + draws + losses;
    const wr0 = s0N > 0 ? s0W / s0N : 0;
    const wr1 = s1N > 0 ? s1W / s1N : 0;
    return {
      rank: 0,
      commanderId: id,
      label: profile.label,
      lineage: profile.lineage,
      paramCount: profile.paramCount,
      isNeuralTrained: profile.isNeuralTrained,
      eloMle: Number((eloMle[id] ?? 1500).toFixed(2)),
      eloCi95: eloCi[id],
      eloSequential: Number((eloSeq[id] ?? 1500).toFixed(2)),
      wins,
      draws,
      losses,
      matches: total,
      winRate: total > 0 ? Number((wins / total).toFixed(4)) : 0,
      drawRate: total > 0 ? Number((draws / total).toFixed(4)) : 0,
      lossRate: total > 0 ? Number((losses / total).toFixed(4)) : 0,
      scoreRate: total > 0 ? Number(((wins + 0.5 * draws) / total).toFixed(4)) : 0,
      meanScore: total > 0 ? Number((scoreSum / total).toFixed(4)) : 0,
      winRateAsSeat0: Number(wr0.toFixed(4)),
      winRateAsSeat1: Number(wr1.toFixed(4)),
      seatBiasAbs: Number(Math.abs(wr0 - wr1).toFixed(4)),
      perTheaterWinRate: {
        v3_contested_ridge: Number((tw.v3_contested_ridge.wins / Math.max(1, tw.v3_contested_ridge.wins + tw.v3_contested_ridge.draws + tw.v3_contested_ridge.losses)).toFixed(4)),
        v3_mixed_crossing: Number((tw.v3_mixed_crossing.wins / Math.max(1, tw.v3_mixed_crossing.wins + tw.v3_mixed_crossing.draws + tw.v3_mixed_crossing.losses)).toFixed(4)),
        v4_supply_lines: Number((tw.v4_supply_lines.wins / Math.max(1, tw.v4_supply_lines.wins + tw.v4_supply_lines.draws + tw.v4_supply_lines.losses)).toFixed(4)),
      },
      perTheaterWdl: tw,
      latency: computeLatencyStats(lats, 0.5),
      conservationViolations: cV,
      trueDeadViolations: dV,
      fogLeakViolations: fV,
      nanViolations: nV,
    };
  });

  ladder.sort((a, b) => b.eloMle - a.eloMle);
  ladder.forEach((r, idx) => { r.rank = idx + 1; });

  const perTheater: D113TheaterSummary[] = theaters.map((theater) => {
    const tm = matches.filter((m) => m.theater === theater);
    const tElo = computeBradleyTerryElo(commanders, tm, 1500);
    const tCi = computeBootstrapEloCi(commanders, tm, { resamples: boot, baseElo: 1500, bootstrapSeed: split === 'dev' ? 181131001 : 181131002, confidenceLevel: 0.95 });
    let tDec = 0;
    let tS0 = 0;
    let tS1 = 0;
    let tD = 0;
    let tTicks = 0;
    let tDeaths = 0;
    let tCons = 0;
    let tDead = 0;
    let tFog = 0;
    let tNan = 0;
    for (const m of tm) {
      if (m.outcome !== 'draw') tDec += 1;
      if (m.outcome === 'seat0_win') tS0 += 1;
      else if (m.outcome === 'seat1_win') tS1 += 1;
      else tD += 1;
      tTicks += m.ticksPlayed;
      tDeaths += m.totalDeaths;
      tCons += m.conservationViolations;
      tDead += m.trueDeadViolations;
      tFog += m.fogLeakViolations;
      tNan += m.nanViolations;
    }
    const winRates = {} as Record<D113CommanderId, number>;
    const wdl = {} as Record<D113CommanderId, { wins: number; draws: number; losses: number }>;
    for (const id of commanders) {
      let w = 0;
      let d = 0;
      let l = 0;
      for (const m of tm) {
        if (m.seat0 !== id && m.seat1 !== id) continue;
        const is0 = m.seat0 === id;
        if (m.outcome === 'draw') d += 1;
        else if ((is0 && m.outcome === 'seat0_win') || (!is0 && m.outcome === 'seat1_win')) w += 1;
        else l += 1;
      }
      wdl[id] = { wins: w, draws: d, losses: l };
      winRates[id] = Number((w / Math.max(1, w + d + l)).toFixed(4));
    }
    const tBias = tm.length > 0 ? Number(((tS0 - tS1) / tm.length).toFixed(4)) : 0;
    return {
      theater,
      matches: tm.length,
      decisiveMatches: tDec,
      decisiveRate: tm.length > 0 ? Number((tDec / tm.length).toFixed(4)) : 0,
      avgTicksPlayed: tm.length > 0 ? Number((tTicks / tm.length).toFixed(1)) : 0,
      avgTotalDeaths: tm.length > 0 ? Number((tDeaths / tm.length).toFixed(1)) : 0,
      seat0Wins: tS0,
      seat1Wins: tS1,
      draws: tD,
      seat0Bias: tBias,
      conservationViolations: tCons,
      trueDeadViolations: tDead,
      fogLeakViolations: tFog,
      nanViolations: tNan,
      winRates,
      wdl,
      eloMle: tElo,
      eloCi95: tCi,
    };
  });

  const digest = hashStringHex(matches.map((m) => m.finalStateDigest).join(','));

  return {
    split,
    seedStart: split === 'dev' ? D113_DEV_SEED_MIN : D113_SEALED_SEED_MIN,
    seedEnd: split === 'dev' ? D113_DEV_SEED_MAX : D113_SEALED_SEED_MAX,
    seedsUsed: [...seeds],
    commanders: [...commanders],
    theaters: [...theaters],
    maxTicksPerMatch: D113_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
    bootstrapResamples: boot,
    totalMatches: matches.length,
    decisiveMatches,
    decisiveRate: matches.length > 0 ? Number((decisiveMatches / matches.length).toFixed(4)) : 0,
    totalDecisions,
    conservationViolations: consV,
    trueDeadViolations: deadV,
    fogLeakViolations: fogV,
    nanViolations: nanV,
    ladder,
    wdlMatrix,
    h2hVsV2: computeDirectH2H(matches, 'attention_memory_v3', 'attention_memory_v2', eloMle),
    h2hVsV1: computeDirectH2H(matches, 'attention_memory_v3', 'attention_memory_trained', eloMle),
    h2hVsDistilled: computeDirectH2H(matches, 'attention_memory_v3', 'distilled_45k_v3', eloMle),
    h2hVsRules: computeDirectH2H(matches, 'attention_memory_v3', 'rules_baseline', eloMle),
    sideSwapFairness,
    perTheater,
    perSeed: [],
    reportDigest: digest,
  };
}

function fmtH2H(h: D113DirectH2HSummary): string {
  return `  H2H ${h.challenger} vs ${h.baseline}: ${h.wins}-${h.draws}-${h.losses} (${(h.winRate * 100).toFixed(1)}% WR, scoreRate=${(h.scoreRate * 100).toFixed(1)}%, meanScoreDelta=${h.meanScoreDelta.toFixed(4)}, overallEloDiff=${h.eloDiffFromOverall >= 0 ? '+' : ''}${h.eloDiffFromOverall.toFixed(2)})`;
}

function printSplitSummary(r: D113SplitReport): void {
  console.log(`\n=== D113 ${r.split.toUpperCase()} MULTI-SEED TOURNAMENT (1,600 ticks/match) ===`);
  console.log(
    `Seeds (${r.seedsUsed.length}): ${r.seedsUsed.join(', ')} | Matches: ${r.decisiveMatches}/${r.totalMatches} decisive (${(r.decisiveRate * 100).toFixed(1)}%) | Decisions: ${r.totalDecisions}`,
  );
  console.log(
    `Violations: conservation=${r.conservationViolations}, trueDead=${r.trueDeadViolations}, fogLeak=${r.fogLeakViolations}, nan=${r.nanViolations} | Seat-0 bias=${r.sideSwapFairness.seat0Bias.toFixed(4)} | Digest=${r.reportDigest}`,
  );
  console.log('Rank | Commander | Params | BT Elo [95% CI] | W-D-L | WR | Med ms | p95 ms');
  for (const row of r.ladder) {
    console.log(
      `${row.rank} | ${row.commanderId} | ${row.paramCount} | ${row.eloMle.toFixed(2)} [${row.eloCi95.low.toFixed(2)}, ${row.eloCi95.high.toFixed(2)}] | ${row.wins}-${row.draws}-${row.losses} | ${(row.winRate * 100).toFixed(1)}% | ${row.latency.medianMs.toFixed(4)} | ${row.latency.p95Ms.toFixed(4)}`,
    );
  }
  console.log(fmtH2H(r.h2hVsV2));
  console.log(fmtH2H(r.h2hVsV1));
  console.log(fmtH2H(r.h2hVsDistilled));
  console.log(fmtH2H(r.h2hVsRules));
  console.log('Per-Theater:');
  for (const t of r.perTheater) {
    const parts = r.commanders.map(
      (c) =>
        `${c}=${t.eloMle[c].toFixed(1)} (${(t.winRates[c] * 100).toFixed(1)}%, ${t.wdl[c].wins}-${t.wdl[c].draws}-${t.wdl[c].losses})`,
    );
    console.log(
      `  ${t.theater} (${t.decisiveMatches}/${t.matches}, bias=${t.seat0Bias.toFixed(4)}, avgDeaths=${t.avgTotalDeaths.toFixed(1)}): ${parts.join(' | ')}`,
    );
  }
}

function main(): void {
  const shardDir = resolve('../evidence/shards');
  const outDir = resolve('../evidence');

  // V3 parity check
  const paritySim = new BattleSimulation(contestedRidge(133000010), false);
  for (let i = 0; i < 200; i += 1) paritySim.step(undefined, false);
  const v3ParityDigest = paritySim.getStateDigest();
  console.log(`V3 parity contestedRidge(133000010) tick 200 digest: ${v3ParityDigest}`);
  if (v3ParityDigest !== '261fe2f9743dce02') {
    throw new Error(`V3 parity mismatch: ${v3ParityDigest}`);
  }

  // Deterministic replay check
  const r1 = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D113_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v3_contested_ridge',
    seat0: 'attention_memory_v3',
    seat1: 'attention_memory_v2',
    maxTicks: D113_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  const r2 = runLiveMatch({
    pairId: 'replay-check',
    isSwapped: false,
    seed: D113_DEFAULT_DEV_EVAL_SEEDS[0],
    split: 'dev',
    theater: 'v3_contested_ridge',
    seat0: 'attention_memory_v3',
    seat1: 'attention_memory_v2',
    maxTicks: D113_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D113_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  if (r1.finalStateDigest !== r2.finalStateDigest) {
    throw new Error(`Replay mismatch: ${r1.finalStateDigest} !== ${r2.finalStateDigest}`);
  }
  console.log(`Replay parity digest: ${r1.finalStateDigest} (EXACT MATCH)`);

  const devSeeds = D113_DEFAULT_DEV_EVAL_SEEDS.slice(0, 2);
  const sealedSeeds = D113_DEFAULT_SEALED_EVAL_SEEDS.slice(0, 2);
  const devMatches: D113MatchResult[] = [];
  for (let i = 0; i < devSeeds.length; i += 1) {
    const raw = JSON.parse(readFileSync(resolve(shardDir, `d113-dev-s${i}-${devSeeds[i]}.json`), 'utf8'));
    devMatches.push(...raw.matches);
  }
  const sealedMatches: D113MatchResult[] = [];
  for (let i = 0; i < sealedSeeds.length; i += 1) {
    const raw = JSON.parse(readFileSync(resolve(shardDir, `d113-sealed-s${i}-${sealedSeeds[i]}.json`), 'utf8'));
    sealedMatches.push(...raw.matches);
  }

  const devReport = summarizeSplit('dev', devSeeds, devMatches);
  const sealedReport = summarizeSplit('sealed', sealedSeeds, sealedMatches);
  printSplitSummary(devReport);
  printSplitSummary(sealedReport);

  const combined = {
    delivery: 113,
    name: '113-attention-memory-v3',
    v3ParityDigest,
    replayParityDigest: r1.finalStateDigest,
    attentionV3Meta: {
      version: D113_ATTENTION_V3_BUNDLE.version,
      warmStartDigest: D113_ATTENTION_V3_BUNDLE.warmStartDigest,
      weightDigest: D113_ATTENTION_V3_BUNDLE.weightDigest,
      paramCount: D113_ATTENTION_V3_BUNDLE.paramCount,
      selectedGeneration: D113_ATTENTION_V3_BUNDLE.selectedGeneration,
      totalEsMatchesRun: D113_ATTENTION_V3_BUNDLE.totalEsMatchesRun,
      sealedSeedsAccessed: D113_ATTENTION_V3_BUNDLE.sealedSeedsAccessed,
      baselineValidationFitness: D113_ATTENTION_V3_BUNDLE.baselineValidationFitness,
      selectedValidationFitness: D113_ATTENTION_V3_BUNDLE.selectedValidationFitness,
    },
    dev: devReport,
    sealed: sealedReport,
  };

  writeFileSync(resolve(outDir, 'd113-dev-report.json'), JSON.stringify(devReport, null, 2));
  writeFileSync(resolve(outDir, 'd113-sealed-report.json'), JSON.stringify(sealedReport, null, 2));
  writeFileSync(resolve(outDir, 'd113-multiseed-benchmark-report.json'), JSON.stringify(combined, null, 2));
  console.log(`\nWrote merged reports to ${outDir}`);
}

main();
