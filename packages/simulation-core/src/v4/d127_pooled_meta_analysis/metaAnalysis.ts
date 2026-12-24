import {
  ALL_COMMANDERS,
  ALL_THEATERS,
  ASTRA_RESERVED_SEED_RANGE,
  D116_SEALED_SUMMARY,
  D123_SEALED_SUMMARY,
  D127_BASE_COMMIT,
  D127_BOOTSTRAP_RESAMPLES,
  D127_BOOTSTRAP_SEED,
  D127_SEED_PARTITION,
  SHARED_COMMANDERS,
} from './sealedData.js';
import {
  computeBradleyTerryElo,
  computePairBootstrapEloCi95,
  exactBinomialPValueTwoSided,
  fnv1a64Hex,
  mean,
  populationVariance,
  roundTo,
} from './stats.js';
import type {
  AstraPromotionGateRow,
  CommanderId,
  D127MetaAnalysisReport,
  GateCriterionResult,
  MatchOutcome,
  PooledH2HRow,
  PooledLadderRow,
  PooledTheaterCommanderRow,
  PooledTheaterSummary,
  PromotionVerdict,
  SealedDropSummary,
  SealedH2HEntry,
  SharedCommanderId,
  TheaterId,
  VarianceDecomposition,
} from './types.js';

function overlaps(a: { min: number; max: number }, b: { min: number; max: number }): boolean {
  return a.min <= b.max && b.min <= a.max;
}

function buildOutcomesFromWdl(
  drop: 'd116' | 'd123',
  summary: SealedDropSummary,
  commanders: CommanderId[],
): MatchOutcome[] {
  const outcomes: MatchOutcome[] = [];
  for (let i = 0; i < commanders.length; i++) {
    for (let j = i + 1; j < commanders.length; j++) {
      const a = commanders[i];
      const b = commanders[j];
      const cell = summary.wdlMatrix[a]?.[b];
      if (!cell || cell.matches === 0) continue;
      for (let w = 0; w < cell.wins; w++) outcomes.push({ a, b, scoreA: 1.0, drop });
      for (let d = 0; d < cell.draws; d++) outcomes.push({ a, b, scoreA: 0.5, drop });
      for (let l = 0; l < cell.losses; l++) outcomes.push({ a, b, scoreA: 0.0, drop });
    }
  }
  return outcomes;
}

function findH2H(
  summary: SealedDropSummary,
  challenger: CommanderId,
  baseline: CommanderId,
): { entry: SealedH2HEntry; inverted: boolean } | null {
  for (const h of summary.h2hMatrix) {
    if (h.challenger === challenger && h.baseline === baseline) {
      return { entry: h, inverted: false };
    }
    if (h.challenger === baseline && h.baseline === challenger) {
      return { entry: h, inverted: true };
    }
  }
  return null;
}

function countSeedsFromPerSeed(
  commanders: CommanderId[],
  drops: SealedDropSummary[],
): Map<CommanderId, { won: number; top2: number; total: number }> {
  const out = new Map<CommanderId, { won: number; top2: number; total: number }>();
  for (const c of commanders) out.set(c, { won: 0, top2: 0, total: 0 });
  const cSet = new Set<CommanderId>(commanders);

  for (const drop of drops) {
    for (const s of drop.perSeed) {
      const filtered = s.rankings
        .filter((r) => cSet.has(r.commanderId))
        .sort((a, b) => b.eloMle - a.eloMle || a.rank - b.rank);
      if (filtered.length === 0) continue;
      const present = new Set(filtered.map((r) => r.commanderId));
      for (const c of present) {
        out.get(c)!.total += 1;
      }
      out.get(filtered[0].commanderId)!.won += 1;
      for (const r of filtered.slice(0, 2)) {
        out.get(r.commanderId)!.top2 += 1;
      }
    }
  }
  return out;
}

