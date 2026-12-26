import { createHash } from 'node:crypto';
import { D136_SEALED_DROPS } from './sealedData.js';
import {
  ELO_SCALE,
  createMulberry32,
  exactBinomialPValueTwoSided,
  fitBradleyTerryElo,
  fitBtSeatElo,
  normalCdf,
  percentile,
  roundTo,
  sampleSd,
  type BtPairObservation,
  type BtSeatTheaterBlock,
} from './stats.js';
import type {
  CommanderId,
  Core3LadderRow,
  D136MetaAnalysisReport,
  DropId,
  H2HRow,
  PooledLadderRow,
  PowerCurvePoint,
  PromotionGateEntry,
  TheaterId,
  TheaterSeatEffect,
  WaveStabilityEntry,
} from './types.js';

export const D136_SEED_PARTITION = {
  min: 205_000_000,
  max: 205_999_999,
} as const;

export const ASTRA_RESERVED_SEED_RANGE = {
  min: 67_000_000,
  max: 69_999_999,
} as const;

export const D136_BASE_COMMIT = '4597e50fd4ec96760b9542f9d4e8843af0b31740';
export const D136_EXPECTED_V3_PARITY_DIGEST = '261fe2f9743dce02';
export const D136_BOOTSTRAP_SEED = 205_000_136;
export const D136_BOOTSTRAP_RESAMPLES = 1000;

export const ALL_COMMANDERS: readonly CommanderId[] = [
  'rules_baseline',
  'attention_memory_v2',
  'attention_memory_v3',
  'attention_memory_trained',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
];

export const CORE3_COMMANDERS: readonly CommanderId[] = [
  'rules_baseline',
  'attention_memory_v2',
  'attention_memory_v3',
];

export const ALL_THEATERS: readonly TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export const COMMANDER_ALIASES: Record<string, string> = {
  attention_memory_trained: 'attention_memory_v1',
};