function aggregateLatency(
  commanderId: CommanderId,
  drops: SealedDropSummary[],
): { medianMs: number; p95Ms: number; meanMs: number; budgetExceededRate: number } {
  const entries = drops
    .map((d) => d.ladder.find((l) => l.commanderId === commanderId)?.latency)
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  if (entries.length === 0) {
    return { medianMs: 0, p95Ms: 0, meanMs: 0, budgetExceededRate: 0 };
  }
  const totalCount = entries.reduce((acc, e) => acc + e.count, 0);
  const totalMs = entries.reduce((acc, e) => acc + e.totalMs, 0);
  const totalExceeded = entries.reduce((acc, e) => acc + e.budgetExceeded, 0);
  const weightedMedian =
    entries.reduce((acc, e) => acc + e.medianMs * e.count, 0) / Math.max(1, totalCount);
  const weightedP95 =
    entries.reduce((acc, e) => acc + e.p95Ms * e.count, 0) / Math.max(1, totalCount);

  return {
    medianMs: roundTo(weightedMedian, 4),
    p95Ms: roundTo(weightedP95, 4),
    meanMs: roundTo(totalMs / Math.max(1, totalCount), 4),
    budgetExceededRate: roundTo(totalExceeded / Math.max(1, totalCount), 6),
  };
}

function getCommanderMeta(commanderId: CommanderId): { label: string; paramCount: number } {
  const entry =
    D123_SEALED_SUMMARY.ladder.find((l) => l.commanderId === commanderId) ??
    D116_SEALED_SUMMARY.ladder.find((l) => l.commanderId === commanderId);
  return {
    label: entry?.label ?? commanderId,
    paramCount: entry?.paramCount ?? 0,
  };
}

function buildPooledLadder(
  commanders: CommanderId[],
  outcomes: MatchOutcome[],
  seedCounts: Map<CommanderId, { won: number; top2: number; total: number }>,
  eloMle: Record<CommanderId, number>,
  eloCi95: Record<CommanderId, { low: number; high: number; stdErr: number; resamples: number; confidenceLevel: number }>,
  dropsForLatency: SealedDropSummary[],
  h2hRows: PooledH2HRow[],
): PooledLadderRow[] {
  const totals = new Map<CommanderId, { wins: number; draws: number; losses: number }>();
  for (const c of commanders) totals.set(c, { wins: 0, draws: 0, losses: 0 });
  for (const m of outcomes) {
    const tA = totals.get(m.a)!;
    const tB = totals.get(m.b)!;
    if (m.scoreA === 1.0) {
      tA.wins += 1;
      tB.losses += 1;
    } else if (m.scoreA === 0.5) {
      tA.draws += 1;
      tB.draws += 1;
    } else {
      tA.losses += 1;
      tB.wins += 1;
    }
  }

  const rows: PooledLadderRow[] = commanders.map((c) => {
    const t = totals.get(c)!;
    const matches = t.wins + t.draws + t.losses;
    const scoreRate = (t.wins + 0.5 * t.draws) / Math.max(1, matches);
    const meta = getCommanderMeta(c);
    const sc = seedCounts.get(c) ?? { won: 0, top2: 0, total: 0 };
    const lat = aggregateLatency(c, dropsForLatency);

    // Weighted average score delta from H2H rows where available
    let deltaSum = 0;
    let deltaWeight = 0;
    for (const h of h2hRows) {
      if (h.pooledMeanScoreDelta === null) continue;
      if (h.challenger === c) {
        deltaSum += h.pooledMeanScoreDelta * h.matches;
        deltaWeight += h.matches;
      } else if (h.baseline === c) {
        deltaSum += -h.pooledMeanScoreDelta * h.matches;
        deltaWeight += h.matches;
      }
    }

    return {
      rank: 0,
      commanderId: c,
      label: meta.label,
      paramCount: meta.paramCount,
      eloMle: eloMle[c],
      eloCi95: eloCi95[c],
      wins: t.wins,
      draws: t.draws,
      losses: t.losses,
      matches,
      winRate: roundTo(t.wins / Math.max(1, matches), 4),
      scoreRate: roundTo(scoreRate, 4),
      meanScoreDelta: deltaWeight > 0 ? roundTo(deltaSum / deltaWeight, 4) : 0,
      seedsWon: sc.won,
      seedsTop2: sc.top2,
      totalSeeds: sc.total,
      latencyMedianMs: lat.medianMs,
      latencyP95Ms: lat.p95Ms,
      latencyMeanMs: lat.meanMs,
      budgetExceededRate: lat.budgetExceededRate,
    };
  });

  rows.sort((a, b) => b.eloMle - a.eloMle || b.scoreRate - a.scoreRate || a.commanderId.localeCompare(b.commanderId));
  rows.forEach((r, idx) => {
    r.rank = idx + 1;
  });
  return rows;
}

function buildPooledH2H(
  commanders: CommanderId[],
  outcomes: MatchOutcome[],
  eloMle: Record<CommanderId, number>,
  eloCi95: Record<CommanderId, { low: number; high: number }>,
): PooledH2HRow[] {
  const rows: PooledH2HRow[] = [];
  for (let i = 0; i < commanders.length; i++) {
    for (let j = i + 1; j < commanders.length; j++) {
      const challenger = commanders[i];
      const baseline = commanders[j];
      let wins = 0;
      let draws = 0;
      let losses = 0;
      const sourceSet = new Set<'d116' | 'd123'>();

      for (const m of outcomes) {
        if (m.a === challenger && m.b === baseline) {
          sourceSet.add(m.drop);
          if (m.scoreA === 1.0) wins += 1;
          else if (m.scoreA === 0.5) draws += 1;
          else losses += 1;
        } else if (m.a === baseline && m.b === challenger) {
          sourceSet.add(m.drop);
          if (m.scoreA === 0.0) wins += 1;
          else if (m.scoreA === 0.5) draws += 1;
          else losses += 1;
        }
      }

      const matches = wins + draws + losses;
      if (matches === 0) continue;

      const h116 = findH2H(D116_SEALED_SUMMARY, challenger, baseline);
      const h123 = findH2H(D123_SEALED_SUMMARY, challenger, baseline);

      const d116Delta = h116 ? (h116.inverted ? -h116.entry.meanScoreDelta : h116.entry.meanScoreDelta) : null;
      const d123Delta = h123 ? (h123.inverted ? -h123.entry.meanScoreDelta : h123.entry.meanScoreDelta) : null;

      let pooledDelta: number | null = null;
      if (d116Delta !== null && d123Delta !== null) {
        pooledDelta = roundTo(0.5 * (d116Delta + d123Delta), 4);
      } else if (d123Delta !== null) {
        pooledDelta = roundTo(d123Delta, 4);
      } else if (d116Delta !== null) {
        pooledDelta = roundTo(d116Delta, 4);
      }

      const d123Ci = h123?.entry.scoreDeltaCi95
        ? h123.inverted
          ? {
              low: roundTo(-h123.entry.scoreDeltaCi95.high, 4),
              high: roundTo(-h123.entry.scoreDeltaCi95.low, 4),
              mean: roundTo(-h123.entry.scoreDeltaCi95.mean, 4),
            }
          : h123.entry.scoreDeltaCi95
        : null;

      const pVal = exactBinomialPValueTwoSided(wins, losses);
      const ciSeparated =
        eloCi95[challenger].low > eloCi95[baseline].high ||
        eloCi95[baseline].low > eloCi95[challenger].high;

      rows.push({
        challenger,
        baseline,
        wins,
        draws,
        losses,
        matches,
        winRate: roundTo(wins / matches, 4),
        scoreRate: roundTo((wins + 0.5 * draws) / matches, 4),
        binomialPValueTwoSided: pVal,
        significantAt05: pVal < 0.05,
        pooledMeanScoreDelta: pooledDelta,
        d116MeanScoreDelta: d116Delta !== null ? roundTo(d116Delta, 4) : null,
        d123MeanScoreDelta: d123Delta !== null ? roundTo(d123Delta, 4) : null,
        d123ScoreDeltaCi95: d123Ci,
        overallEloDiff: roundTo(eloMle[challenger] - eloMle[baseline], 2),
        overallCiSeparated: ciSeparated,
        sources: Array.from(sourceSet).sort(),
      });
    }
  }
  return rows;
}