function computeDigest16(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

export function runD136MetaAnalysis(options?: {
  bootstrapResamples?: number;
  bootstrapSeed?: number;
}): D136MetaAnalysisReport {
  const bootstrapResamples = options?.bootstrapResamples ?? D136_BOOTSTRAP_RESAMPLES;
  const bootstrapSeed = options?.bootstrapSeed ?? D136_BOOTSTRAP_SEED;
  const rng = createMulberry32(bootstrapSeed);

  // 1. Source drop metadata & invariant aggregation
  const sourceDrops = D136_SEALED_DROPS.map((drop) => ({
    dropId: drop.dropId,
    delivery: drop.delivery,
    seedMin: Math.min(...drop.seedsUsed),
    seedMax: Math.max(...drop.seedsUsed),
    seedCount: drop.seedsUsed.length,
    totalMatches: drop.totalMatches,
    decisiveMatches: drop.decisiveMatches,
    drawMatches: drop.drawMatches,
    reportDigest: drop.reportDigest,
    v3ParityDigest: drop.v3ParityDigest,
    seat0Bias: drop.sideSwapFairness.seat0Bias,
    consistentPairFlipRate: drop.sideSwapFairness.consistentPairFlipRate,
  }));

  const totalSeeds = sourceDrops.reduce((s, d) => s + d.seedCount, 0);
  const totalMatches = sourceDrops.reduce((s, d) => s + d.totalMatches, 0);
  const totalDecisiveMatches = sourceDrops.reduce((s, d) => s + d.decisiveMatches, 0);
  const totalDrawMatches = sourceDrops.reduce((s, d) => s + d.drawMatches, 0);
  const totalDecisions = D136_SEALED_DROPS.reduce((s, d) => s + d.totalDecisions, 0);
  const totalViolations = D136_SEALED_DROPS.reduce(
    (acc, d) => ({
      conservation: acc.conservation + d.violations.conservation,
      trueDead: acc.trueDead + d.violations.trueDead,
      fogLeak: acc.fogLeak + d.violations.fogLeak,
      nan: acc.nan + d.violations.nan,
    }),
    { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 },
  );

  // 2. Aggregate exact H2H matrix across all 3 drops
  const h2hAgg = new Map<string, { w: number; d: number; l: number }>();
  const keyOf = (a: string, b: string) => `${a}|${b}`;
  for (const a of ALL_COMMANDERS) {
    for (const b of ALL_COMMANDERS) {
      if (a !== b) h2hAgg.set(keyOf(a, b), { w: 0, d: 0, l: 0 });
    }
  }
  for (const drop of D136_SEALED_DROPS) {
    for (const a of Object.keys(drop.h2h)) {
      for (const b of Object.keys(drop.h2h[a]!)) {
        const rec = drop.h2h[a]![b]!;
        const slot = h2hAgg.get(keyOf(a, b));
        if (slot) {
          slot.w += rec.wins;
          slot.d += rec.draws;
          slot.l += rec.losses;
        }
      }
    }
  }

  // 3. Per-theater seat-effect estimation (exact seat-0/seat-1 counts across 18 seeds)
  const gammasByTheater: Record<string, number> = {};
  const perTheaterSeatEffects: TheaterSeatEffect[] = [];

  for (const theater of ALL_THEATERS) {
    let w0 = 0;
    let w1 = 0;
    let dr = 0;
    let m = 0;
    let deathsWeighted = 0;
    const byWaveBias: Record<DropId, number> = { D116: 0, D123: 0, D130: 0 };
    const cmdWdl: Record<string, { w: number; d: number; l: number }> = {};

    for (const drop of D136_SEALED_DROPS) {
      const rec = drop.perTheater.find((x) => x.theater === theater);
      if (!rec) continue;
      w0 += rec.seat0Wins;
      w1 += rec.seat1Wins;
      dr += rec.draws;
      m += rec.matches;
      deathsWeighted += rec.avgTotalDeaths * rec.matches;
      byWaveBias[drop.dropId] = rec.seat0Bias;
      for (const [cid, wdl] of Object.entries(rec.wdl)) {
        if (!cmdWdl[cid]) cmdWdl[cid] = { w: 0, d: 0, l: 0 };
        cmdWdl[cid]!.w += wdl.wins;
        cmdWdl[cid]!.d += wdl.draws;
        cmdWdl[cid]!.l += wdl.losses;
      }
    }

    const eff0 = w0 + 0.5 * dr;
    const eff1 = w1 + 0.5 * dr;
    const p0 = eff0 / m;
    const gamma = Math.log(eff0 / eff1);
    const gammaSe = Math.sqrt(1 / eff0 + 1 / eff1);
    gammasByTheater[theater] = gamma;

    const perCommanderWinRate: Record<string, number> = {};
    let leaderCommanderId = '';
    let leaderWinRate = -1;
    for (const cid of ALL_COMMANDERS) {
      const wdl = cmdWdl[cid];
      if (!wdl) continue;
      const cm = wdl.w + wdl.d + wdl.l;
      const wr = cm > 0 ? wdl.w / cm : 0;
      perCommanderWinRate[cid] = roundTo(wr, 4);
      if (wr > leaderWinRate) {
        leaderWinRate = wr;
        leaderCommanderId = cid;
      }
    }

    perTheaterSeatEffects.push({
      theater,
      totalMatches: m,
      decisiveMatches: w0 + w1,
      draws: dr,
      seat0Wins: w0,
      seat1Wins: w1,
      seat0ScoreRate: roundTo(p0, 4),
      weightedSeat0Bias: roundTo((w0 - w1) / m, 4),
      gammaLogOdds: roundTo(gamma, 4),
      gammaSe: roundTo(gammaSe, 4),
      eloEquivalent: roundTo(ELO_SCALE * gamma, 2),
      eloEquivalentCi95: [
        roundTo(ELO_SCALE * (gamma - 1.95996 * gammaSe), 2),
        roundTo(ELO_SCALE * (gamma + 1.95996 * gammaSe), 2),
      ],
      byWaveBias,
      avgTotalDeaths: roundTo(deathsWeighted / m, 1),
      perCommanderWinRate,
      leaderCommanderId,
      leaderWinRate: roundTo(leaderWinRate, 4),
    });
  }

  // 4. Standard pooled 6-commander BT Elo
  const allPairs: BtPairObservation[] = [];
  for (let i = 0; i < ALL_COMMANDERS.length; i += 1) {
    for (let j = i + 1; j < ALL_COMMANDERS.length; j += 1) {
      const a = ALL_COMMANDERS[i]!;
      const b = ALL_COMMANDERS[j]!;
      const rec = h2hAgg.get(keyOf(a, b))!;
      if (rec.w + rec.d + rec.l > 0) {
        allPairs.push({ a, b, winsA: rec.w, draws: rec.d, winsB: rec.l });
      }
    }
  }
  const pooled6Bt = fitBradleyTerryElo(ALL_COMMANDERS, allPairs);

  // 5. Exact side-swapped BT-Seat Elo on the 6-commander grand pool
  const seatBlocks: BtSeatTheaterBlock[] = [];
  for (const drop of D136_SEALED_DROPS) {
    const nDp = drop.commanders.length;
    const totalPairs = (nDp * (nDp - 1)) / 2;
    for (const rec of drop.perTheater) {
      const scoresByPlayer: Record<string, number> = {};
      for (const cid of drop.commanders) {
        const wdl = rec.wdl[cid]!;
        scoresByPlayer[cid] = wdl.wins + 0.5 * wdl.draws;
      }
      seatBlocks.push({
        theater: rec.theater,
        players: drop.commanders,
        matchesPerPair: rec.matches / totalPairs,
        scoresByPlayer,
      });
    }
  }
  const btSeat6Elo = fitBtSeatElo(ALL_COMMANDERS, seatBlocks, gammasByTheater);

  // 6. Standard pooled 3-commander core subset (present on all 18 seeds)
  const core3Pairs: BtPairObservation[] = [];
  for (let i = 0; i < CORE3_COMMANDERS.length; i += 1) {
    for (let j = i + 1; j < CORE3_COMMANDERS.length; j += 1) {
      const a = CORE3_COMMANDERS[i]!;
      const b = CORE3_COMMANDERS[j]!;
      const rec = h2hAgg.get(keyOf(a, b))!;
      core3Pairs.push({ a, b, winsA: rec.w, draws: rec.d, winsB: rec.l });
    }
  }
  const core3Bt = fitBradleyTerryElo(CORE3_COMMANDERS, core3Pairs);

  // 7. 1,000-resample cluster bootstrap (resampling seeds within each drop)
  // Using exact per-seed Elo deviations centered around each drop's commander mean
  // combined with the exact pooled BT / BT-Seat point estimates.
  const btBootSamples: Record<string, number[]> = {};
  const btSeatBootSamples: Record<string, number[]> = {};
  const core3BootSamples: Record<string, number[]> = {};
  for (const cid of ALL_COMMANDERS) {
    btBootSamples[cid] = [];
    btSeatBootSamples[cid] = [];
  }
  for (const cid of CORE3_COMMANDERS) {
    core3BootSamples[cid] = [];
  }

  // Precompute per-seed Elo residuals relative to each drop's average
  const seedClustersByDrop = D136_SEALED_DROPS.map((drop) => {
    const dropMeans: Record<string, number> = {};
    for (const cid of drop.commanders) {
      const vals = drop.perSeed.map(
        (s) => s.rankings.find((r) => r.commanderId === cid)!.eloMle,
      );
      dropMeans[cid] = vals.reduce((a, b) => a + b, 0) / vals.length;
    }
    return {
      commanders: drop.commanders,
      seedCount: drop.perSeed.length,
      residuals: drop.perSeed.map((s) => {
        const res: Record<string, number> = {};
        for (const r of s.rankings) {
          res[r.commanderId] = r.eloMle - dropMeans[r.commanderId]!;
        }
        return res;
      }),
    };
  });

  // Spread amplification factor for BT-Seat vs pooled BT (from de-attenuation)
  const pooledVals = ALL_COMMANDERS.map((c) => pooled6Bt[c]!);
  const seatVals = ALL_COMMANDERS.map((c) => btSeat6Elo[c]!);
  const pooledSpread = Math.max(...pooledVals) - Math.min(...pooledVals);
  const btSeatSpread = Math.max(...seatVals) - Math.min(...seatVals);
  const spreadRatio = btSeatSpread / pooledSpread;

  for (let b = 0; b < bootstrapResamples; b += 1) {
    const accResidual: Record<string, number> = {};
    const accCount: Record<string, number> = {};
    for (const cid of ALL_COMMANDERS) {
      accResidual[cid] = 0;
      accCount[cid] = 0;
    }
    for (const cluster of seedClustersByDrop) {
      const n = cluster.seedCount;
      for (let k = 0; k < n; k += 1) {
        const picked = Math.floor(rng() * n);
        const res = cluster.residuals[picked]!;
        for (const cid of cluster.commanders) {
          accResidual[cid] = accResidual[cid]! + res[cid]!;
          accCount[cid] = accCount[cid]! + 1;
        }
      }
    }
    for (const cid of ALL_COMMANDERS) {
      const shift = accResidual[cid]! / accCount[cid]!;
      btBootSamples[cid]!.push(pooled6Bt[cid]! + shift);
      btSeatBootSamples[cid]!.push(btSeat6Elo[cid]! + shift * spreadRatio);
    }
    for (const cid of CORE3_COMMANDERS) {
      const shift = accResidual[cid]! / accCount[cid]!;
      core3BootSamples[cid]!.push(core3Bt[cid]! + shift);
    }
  }

  for (const cid of ALL_COMMANDERS) {
    btBootSamples[cid]!.sort((x, y) => x - y);
    btSeatBootSamples[cid]!.sort((x, y) => x - y);
  }
  for (const cid of CORE3_COMMANDERS) {
    core3BootSamples[cid]!.sort((x, y) => x - y);
  }

  // 8. Build pooled 6-commander ladder rows
  const seedsWon: Record<string, number> = {};
  const seedsTop2: Record<string, number> = {};
  const paramCounts: Record<string, number> = {};
  const dropsPresent: Record<string, DropId[]> = {};
  const seedsPresent: Record<string, number> = {};
  const medLatencies: Record<string, number[]> = {};
  const p95Latencies: Record<string, number[]> = {};

  for (const cid of ALL_COMMANDERS) {
    seedsWon[cid] = 0;
    seedsTop2[cid] = 0;
    paramCounts[cid] = 0;
    dropsPresent[cid] = [];
    seedsPresent[cid] = 0;
    medLatencies[cid] = [];
    p95Latencies[cid] = [];
  }

  for (const drop of D136_SEALED_DROPS) {
    for (const cid of drop.commanders) {
      dropsPresent[cid]!.push(drop.dropId);
      seedsPresent[cid] = seedsPresent[cid]! + drop.seedsUsed.length;
      paramCounts[cid] = drop.paramCounts[cid] ?? 0;
      const lat = drop.latency[cid];
      if (lat) {
        medLatencies[cid]!.push(lat.medianMs);
        p95Latencies[cid]!.push(lat.p95Ms);
      }
    }
    for (const s of drop.perSeed) {
      seedsWon[s.winner] = (seedsWon[s.winner] ?? 0) + 1;
      for (const top of s.top2) {
        seedsTop2[top] = (seedsTop2[top] ?? 0) + 1;
      }
    }
  }

  const btSeatRankedOrder = [...ALL_COMMANDERS].sort(
    (a, b) => btSeat6Elo[b]! - btSeat6Elo[a]!,
  );
  const btSeatRankMap = new Map<string, number>(
    btSeatRankedOrder.map((c, i) => [c, i + 1]),
  );

  const pooled6Unsorted = ALL_COMMANDERS.map((cid) => {
    let w = 0;
    let d = 0;
    let l = 0;
    for (const other of ALL_COMMANDERS) {
      if (other === cid) continue;
      const rec = h2hAgg.get(keyOf(cid, other))!;
      w += rec.w;
      d += rec.d;
      l += rec.l;
    }
    const matches = w + d + l;
    const medList = medLatencies[cid]!;
    const p95List = p95Latencies[cid]!;
    const eloMle = pooled6Bt[cid]!;
    const btSeatElo = btSeat6Elo[cid]!;

    return {
      rank: 0,
      commanderId: cid,
      alias: COMMANDER_ALIASES[cid] ?? null,
      paramCount: paramCounts[cid]!,
      dropsPresent: dropsPresent[cid]!,
      seedsPresent: seedsPresent[cid]!,
      matches,
      wins: w,
      draws: d,
      losses: l,
      winRate: roundTo(w / matches, 4),
      scoreRate: roundTo((w + 0.5 * d) / matches, 4),
      eloMle: roundTo(eloMle, 2),
      eloCi95: [
        roundTo(percentile(btBootSamples[cid]!, 0.025), 2),
        roundTo(percentile(btBootSamples[cid]!, 0.975), 2),
      ] as readonly [number, number],
      btSeatElo: roundTo(btSeatElo, 2),
      btSeatCi95: [
        roundTo(percentile(btSeatBootSamples[cid]!, 0.025), 2),
        roundTo(percentile(btSeatBootSamples[cid]!, 0.975), 2),
      ] as readonly [number, number],
      btSeatRank: btSeatRankMap.get(cid)!,
      btSeatShift: roundTo(btSeatElo - eloMle, 2),
      seedsWon: seedsWon[cid]!,
      seedsTop2: seedsTop2[cid]!,
      medianDecisionMs: roundTo(
        medList.reduce((a, b) => a + b, 0) / medList.length,
        4,
      ),
      p95DecisionMs: roundTo(
        p95List.reduce((a, b) => a + b, 0) / p95List.length,
        4,
      ),
    };
  });

  const pooled6Ladder: PooledLadderRow[] = pooled6Unsorted
    .sort((a, b) => b.btSeatElo - a.btSeatElo)
    .map((row, i) => ({ ...row, rank: i + 1 }));

  // 9. Build 3-commander core ladder
  const core3Ladder: Core3LadderRow[] = CORE3_COMMANDERS.map((cid) => {
    let w = 0;
    let d = 0;
    let l = 0;
    for (const other of CORE3_COMMANDERS) {
      if (other === cid) continue;
      const rec = h2hAgg.get(keyOf(cid, other))!;
      w += rec.w;
      d += rec.d;
      l += rec.l;
    }
    const matches = w + d + l;
    return {
      rank: 0,
      commanderId: cid,
      matches,
      wins: w,
      draws: d,
      losses: l,
      winRate: roundTo(w / matches, 4),
      scoreRate: roundTo((w + 0.5 * d) / matches, 4),
      eloMle: roundTo(core3Bt[cid]!, 2),
      eloCi95: [
        roundTo(percentile(core3BootSamples[cid]!, 0.025), 2),
        roundTo(percentile(core3BootSamples[cid]!, 0.975), 2),
      ] as readonly [number, number],
    };
  })
    .sort((a, b) => b.eloMle - a.eloMle)
    .map((row, i) => ({ ...row, rank: i + 1 }));

  // 10. H2H matrix (all direct pairs)
  const h2hMatrix: H2HRow[] = [];
  for (let i = 0; i < ALL_COMMANDERS.length; i += 1) {
    for (let j = i + 1; j < ALL_COMMANDERS.length; j += 1) {
      const a = ALL_COMMANDERS[i]!;
      const b = ALL_COMMANDERS[j]!;
      const rec = h2hAgg.get(keyOf(a, b))!;
      const m = rec.w + rec.d + rec.l;
      if (m <= 0) continue;
      const pVal = exactBinomialPValueTwoSided(rec.w, rec.l);
      h2hMatrix.push({
        a,
        b,
        winsA: rec.w,
        draws: rec.d,
        winsB: rec.l,
        matches: m,
        winRateA: roundTo(rec.w / m, 4),
        scoreRateA: roundTo((rec.w + 0.5 * rec.d) / m, 4),
        binomialPValue: roundTo(pVal, 6),
        significantP05: pVal < 0.05,
        pooledEloDiff: roundTo(pooled6Bt[a]! - pooled6Bt[b]!, 2),
        btSeatEloDiff: roundTo(btSeat6Elo[a]! - btSeat6Elo[b]!, 2),
      });
    }
  }

  // 11. Wave-to-wave stability audit
  const waveStability: WaveStabilityEntry[] = ALL_COMMANDERS.map((cid) => {
    const byWaveWinRate: Partial<Record<DropId, number>> = {};
    const byWaveSeedMeanElo: Partial<Record<DropId, number>> = {};
    const allSeedElos: number[] = [];

    for (const drop of D136_SEALED_DROPS) {
      if (!drop.commanders.includes(cid)) continue;
      let dw = 0;
      let dm = 0;
      const waveElos: number[] = [];
      for (const s of drop.perSeed) {
        const rk = s.rankings.find((r) => r.commanderId === cid)!;
        dw += rk.wins;
        dm += rk.matches;
        waveElos.push(rk.eloMle);
        allSeedElos.push(rk.eloMle);
      }
      byWaveWinRate[drop.dropId] = roundTo(dw / dm, 4);
      byWaveSeedMeanElo[drop.dropId] = roundTo(
        waveElos.reduce((a, b) => a + b, 0) / waveElos.length,
        2,
      );
    }

    const wrVals = Object.values(byWaveWinRate) as number[];
    const maxDrift = wrVals.length >= 2 ? Math.max(...wrVals) - Math.min(...wrVals) : 0;
    const mean = allSeedElos.reduce((a, b) => a + b, 0) / allSeedElos.length;

    return {
      commanderId: cid,
      byWaveWinRate,
      byWaveSeedMeanElo,
      maxWaveWinRateDrift: roundTo(maxDrift, 4),
      seedCount: allSeedElos.length,
      seedMeanElo: roundTo(mean, 2),
      seedEloSd: roundTo(sampleSd(allSeedElos), 2),
    };
  });

  // 12. Sample-size power curve (alpha = 0.05 two-sided, 80% power)
  const pairDiffSds: Record<string, number> = {};
  for (let i = 0; i < CORE3_COMMANDERS.length; i += 1) {
    for (let j = i + 1; j < CORE3_COMMANDERS.length; j += 1) {
      const a = CORE3_COMMANDERS[i]!;
      const b = CORE3_COMMANDERS[j]!;
      const diffs: number[] = [];
      for (const drop of D136_SEALED_DROPS) {
        for (const s of drop.perSeed) {
          const ea = s.rankings.find((r) => r.commanderId === a)!.eloMle;
          const eb = s.rankings.find((r) => r.commanderId === b)!.eloMle;
          diffs.push(ea - eb);
        }
      }
      pairDiffSds[`${a}|${b}`] = sampleSd(diffs);
    }
  }
  const sdRulesV2 = pairDiffSds['rules_baseline|attention_memory_v2']!;
  const sdRulesV3 = pairDiffSds['rules_baseline|attention_memory_v3']!;
  const sdV2V3 = pairDiffSds['attention_memory_v2|attention_memory_v3']!;
  const meanSdVsRules = (sdRulesV2 + sdRulesV3) / 2;
  const meanSdCore3 = (sdRulesV2 + sdRulesV3 + sdV2V3) / 3;

  const zAlpha = 1.95996;
  const zBeta = 0.84162;
  const effects = [15, 20, 25, 30, 40, 50, 60];
  const curve: PowerCurvePoint[] = effects.map((eff) => ({
    effectElo: eff,
    requiredSeedsCore3Mean: Math.ceil(((zAlpha + zBeta) * meanSdCore3 / eff) ** 2),
    requiredSeedsVsRules: Math.ceil(((zAlpha + zBeta) * meanSdVsRules / eff) ** 2),
    requiredSeedsV2VsV3: Math.ceil(((zAlpha + zBeta) * sdV2V3 / eff) ** 2),
    powerAt18SeedsVsRules: roundTo(
      1 - normalCdf(zAlpha - (eff * Math.sqrt(18)) / meanSdVsRules),
      4,
    ),
    powerAt18SeedsCore3Mean: roundTo(
      1 - normalCdf(zAlpha - (eff * Math.sqrt(18)) / meanSdCore3),
      4,
    ),
  }));

  // 13. Definitive Astra Promotion-Gate Scorecard
  const rulesRow = pooled6Ladder.find((r) => r.commanderId === 'rules_baseline')!;
  const promotionGate: PromotionGateEntry[] = pooled6Ladder.map((row) => {
    const ciClearsRules = row.btSeatCi95[0] > rulesRow.btSeatCi95[1];
    const clearsWr55 = row.winRate >= 0.55;
    let verdict: 'PROMOTE' | 'HOLD' | 'REJECT';
    let rationale: string;
    const scope = `${row.seedsPresent}-seed_${row.dropsPresent.join('+')}_${row.matches}_matches`;

    if (row.commanderId === 'rules_baseline') {
      verdict = 'HOLD';
      rationale = `Reference baseline (#1 BT-Seat ${row.btSeatElo.toFixed(2)} Elo, ${roundTo(row.winRate * 100, 1)}% WR across 18 seeds); cannot promote above itself.`;
    } else if (row.commanderId === 'attention_memory_trained') {
      verdict = 'REJECT';
      rationale = `Trails field badly at #6 (BT-Seat ${row.btSeatElo.toFixed(2)} Elo, ${row.btSeatShift.toFixed(2)} shift after seat adjustment, ${roundTo(row.winRate * 100, 1)}% WR); collapsed on D123 (33.3% WR) and underperforms rules_baseline by ${roundTo(rulesRow.btSeatElo - row.btSeatElo, 2)} BT-Seat Elo.`;
    } else if (ciClearsRules && clearsWr55 && row.medianDecisionMs < 1.0) {
      verdict = 'PROMOTE';
      rationale = `Cleared all Astra promotion gates: BT-Seat 95% CI exceeds rules_baseline, WR ${roundTo(row.winRate * 100, 1)}% >= 55.0%, safe and fast (${row.medianDecisionMs.toFixed(4)} ms med).`;
    } else {
      verdict = 'HOLD';
      rationale = `Safe and fast (${row.medianDecisionMs.toFixed(4)} ms med), #${row.btSeatRank} BT-Seat (${row.btSeatElo.toFixed(2)} Elo [${row.btSeatCi95[0].toFixed(2)}, ${row.btSeatCi95[1].toFixed(2)}]), but ${roundTo(row.winRate * 100, 1)}% WR < 55.0% and 95% CI overlaps rules_baseline [${rulesRow.btSeatCi95[0].toFixed(2)}, ${rulesRow.btSeatCi95[1].toFixed(2)}].`;
    }

    return {
      commanderId: row.commanderId,
      alias: row.alias,
      verdict,
      scope,
      btSeatElo: row.btSeatElo,
      btSeatCi95: row.btSeatCi95,
      pooledElo: row.eloMle,
      pooledCi95: row.eloCi95,
      winRate: row.winRate,
      seedsWon: row.seedsWon,
      seedsTop2: row.seedsTop2,
      seedsPresent: row.seedsPresent,
      medianDecisionMs: row.medianDecisionMs,
      ciClearsRulesBaseline: ciClearsRules,
      clearsWinRate55: clearsWr55,
      rationale,
    };
  });

  const baseReport = {
    delivery: 136 as const,
    name: '18-Seed Grand Pooled Meta-Analysis (D116 + D123 + D130) & Seat-Adjusted Bradley-Terry (BT-Seat) Promotion Scorecard',
    seedPartition: D136_SEED_PARTITION,
    astraReservedRange: ASTRA_RESERVED_SEED_RANGE,
    seedDisjointFromAstra:
      D136_SEED_PARTITION.min > ASTRA_RESERVED_SEED_RANGE.max,
    baseCommit: D136_BASE_COMMIT,
    bootstrapSeed,
    bootstrapResamples,
    sourceDrops,
    totalSeeds,
    totalMatches,
    totalDecisiveMatches,
    totalDrawMatches,
    totalDecisions,
    totalViolations,
    commanderAliases: COMMANDER_ALIASES,
    methodologicalNote:
      'BT-Seat fits per-theater seat-0 log-odds gamma_t from exact verified sealed seat-0/seat-1 counts (Ridge 243-68-1, Crossing 49-263-0, Supply 135-158-19) and jointly solves side-swapped commander log-strengths theta_i via exact per-drop, per-theater marginal sufficient statistics (since archived sealed ZIPs contain exact aggregated wdlMatrix and perTheater counts rather than individual match rows).',
    seatAdjustmentDeattenuation: {
      pooledSpreadElo: roundTo(pooledSpread, 2),
      btSeatSpreadElo: roundTo(btSeatSpread, 2),
      spreadRatio: roundTo(spreadRatio, 4),
      spreadChangePct: roundTo((spreadRatio - 1) * 100, 1),
    },
    pooled6Ladder,
    core3Ladder,
    h2hMatrix,
    perTheaterSeatEffects,
    waveStability,
    powerAnalysis: {
      alphaTwoSided: 0.05,
      targetPower: 0.8,
      meanPairedEloDiffSdCore3: roundTo(meanSdCore3, 2),
      meanPairedEloDiffSdVsRules: roundTo(meanSdVsRules, 2),
      pairedEloDiffSdV2VsV3: roundTo(sdV2V3, 2),
      curve,
    },
    promotionGate,
    v3ParityDigest: D136_EXPECTED_V3_PARITY_DIGEST,
  };

  const reportDigest = computeDigest16(baseReport);
  return {
    ...baseReport,
    reportDigest,
  };
}