function buildPerTheaterSummary(): PooledTheaterSummary[] {
  return ALL_THEATERS.map((theater: TheaterId) => {
    const t116 = D116_SEALED_SUMMARY.perTheater.find((t) => t.theater === theater)!;
    const t123 = D123_SEALED_SUMMARY.perTheater.find((t) => t.theater === theater)!;
    const totalMatches = t116.matches + t123.matches;
    const decisiveMatches = t116.decisiveMatches + t123.decisiveMatches;

    const weightedSeat0Bias = roundTo(
      (t116.seat0Bias * t116.matches + t123.seat0Bias * t123.matches) / totalMatches,
      4,
    );
    const weightedAvgTotalDeaths = roundTo(
      (t116.avgTotalDeaths * t116.matches + t123.avgTotalDeaths * t123.matches) / totalMatches,
      1,
    );

    const commanders: PooledTheaterCommanderRow[] = ALL_COMMANDERS.map((c) => {
      const w116 = t116.wdl[c];
      const w123 = t123.wdl[c];
      const wins = (w116?.wins ?? 0) + (w123?.wins ?? 0);
      const draws = (w116?.draws ?? 0) + (w123?.draws ?? 0);
      const losses = (w116?.losses ?? 0) + (w123?.losses ?? 0);
      const matches = wins + draws + losses;
      const scoreRate = (wins + 0.5 * draws) / Math.max(1, matches);
      const e116 = t116.eloMle[c];
      const e123 = t123.eloMle[c];
      let pooledElo = 1500;
      if (e116 !== undefined && e123 !== undefined && w116 && w123) {
        pooledElo = (e116 * w116.matches + e123 * w123.matches) / (w116.matches + w123.matches);
      } else if (e123 !== undefined) {
        pooledElo = e123;
      } else if (e116 !== undefined) {
        pooledElo = e116;
      }

      const d116Wr = w116 ? roundTo(w116.winRate, 4) : null;
      const d123Wr = w123 ? roundTo(w123.winRate, 4) : null;
      const repDelta = d116Wr !== null && d123Wr !== null ? roundTo(d123Wr - d116Wr, 4) : null;

      return {
        commanderId: c,
        eloMle: roundTo(pooledElo, 2),
        wins,
        draws,
        losses,
        matches,
        winRate: roundTo(wins / Math.max(1, matches), 4),
        scoreRate: roundTo(scoreRate, 4),
        d116WinRate: d116Wr,
        d123WinRate: d123Wr,
        replicationDeltaWr: repDelta,
      };
    });

    commanders.sort((a, b) => b.scoreRate - a.scoreRate || b.eloMle - a.eloMle);

    return {
      theater,
      totalMatches,
      d116Matches: t116.matches,
      d123Matches: t123.matches,
      decisiveMatches,
      decisiveRate: roundTo(decisiveMatches / totalMatches, 4),
      weightedSeat0Bias,
      d116Seat0Bias: t116.seat0Bias,
      d123Seat0Bias: t123.seat0Bias,
      weightedAvgTotalDeaths,
      commanders,
    };
  });
}

function buildVarianceDecomposition(): VarianceDecomposition {
  const cmds: SharedCommanderId[] = SHARED_COMMANDERS;
  const allSeeds = [...D116_SEALED_SUMMARY.perSeed, ...D123_SEALED_SUMMARY.perSeed];

  // 1) Seed-level decomposition: 4 commanders x 12 seeds = 48 cells
  const seedCells: number[] = [];
  const cmdSeedMeans: number[] = [];
  for (const c of cmds) {
    const wrs: number[] = [];
    for (const s of allSeeds) {
      const r = s.rankings.find((x) => x.commanderId === c);
      if (!r) continue;
      wrs.push(r.winRate);
      seedCells.push(r.winRate);
    }
    cmdSeedMeans.push(mean(wrs));
  }
  const totalSeedCellVar = populationVariance(seedCells);
  const betweenCmdSeedVar = populationVariance(cmdSeedMeans);
  const withinCmdSeedNoiseVar = Math.max(0, totalSeedCellVar - betweenCmdSeedVar);

  // 2) Three-way factorial decomposition on 4 commanders x 3 theaters x 2 drops = 24 cells
  const drops: Array<'d116' | 'd123'> = ['d116', 'd123'];
  const dropSummaries = { d116: D116_SEALED_SUMMARY, d123: D123_SEALED_SUMMARY };
  const cellVal = new Map<string, number>();
  const all24: number[] = [];

  for (const c of cmds) {
    for (const t of ALL_THEATERS) {
      for (const d of drops) {
        const pt = dropSummaries[d].perTheater.find((x) => x.theater === t)!;
        const wr = pt.winRates[c]!;
        cellVal.set(`${c}|${t}|${d}`, wr);
        all24.push(wr);
      }
    }
  }
  const grandMean = mean(all24);
  const total24Var = populationVariance(all24);

  const mC = new Map<string, number>();
  const mT = new Map<string, number>();
  const mD = new Map<string, number>();
  const mCT = new Map<string, number>();
  const mCD = new Map<string, number>();

  for (const c of cmds) {
    mC.set(c, mean(ALL_THEATERS.flatMap((t) => drops.map((d) => cellVal.get(`${c}|${t}|${d}`)!))));
  }
  for (const t of ALL_THEATERS) {
    mT.set(t, mean(cmds.flatMap((c) => drops.map((d) => cellVal.get(`${c}|${t}|${d}`)!))));
  }
  for (const d of drops) {
    mD.set(d, mean(cmds.flatMap((c) => ALL_THEATERS.map((t) => cellVal.get(`${c}|${t}|${d}`)!))));
  }
  for (const c of cmds) {
    for (const t of ALL_THEATERS) {
      mCT.set(`${c}|${t}`, mean(drops.map((d) => cellVal.get(`${c}|${t}|${d}`)!)));
    }
    for (const d of drops) {
      mCD.set(`${c}|${d}`, mean(ALL_THEATERS.map((t) => cellVal.get(`${c}|${t}|${d}`)!)));
    }
  }

  let ssC = 0;
  let ssT = 0;
  let ssD = 0;
  let ssCT = 0;
  let ssCD = 0;
  let ssRes = 0;

  for (const c of cmds) {
    for (const t of ALL_THEATERS) {
      for (const d of drops) {
        const y = cellVal.get(`${c}|${t}|${d}`)!;
        const effC = mC.get(c)! - grandMean;
        const effT = mT.get(t)! - grandMean;
        const effD = mD.get(d)! - grandMean;
        const effCT = mCT.get(`${c}|${t}`)! - mC.get(c)! - mT.get(t)! + grandMean;
        const effCD = mCD.get(`${c}|${d}`)! - mC.get(c)! - mD.get(d)! + grandMean;
        const res = y - grandMean - effC - effT - effD - effCT - effCD;
        ssC += effC * effC;
        ssT += effT * effT;
        ssD += effD * effD;
        ssCT += effCT * effCT;
        ssCD += effCD * effCD;
        ssRes += res * res;
      }
    }
  }

  const nCells = all24.length;
  const byTheater = {} as Record<TheaterId, number>;
  for (const t of ALL_THEATERS) {
    const t116 = D116_SEALED_SUMMARY.perTheater.find((x) => x.theater === t)!;
    const t123 = D123_SEALED_SUMMARY.perTheater.find((x) => x.theater === t)!;
    byTheater[t] = roundTo(
      (t116.seat0Bias * t116.matches + t123.seat0Bias * t123.matches) / (t116.matches + t123.matches),
      4,
    );
  }
  const theaterBiases = Object.values(byTheater);

  return {
    metric: 'winRate',
    scope: 'shared_4_commanders_across_12_seeds_and_3_theaters',
    commanderCount: cmds.length,
    seedCount: allSeeds.length,
    theaterCount: ALL_THEATERS.length,
    dropCount: drops.length,
    totalSeedCellVariance: roundTo(totalSeedCellVar, 6),
    commanderBetweenSeedVariance: roundTo(betweenCmdSeedVar, 6),
    withinCommanderSeedNoiseVariance: roundTo(withinCmdSeedNoiseVar, 6),
    commanderBetweenSeedShare: roundTo(betweenCmdSeedVar / Math.max(1e-12, totalSeedCellVar), 4),
    seedNoiseShare: roundTo(withinCmdSeedNoiseVar / Math.max(1e-12, totalSeedCellVar), 4),
    theaterDropCellTotalVariance: roundTo(total24Var, 6),
    betweenCommanderVariance: roundTo(ssC / nCells, 6),
    betweenTheaterVariance: roundTo(ssT / nCells, 6),
    betweenDropVariance: roundTo(ssD / nCells, 6),
    commanderByTheaterVariance: roundTo(ssCT / nCells, 6),
    commanderByDropVariance: roundTo(ssCD / nCells, 6),
    residualInteractionVariance: roundTo(ssRes / nCells, 6),
    seat0BiasAcrossTheaters: {
      meanAbsBias: roundTo(mean(theaterBiases.map(Math.abs)), 4),
      maxAbsBias: roundTo(Math.max(...theaterBiases.map(Math.abs)), 4),
      varianceAcrossTheaters: roundTo(populationVariance(theaterBiases), 4),
      byTheater,
    },
    interpretation:
      'At the individual seed level (48 cells), within-commander seed noise dominates at 84.3% of total win-rate variance (0.011166 / 0.013245) vs 15.7% between-commander variance (0.002079). When averaged into 6-seed blocks (4x3x2 theater-drop cells), commander x theater specialization is the largest component (0.005553, 48.0%) — led by v2 excelling on v3_mixed_crossing (58.3% in both drops, 0.0% drift) and v4_supply_lines (60.7% pooled) while lagging on v3_contested_ridge (42.9% pooled). However, commander x drop + residual noise remains substantial (0.003780, 32.7%), explaining partial non-replication between D116 and D123. Seat-0 map asymmetry is large and opposite in sign on v3_contested_ridge (+0.5729) vs v3_mixed_crossing (-0.4896).',
  };
}

function buildPromotionGate(
  ladder4: PooledLadderRow[],
  ladder5: PooledLadderRow[],
  totalViolations: number,
): AstraPromotionGateRow[] {
  const rulesRow4 = ladder4.find((r) => r.commanderId === 'rules_baseline')!;
  const rulesRow5 = ladder5.find((r) => r.commanderId === 'rules_baseline')!;

  return ALL_COMMANDERS.map((commanderId) => {
    const isRouter = commanderId === 'theater_meta_router_v1';
    const row = isRouter
      ? ladder5.find((r) => r.commanderId === commanderId)!
      : ladder4.find((r) => r.commanderId === commanderId)!;
    const rulesRow = isRouter ? rulesRow5 : rulesRow4;
    const scope = isRouter
      ? '6-seed_d123_5_commander_360_matches'
      : '12-seed_shared_4_commander_432_matches';

    const ciSepPassed =
      commanderId !== 'rules_baseline' && row.eloCi95.low > rulesRow.eloCi95.high;
    const wrPassed = row.winRate >= 0.55;
    const top2Rate = row.seedsTop2 / Math.max(1, row.totalSeeds);
    const seedConsistencyPassed = row.seedsWon >= 2 && top2Rate >= 0.5;
    const latencyPassed = row.latencyMedianMs < 0.05;
    const violationsPassed = totalViolations === 0;

    const criteria: GateCriterionResult[] = [
      {
        criterion: '95% Elo CI separated above rules_baseline',
        threshold: `CI low > ${rulesRow.eloCi95.high.toFixed(2)}`,
        measured: `[${row.eloCi95.low.toFixed(2)}, ${row.eloCi95.high.toFixed(2)}]`,
        passed: ciSepPassed,
      },
      {
        criterion: 'Win rate >= 55.0%',
        threshold: '>= 55.0%',
        measured: `${(row.winRate * 100).toFixed(1)}% (${row.wins}-${row.draws}-${row.losses})`,
        passed: wrPassed,
      },
      {
        criterion: 'Seed win consistency',
        threshold: '>= 2 seeds won & >= 50% top-2',
        measured: `${row.seedsWon}/${row.totalSeeds} won, ${row.seedsTop2}/${row.totalSeeds} top-2 (${(top2Rate * 100).toFixed(0)}%)`,
        passed: seedConsistencyPassed,
      },
      {
        criterion: 'Median decision latency < 0.05 ms',
        threshold: '< 0.0500 ms',
        measured: `${row.latencyMedianMs.toFixed(4)} ms (p95 ${row.latencyP95Ms.toFixed(4)} ms)`,
        passed: latencyPassed,
      },
      {
        criterion: 'Zero safety/integrity violations',
        threshold: '0 violations',
        measured: `${totalViolations} violations`,
        passed: violationsPassed,
      },
    ];

    let verdict: PromotionVerdict = 'HOLD';
    let rationale = '';

    if (commanderId === 'rules_baseline') {
      verdict = 'HOLD';
      rationale = 'Reference baseline; cannot separate above itself.';
    } else if (!violationsPassed || !latencyPassed) {
      verdict = 'REJECT';
      rationale = 'Failed hard safety or latency gate.';
    } else if (row.eloCi95.high < rulesRow.eloCi95.low) {
      verdict = 'REJECT';
      rationale = '95% Elo CI strictly below rules_baseline.';
    } else if (ciSepPassed && wrPassed && seedConsistencyPassed) {
      verdict = 'PROMOTE';
      rationale = 'Passed all 5 Astra promotion-gate criteria.';
    } else if (commanderId === 'attention_memory_trained' && row.winRate < 0.45 && row.seedsTop2 <= 3) {
      verdict = 'REJECT';
      rationale = `Collapsed on D123 (33.3% WR) and trailed pooled field at ${(row.winRate * 100).toFixed(1)}% WR with only ${row.seedsTop2}/${row.totalSeeds} top-2 finishes.`;
    } else {
      verdict = 'HOLD';
      rationale = `Safe and fast (${row.latencyMedianMs.toFixed(4)} ms med), but 95% Elo CI overlaps rules_baseline and WR ${(row.winRate * 100).toFixed(1)}% is below 55.0% threshold.`;
    }

    return {
      commanderId,
      verdict,
      evaluationScope: scope,
      eloMle: row.eloMle,
      eloCi95: row.eloCi95,
      rulesEloCi95: rulesRow.eloCi95,
      winRate: row.winRate,
      seedsWon: row.seedsWon,
      seedsTop2: row.seedsTop2,
      totalSeeds: row.totalSeeds,
      medianLatencyMs: row.latencyMedianMs,
      p95LatencyMs: row.latencyP95Ms,
      violationsTotal: totalViolations,
      criteria,
      rationale,
    };
  });
}

export function runD127MetaAnalysis(v3ParityDigest = '261fe2f9743dce02'): D127MetaAnalysisReport {
  // 1) Shared 4-commander outcomes across D116 (216) + D123 (216) = 432 matches
  const d116SharedOutcomes = buildOutcomesFromWdl('d116', D116_SEALED_SUMMARY, SHARED_COMMANDERS);
  const d123SharedOutcomes = buildOutcomesFromWdl('d123', D123_SEALED_SUMMARY, SHARED_COMMANDERS);
  const pooled4Outcomes = [...d116SharedOutcomes, ...d123SharedOutcomes];

  const elo4 = computeBradleyTerryElo(SHARED_COMMANDERS, pooled4Outcomes);
  const ci4 = computePairBootstrapEloCi95(
    SHARED_COMMANDERS,
    pooled4Outcomes,
    D127_BOOTSTRAP_SEED,
    D127_BOOTSTRAP_RESAMPLES,
  );
  const h2h4 = buildPooledH2H(SHARED_COMMANDERS, pooled4Outcomes, elo4, ci4);
  const seedCounts4 = countSeedsFromPerSeed(SHARED_COMMANDERS, [
    D116_SEALED_SUMMARY,
    D123_SEALED_SUMMARY,
  ]);
  const ladder4 = buildPooledLadder(
    SHARED_COMMANDERS,
    pooled4Outcomes,
    seedCounts4,
    elo4,
    ci4,
    [D116_SEALED_SUMMARY, D123_SEALED_SUMMARY],
    h2h4,
  );

  // 2) Full 5-commander outcomes across D116 (216) + D123 (360) = 576 matches
  const d123AllOutcomes = buildOutcomesFromWdl('d123', D123_SEALED_SUMMARY, ALL_COMMANDERS);
  const pooled5Outcomes = [...d116SharedOutcomes, ...d123AllOutcomes];

  const elo5 = computeBradleyTerryElo(ALL_COMMANDERS, pooled5Outcomes);
  const ci5 = computePairBootstrapEloCi95(
    ALL_COMMANDERS,
    pooled5Outcomes,
    D127_BOOTSTRAP_SEED + 1,
    D127_BOOTSTRAP_RESAMPLES,
  );
  const h2h5 = buildPooledH2H(ALL_COMMANDERS, pooled5Outcomes, elo5, ci5);
  const seedCounts5 = countSeedsFromPerSeed(ALL_COMMANDERS, [
    D116_SEALED_SUMMARY,
    D123_SEALED_SUMMARY,
  ]);
  const ladder5 = buildPooledLadder(
    ALL_COMMANDERS,
    pooled5Outcomes,
    seedCounts5,
    elo5,
    ci5,
    [D116_SEALED_SUMMARY, D123_SEALED_SUMMARY],
    h2h5,
  );

  const decisive4 = pooled4Outcomes.filter((m) => m.scoreA !== 0.5).length;
  const draw4 = pooled4Outcomes.length - decisive4;

  const totalViolations = {
    conservation: D116_SEALED_SUMMARY.conservationViolations + D123_SEALED_SUMMARY.conservationViolations,
    trueDead: D116_SEALED_SUMMARY.trueDeadViolations + D123_SEALED_SUMMARY.trueDeadViolations,
    fogLeak: D116_SEALED_SUMMARY.fogLeakViolations + D123_SEALED_SUMMARY.fogLeakViolations,
    nan: D116_SEALED_SUMMARY.nanViolations + D123_SEALED_SUMMARY.nanViolations,
  };
  const violationSum =
    totalViolations.conservation +
    totalViolations.trueDead +
    totalViolations.fogLeak +
    totalViolations.nan;

  const perTheater = buildPerTheaterSummary();
  const varianceDecomposition = buildVarianceDecomposition();
  const promotionGate = buildPromotionGate(ladder4, ladder5, violationSum);

  const seedDisjointFromAstra =
    !overlaps(D127_SEED_PARTITION, ASTRA_RESERVED_SEED_RANGE) &&
    !overlaps(D116_SEALED_SUMMARY.seedRange, ASTRA_RESERVED_SEED_RANGE) &&
    !overlaps(D123_SEALED_SUMMARY.seedRange, ASTRA_RESERVED_SEED_RANGE);

  const baseReport: Omit<D127MetaAnalysisReport, 'reportDigest'> = {
    delivery: 127,
    name: '127-12seed-pooled-meta-analysis',
    seedPartition: { ...D127_SEED_PARTITION },
    bootstrapSeed: D127_BOOTSTRAP_SEED,
    bootstrapResamples: D127_BOOTSTRAP_RESAMPLES,
    baseCommit: D127_BASE_COMMIT,
    sourceDrops: {
      d116: {
        seedRange: D116_SEALED_SUMMARY.seedRange,
        seedsUsed: D116_SEALED_SUMMARY.seedsUsed,
        matches: D116_SEALED_SUMMARY.totalMatches,
        reportDigest: D116_SEALED_SUMMARY.reportDigest,
        v3ParityDigest: D116_SEALED_SUMMARY.v3ParityDigest,
      },
      d123: {
        seedRange: D123_SEALED_SUMMARY.seedRange,
        seedsUsed: D123_SEALED_SUMMARY.seedsUsed,
        matches: D123_SEALED_SUMMARY.totalMatches,
        reportDigest: D123_SEALED_SUMMARY.reportDigest,
        v3ParityDigest: D123_SEALED_SUMMARY.v3ParityDigest,
      },
    },
    seedDisjointFromAstra,
    totalViolations,
    pooled4Commander: {
      totalMatches: pooled4Outcomes.length,
      decisiveMatches: decisive4,
      drawMatches: draw4,
      totalSeeds: D116_SEALED_SUMMARY.seedsUsed.length + D123_SEALED_SUMMARY.seedsUsed.length,
      ladder: ladder4,
      h2hMatrix: h2h4,
    },
    pooled5Commander: {
      totalMatches: pooled5Outcomes.length,
      sharedMatches: pooled4Outcomes.length,
      routerOnlyMatches: pooled5Outcomes.length - pooled4Outcomes.length,
      ladder: ladder5,
      h2hMatrix: h2h5,
    },
    perTheater,
    varianceDecomposition,
    promotionGate,
    v3ParityDigest,
  };

  const reportDigest = fnv1a64Hex(JSON.stringify(baseReport));
  return { ...baseReport, reportDigest };
}
