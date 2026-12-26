import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  computeLatencyStats,
  createInitialMemory,
  extractLiveLawfulObservation,
  hashStringHex,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import { exactTwoSidedBinomialP } from '../d130_router_v2_tournament/report.js';
import {
  buildD142ArenaScenario,
  D142_TRUE_SYMMETRIC_ARENAS,
  resolveD142LogicalTheater,
} from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import {
  checkConservationAndTrueDead,
  runD142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/audit.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import {
  D155_ROUTER_V4_DIGEST,
  routeTheaterV4,
} from '../d155_router_v4_championship/router.js';
import {
  D155_ARENA_SEAT_BIAS,
  D155_BASELINE_MATCH_COUNT,
  D155_BASELINE_SEEDS,
  D155_SHARED_BY_ARENA,
  D155_SHARED_H2H,
  D155_VIOLATIONS,
} from './d155_baseline.js';
import {
  D158_COMMANDER_IDS,
  D158_ROUTER_V4_V3_DIGEST,
  D158_SHARED_COMMANDER_IDS,
  getD158CommanderProfile,
  routeTheaterV4V3,
} from './router.js';
import {
  assertD158Seed,
  D158_BOOTSTRAP_SEED,
  D158_CONFIRMATION_SEEDS,
  D158_DEFAULT_BOOTSTRAP_REPLICATES,
  D158_DEFAULT_DECISION_INTERVAL_TICKS,
  D158_DEFAULT_MAX_TICKS,
  D158_POOLED_BOOTSTRAP_SEED,
} from './seeds.js';
import type {
  D158ArenaBreakdownRow,
  D158ArenaSeatBiasRow,
  D158CandidateGate,
  D158CommanderId,
  D158ConfirmationReport,
  D158FreshReport,
  D158GateCheck,
  D158H2HRow,
  D158MatchRequest,
  D158MatchResult,
  D158PooledReport,
  D158PromotionGate,
  D158RoutedDoctrineId,
  D158SharedCommanderId,
  D158StandingRow,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD158MatchPairs(
  commanders: readonly D158CommanderId[] = D158_COMMANDER_IDS,
): Array<[D158CommanderId, D158CommanderId]> {
  const pairs: Array<[D158CommanderId, D158CommanderId]> = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = 0; j < commanders.length; j += 1) {
      if (i === j) continue;
      pairs.push([commanders[i], commanders[j]]);
    }
  }
  return pairs;
}

export function buildD158Schedule(options?: {
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D158CommanderId[];
}): D158MatchRequest[] {
  const seeds = options?.seeds ?? D158_CONFIRMATION_SEEDS;
  const arenas = options?.arenas ?? D142_TRUE_SYMMETRIC_ARENAS;
  const commanders = options?.commanders ?? D158_COMMANDER_IDS;
  const pairs = buildD158MatchPairs(commanders);
  const requests: D158MatchRequest[] = [];
  for (const seed of seeds) {
    assertD158Seed(seed);
    for (const arena of arenas) {
      for (const [seat0, seat1] of pairs) {
        requests.push({ arena, seed, seat0, seat1 });
      }
    }
  }
  return requests;
}

export function runD158Match(req: D158MatchRequest): D158MatchResult {
  assertD158Seed(req.seed);
  const maxTicks = req.maxTicks ?? D158_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D158_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
  // 7th argument `true` enables symmetricExecution AND activates BOTH D143 (v3/chain/) and D149 (tactics.ts/orders.ts) symmetry fixes.
  const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);

  const commanderIds = [req.seat0, req.seat1] as const;
  const profiles = [
    getD158CommanderProfile(req.seat0),
    getD158CommanderProfile(req.seat1),
  ] as const;
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((req.seed ^ 0x51a7c3) >>> 0),
    mulberry32((req.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const latenciesMs: [number[], number[]] = [[], []];
  const routedCounts: [
    Partial<Record<D158RoutedDoctrineId, number>>,
    Partial<Record<D158RoutedDoctrineId, number>>,
  ] = [{}, {}];

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;

  for (let stepIdx = 0; stepIdx < maxTicks; stepIdx += 1) {
    sim.step(undefined, false);

    if (sim.tick === 1 || sim.tick % decisionIntervalTicks === 0) {
      const sides: readonly (0 | 1)[] = sim.tick % 2 === 0 ? [1, 0] : [0, 1];
      for (const side of sides) {
        const armyId: ArmyId = side;
        const extraction = extractLiveLawfulObservation(
          sim,
          armyId,
          logicalTheater,
          maxTicks,
        );
        fogLeakViolations += extraction.fogLeakViolations;
        if (
          !Number.isFinite(extraction.observation.objectiveDelta) ||
          !Number.isFinite(extraction.observation.own.supply) ||
          !Number.isFinite(extraction.observation.own.morale)
        ) {
          nanViolations += 1;
        }

        const cmdId = commanderIds[side];
        if (cmdId === 'theater_meta_router_v4') {
          const routed = routeTheaterV4(logicalTheater).selectedCommander;
          routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
        } else if (cmdId === 'theater_meta_router_v4_v3') {
          const routed = routeTheaterV4V3(logicalTheater).selectedCommander;
          routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
        }

        const t0 = nowMs();
        const decision = profiles[side].decide(extraction.observation, memories[side], rngs[side]);
        const dt = nowMs() - t0;
        latenciesMs[side].push(dt);
        applyDecisionToLiveSim(sim, armyId, decision, extraction.frame);
      }

      const audit = checkConservationAndTrueDead(sim, prevDeathsByForm);
      conservationViolations += audit.conservationViolations;
      trueDeadViolations += audit.trueDeadViolations;
    }

    if (sim.winnerArmyId >= 0) break;
  }

  const finalAudit = checkConservationAndTrueDead(sim, prevDeathsByForm);
  conservationViolations += finalAudit.conservationViolations;
  trueDeadViolations += finalAudit.trueDeadViolations;

  const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
  const summaries = sim.getArmySummaries();
  const ctrlDiff = (ct[0] ?? 0) - (ct[1] ?? 0);
  const scoreMargin =
    (ctrlDiff / 2400) * 0.5 + ((summaries[1].casualties - summaries[0].casualties) / 1500) * 0.5;

  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }

  const winnerCommander: D158CommanderId | 'draw' =
    winnerArmyId === 0 ? req.seat0 : winnerArmyId === 1 ? req.seat1 : 'draw';

  const lat0 = computeLatencyStats(latenciesMs[0], 0.5);
  const lat1 = computeLatencyStats(latenciesMs[1], 0.5);

  return {
    arena: req.arena,
    logicalTheater,
    seed: req.seed,
    seat0: req.seat0,
    seat1: req.seat1,
    ticks: sim.tick,
    winnerArmyId,
    winnerCommander,
    controlTicks: [ct[0] ?? 0, ct[1] ?? 0],
    casualties: [summaries[0].casualties, summaries[1].casualties],
    scoreMarginSeat0MinusSeat1: Number(scoreMargin.toFixed(6)),
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
    seat0LatencyMeanMs: Number(lat0.meanMs.toFixed(4)),
    seat1LatencyMeanMs: Number(lat1.meanMs.toFixed(4)),
    seat0LatencyP95Ms: Number(lat0.p95Ms.toFixed(4)),
    seat1LatencyP95Ms: Number(lat1.p95Ms.toFixed(4)),
    seat0RoutedCounts: routedCounts[0],
    seat1RoutedCounts: routedCounts[1],
  };
}

export function computeDualAnchoredBradleyTerryFromMatrix<TCommander extends string>(
  commanders: readonly TCommander[],
  wins: Float64Array[],
  totals: Float64Array[],
  anchor: TCommander,
): {
  rulesAnchored: Record<TCommander, number>;
  meanAnchored: Record<TCommander, number>;
} {
  const k = commanders.length;
  const idx = new Map<TCommander, number>();
  commanders.forEach((c, i) => idx.set(c, i));

  const strength = new Float64Array(k).fill(1.0);
  const smoothing = 0.05;
  for (let iter = 0; iter < 500; iter += 1) {
    let maxDelta = 0;
    for (let i = 0; i < k; i += 1) {
      let wi = smoothing * (k - 1) * 0.5;
      let denom = 0;
      for (let j = 0; j < k; j += 1) {
        if (i === j) continue;
        const n = totals[i][j];
        wi += wins[i][j];
        denom += (n + smoothing) / (strength[i] + strength[j]);
      }
      const next = denom > 0 ? wi / denom : 1.0;
      const rel = Math.abs(next - strength[i]) / Math.max(1e-9, strength[i]);
      if (rel > maxDelta) maxDelta = rel;
      strength[i] = next;
    }
    if (maxDelta < 1e-8) break;
  }

  const logStrengths = Array.from({ length: k }, (_, i) => Math.log(Math.max(1e-12, strength[i])));
  const anchorIdx = idx.get(anchor) ?? 0;
  const anchorLog = logStrengths[anchorIdx];
  const meanLog = logStrengths.reduce((a, b) => a + b, 0) / Math.max(1, k);
  const scale = 400 / Math.log(10);

  const rulesAnchored = {} as Record<TCommander, number>;
  const meanAnchored = {} as Record<TCommander, number>;
  for (let i = 0; i < k; i += 1) {
    const c = commanders[i];
    rulesAnchored[c] = Number((1500 + scale * (logStrengths[i] - anchorLog)).toFixed(2));
    meanAnchored[c] = Number((1500 + scale * (logStrengths[i] - meanLog)).toFixed(2));
  }
  return { rulesAnchored, meanAnchored };
}

export function computeD158DualAnchoredBradleyTerryElo<TCommander extends string>(
  commanders: readonly TCommander[],
  matches: readonly D158MatchResult[],
  anchor: TCommander,
): {
  rulesAnchored: Record<TCommander, number>;
  meanAnchored: Record<TCommander, number>;
} {
  const k = commanders.length;
  const idx = new Map<TCommander, number>();
  commanders.forEach((c, i) => idx.set(c, i));

  const wins = Array.from({ length: k }, () => new Float64Array(k));
  const totals = Array.from({ length: k }, () => new Float64Array(k));
  for (const m of matches) {
    const i = idx.get(m.seat0 as unknown as TCommander);
    const j = idx.get(m.seat1 as unknown as TCommander);
    if (i === undefined || j === undefined) continue;
    totals[i][j] += 1;
    totals[j][i] += 1;
    if (m.winnerArmyId === 0) {
      wins[i][j] += 1;
    } else if (m.winnerArmyId === 1) {
      wins[j][i] += 1;
    } else {
      wins[i][j] += 0.5;
      wins[j][i] += 0.5;
    }
  }
  return computeDualAnchoredBradleyTerryFromMatrix(commanders, wins, totals, anchor);
}

function quantiles95(samples: number[]): [number, number] {
  const sorted = [...samples].sort((a, b) => a - b);
  const loIdx = Math.floor(sorted.length * 0.025);
  const hiIdx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.975) - 1);
  return [sorted[loIdx], sorted[hiIdx]];
}

export function computeD158SeedClusterBootstrapCis(
  commanders: readonly D158CommanderId[],
  matches: readonly D158MatchResult[],
  replicates = D158_DEFAULT_BOOTSTRAP_REPLICATES,
  seed = D158_BOOTSTRAP_SEED,
): {
  eloRulesCi95: Record<D158CommanderId, [number, number]>;
  eloMeanCi95: Record<D158CommanderId, [number, number]>;
  wrCi95: Record<D158CommanderId, [number, number]>;
} {
  const rng = mulberry32(seed >>> 0);
  const bySeed = new Map<number, D158MatchResult[]>();
  for (const m of matches) {
    const arr = bySeed.get(m.seed);
    if (arr) arr.push(m);
    else bySeed.set(m.seed, [m]);
  }
  const seedKeys = [...bySeed.keys()].sort((a, b) => a - b);
  const sCount = seedKeys.length;

  const eloRulesSamples = {} as Record<D158CommanderId, number[]>;
  const eloMeanSamples = {} as Record<D158CommanderId, number[]>;
  const wrSamples = {} as Record<D158CommanderId, number[]>;
  for (const c of commanders) {
    eloRulesSamples[c] = [];
    eloMeanSamples[c] = [];
    wrSamples[c] = [];
  }

  for (let r = 0; r < replicates; r += 1) {
    const sample: D158MatchResult[] = [];
    const games: Record<string, number> = {};
    const score: Record<string, number> = {};
    for (let i = 0; i < sCount; i += 1) {
      const cluster = bySeed.get(seedKeys[Math.floor(rng() * sCount)])!;
      for (const m of cluster) {
        sample.push(m);
        games[m.seat0] = (games[m.seat0] ?? 0) + 1;
        games[m.seat1] = (games[m.seat1] ?? 0) + 1;
        if (m.winnerArmyId === 0) {
          score[m.seat0] = (score[m.seat0] ?? 0) + 1;
        } else if (m.winnerArmyId === 1) {
          score[m.seat1] = (score[m.seat1] ?? 0) + 1;
        } else {
          score[m.seat0] = (score[m.seat0] ?? 0) + 0.5;
          score[m.seat1] = (score[m.seat1] ?? 0) + 0.5;
        }
      }
    }
    const { rulesAnchored, meanAnchored } = computeD158DualAnchoredBradleyTerryElo(
      commanders,
      sample,
      'rules_baseline',
    );
    for (const c of commanders) {
      eloRulesSamples[c].push(rulesAnchored[c]);
      eloMeanSamples[c].push(meanAnchored[c]);
      wrSamples[c].push((score[c] ?? 0) / Math.max(1, games[c] ?? 0));
    }
  }

  const eloRulesCi95 = {} as Record<D158CommanderId, [number, number]>;
  const eloMeanCi95 = {} as Record<D158CommanderId, [number, number]>;
  const wrCi95 = {} as Record<D158CommanderId, [number, number]>;
  for (const c of commanders) {
    const [rl, rh] = quantiles95(eloRulesSamples[c]);
    const [ml, mh] = quantiles95(eloMeanSamples[c]);
    const [wl, wh] = quantiles95(wrSamples[c]);
    eloRulesCi95[c] = [Number(rl.toFixed(2)), Number(rh.toFixed(2))];
    eloMeanCi95[c] = [Number(ml.toFixed(2)), Number(mh.toFixed(2))];
    wrCi95[c] = [Number(wl.toFixed(4)), Number(wh.toFixed(4))];
  }
  return { eloRulesCi95, eloMeanCi95, wrCi95 };
}

function evaluatePromotionGate<TCommander extends string>(
  standings: readonly D158StandingRow<TCommander>[],
  headToHead: readonly D158H2HRow<TCommander>[],
  candidateIds: readonly TCommander[],
  anchor: TCommander,
  violations: { conservation: number; trueDead: number; fogLeak: number; nan: number },
  v3Parity: { pass: boolean; digest: string; expected: string },
): D158PromotionGate<TCommander> {
  const safetyChecks: D158GateCheck[] = [
    {
      name: 'zero_violations',
      pass:
        violations.conservation === 0 &&
        violations.trueDead === 0 &&
        violations.fogLeak === 0 &&
        violations.nan === 0,
      value: `cons=${violations.conservation}, td=${violations.trueDead}, fog=${violations.fogLeak}, nan=${violations.nan}`,
      threshold: 'all = 0',
    },
    {
      name: 'v3_parity',
      pass: v3Parity.pass,
      value: v3Parity.digest,
      threshold: v3Parity.expected,
    },
  ];
  const safetyPass = safetyChecks.every((c) => c.pass);

  const rulesRow = standings.find((r) => r.commander === anchor)!;
  const candidates: D158CandidateGate<TCommander>[] = candidateIds.map((cid) => {
    const row = standings.find((r) => r.commander === cid)!;
    const h2h = headToHead.find(
      (h) =>
        (h.commanderA === cid && h.commanderB === anchor) ||
        (h.commanderA === anchor && h.commanderB === cid),
    )!;
    const winsCand = h2h.commanderA === cid ? h2h.winsA : h2h.winsB;
    const winsRules = h2h.commanderA === cid ? h2h.winsB : h2h.winsA;
    const scoreRate = h2h.commanderA === cid ? h2h.scoreRateA : 1 - h2h.scoreRateA;
    const p = h2h.exactBinomialP;

    const gate1Rules = row.eloRulesAnchoredCi95[0] > rulesRow.eloRulesAnchoredCi95[1];
    const gate1Mean = row.eloMeanAnchoredCi95[0] > rulesRow.eloMeanAnchoredCi95[1];
    const gate2 = row.winRate > 0.5;
    const gate3 = scoreRate > 0.5 && p < 0.05;
    const gatesCleared = [gate1Rules && gate1Mean, gate2, gate3].filter(Boolean).length;

    let verdict: 'PROMOTE' | 'HOLD' | 'REJECT' = 'HOLD';
    if (!safetyPass || (row.winRate < 0.45 && p < 0.05)) {
      verdict = 'REJECT';
    } else if (gatesCleared === 3) {
      verdict = 'PROMOTE';
    }

    return {
      commander: cid,
      verdict,
      gatesCleared,
      totalAstraGates: 3,
      gate1EloCiSeparatedRulesAnchored: gate1Rules,
      gate1EloCiSeparatedMeanAnchored: gate1Mean,
      gate2WinRateGt50: gate2,
      gate3H2HBinomialPLt005: gate3,
      checks: [
        {
          name: 'gate1_elo_ci_separated_rules_anchored',
          pass: gate1Rules,
          value: `cand=[${row.eloRulesAnchoredCi95[0]}, ${row.eloRulesAnchoredCi95[1]}], rules=[${rulesRow.eloRulesAnchoredCi95[0]}, ${rulesRow.eloRulesAnchoredCi95[1]}]`,
          threshold: 'candidate CI low > rules CI high (rules-1500 anchored)',
        },
        {
          name: 'gate1_elo_ci_separated_mean_anchored',
          pass: gate1Mean,
          value: `cand=[${row.eloMeanAnchoredCi95[0]}, ${row.eloMeanAnchoredCi95[1]}], rules=[${rulesRow.eloMeanAnchoredCi95[0]}, ${rulesRow.eloMeanAnchoredCi95[1]}]`,
          threshold: 'candidate CI low > rules CI high (mean-1500 anchored)',
        },
        {
          name: 'gate2_overall_wr_gt_50pct',
          pass: gate2,
          value: `${(row.winRate * 100).toFixed(2)}%`,
          threshold: '> 50.00%',
        },
        {
          name: 'gate3_h2h_vs_rules_binomial_p_lt_005',
          pass: gate3,
          value: `${winsCand}-${h2h.draws}-${winsRules} (${(scoreRate * 100).toFixed(2)}%), p=${p.toFixed(6)}`,
          threshold: 'scoreRate > 50% and p < 0.05',
        },
      ],
    };
  });

  const promotedCandidates = candidates
    .filter((c) => c.verdict === 'PROMOTE')
    .sort((a, b) => {
      const ra = standings.find((s) => s.commander === a.commander)!;
      const rb = standings.find((s) => s.commander === b.commander)!;
      return rb.eloRulesAnchored - ra.eloRulesAnchored;
    });

  const overallVerdict: 'PROMOTE' | 'HOLD' | 'REJECT' = !safetyPass
    ? 'REJECT'
    : promotedCandidates.length > 0
      ? 'PROMOTE'
      : candidates.every((c) => c.verdict === 'REJECT')
        ? 'REJECT'
        : 'HOLD';

  return {
    verdict: overallVerdict,
    promotedCommander: promotedCandidates[0]?.commander ?? null,
    safetyPass,
    safetyChecks,
    candidates,
  };
}

export function aggregateD158FreshReport(options: {
  matches: readonly D158MatchResult[];
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D158CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapReplicates?: number;
}): D158FreshReport {
  const matches = options.matches;
  const seeds = [...(options.seeds ?? D158_CONFIRMATION_SEEDS)];
  const arenas = [...(options.arenas ?? D142_TRUE_SYMMETRIC_ARENAS)];
  const commanders = [...(options.commanders ?? D158_COMMANDER_IDS)];
  const maxTicks = options.maxTicks ?? D158_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D158_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapReplicates = options.bootstrapReplicates ?? D158_DEFAULT_BOOTSTRAP_REPLICATES;

  const { rulesAnchored, meanAnchored } = computeD158DualAnchoredBradleyTerryElo(
    commanders,
    matches,
    'rules_baseline',
  );
  const { eloRulesCi95, eloMeanCi95, wrCi95 } = computeD158SeedClusterBootstrapCis(
    commanders,
    matches,
    bootstrapReplicates,
  );

  const standings: D158StandingRow<D158CommanderId>[] = commanders
    .map((c) => {
      let games = 0;
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let marginSum = 0;
      let seat0Games = 0;
      let seat0Wins = 0;
      let seat1Games = 0;
      let seat1Wins = 0;
      for (const m of matches) {
        if (m.seat0 === c) {
          games += 1;
          seat0Games += 1;
          marginSum += m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 0) {
            wins += 1;
            seat0Wins += 1;
          } else if (m.winnerArmyId === 1) {
            losses += 1;
          } else {
            draws += 1;
          }
        } else if (m.seat1 === c) {
          games += 1;
          seat1Games += 1;
          marginSum -= m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 1) {
            wins += 1;
            seat1Wins += 1;
          } else if (m.winnerArmyId === 0) {
            losses += 1;
          } else {
            draws += 1;
          }
        }
      }
      const winRate = games > 0 ? (wins + 0.5 * draws) / games : 0;
      const seat0Rate = seat0Games > 0 ? seat0Wins / seat0Games : 0;
      const seat1Rate = seat1Games > 0 ? seat1Wins / seat1Games : 0;
      return {
        commander: c,
        games,
        wins,
        draws,
        losses,
        winRate: Number(winRate.toFixed(4)),
        winRateCi95: wrCi95[c],
        eloRulesAnchored: rulesAnchored[c],
        eloRulesAnchoredCi95: eloRulesCi95[c],
        eloMeanAnchored: meanAnchored[c],
        eloMeanAnchoredCi95: eloMeanCi95[c],
        meanMargin: Number((marginSum / Math.max(1, games)).toFixed(6)),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: Number((seat0Rate - seat1Rate).toFixed(4)),
      };
    })
    .sort((a, b) => b.eloRulesAnchored - a.eloRulesAnchored || b.winRate - a.winRate);

  const headToHead: D158H2HRow<D158CommanderId>[] = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = i + 1; j < commanders.length; j += 1) {
      const a = commanders[i];
      const b = commanders[j];
      let winsA = 0;
      let draws = 0;
      let winsB = 0;
      for (const m of matches) {
        if (m.seat0 === a && m.seat1 === b) {
          if (m.winnerArmyId === 0) winsA += 1;
          else if (m.winnerArmyId === 1) winsB += 1;
          else draws += 1;
        } else if (m.seat0 === b && m.seat1 === a) {
          if (m.winnerArmyId === 1) winsA += 1;
          else if (m.winnerArmyId === 0) winsB += 1;
          else draws += 1;
        }
      }
      const games = winsA + draws + winsB;
      const scoreRateA = games > 0 ? (winsA + 0.5 * draws) / games : 0;
      headToHead.push({
        commanderA: a,
        commanderB: b,
        games,
        winsA,
        draws,
        winsB,
        scoreRateA: Number(scoreRateA.toFixed(4)),
        exactBinomialP: Number(exactTwoSidedBinomialP(winsA, winsB).toFixed(6)),
      });
    }
  }

  const byArena: D158ArenaBreakdownRow<D158CommanderId>[] = [];
  const arenaSeatBias = {} as Record<D142TrueSymmetricArenaId, D158ArenaSeatBiasRow>;
  for (const arena of arenas) {
    const am = matches.filter((m) => m.arena === arena);
    let s0Wins = 0;
    let draws = 0;
    let s1Wins = 0;
    for (const m of am) {
      if (m.winnerArmyId === 0) s0Wins += 1;
      else if (m.winnerArmyId === 1) s1Wins += 1;
      else draws += 1;
    }
    const g = am.length;
    arenaSeatBias[arena] = {
      games: g,
      seat0Wins: s0Wins,
      draws,
      seat1Wins: s1Wins,
      seat0Bias: Number((g > 0 ? (s0Wins - s1Wins) / g : 0).toFixed(4)),
    };

    const logicalTheater = resolveD142LogicalTheater(arena);
    for (const c of commanders) {
      let games = 0;
      let wins = 0;
      let d = 0;
      let losses = 0;
      let marginSum = 0;
      let seat0Games = 0;
      let seat0Wins = 0;
      let seat1Games = 0;
      let seat1Wins = 0;
      for (const m of am) {
        if (m.seat0 === c) {
          games += 1;
          seat0Games += 1;
          marginSum += m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 0) {
            wins += 1;
            seat0Wins += 1;
          } else if (m.winnerArmyId === 1) {
            losses += 1;
          } else {
            d += 1;
          }
        } else if (m.seat1 === c) {
          games += 1;
          seat1Games += 1;
          marginSum -= m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 1) {
            wins += 1;
            seat1Wins += 1;
          } else if (m.winnerArmyId === 0) {
            losses += 1;
          } else {
            d += 1;
          }
        }
      }
      const winRate = games > 0 ? (wins + 0.5 * d) / games : 0;
      const seat0Rate = seat0Games > 0 ? seat0Wins / seat0Games : 0;
      const seat1Rate = seat1Games > 0 ? seat1Wins / seat1Games : 0;
      byArena.push({
        arena,
        logicalTheater,
        commander: c,
        games,
        wins,
        draws: d,
        losses,
        winRate: Number(winRate.toFixed(4)),
        meanMargin: Number((marginSum / Math.max(1, games)).toFixed(6)),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: Number((seat0Rate - seat1Rate).toFixed(4)),
      });
    }
  }

  const violations = matches.reduce(
    (acc, m) => ({
      conservation: acc.conservation + m.conservationViolations,
      trueDead: acc.trueDead + m.trueDeadViolations,
      fogLeak: acc.fogLeak + m.fogLeakViolations,
      nan: acc.nan + m.nanViolations,
    }),
    { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 },
  );

  const v3Parity = runD142V3ParityCheck();
  const promotionGate = evaluatePromotionGate(
    standings,
    headToHead,
    ['theater_meta_router_v4', 'theater_meta_router_v4_v3', 'attention_memory_v2'],
    'rules_baseline',
    violations,
    v3Parity,
  );

  const digestPayload = JSON.stringify({
    delivery: 'D158',
    phase: 'fresh_12seed',
    routerV4Digest: D155_ROUTER_V4_DIGEST,
    routerV4V3Digest: D158_ROUTER_V4_V3_DIGEST,
    seeds,
    matchCount: matches.length,
    standings: standings.map((s) => ({
      c: s.commander,
      w: s.wins,
      d: s.draws,
      l: s.losses,
      er: s.eloRulesAnchored,
      em: s.eloMeanAnchored,
    })),
    arenaSeatBias,
    verdict: promotionGate.verdict,
    promotedCommander: promotionGate.promotedCommander,
    v3Parity: v3Parity.digest,
  });

  return {
    delivery: 'D158',
    phase: 'fresh_12seed',
    routerV4Digest: D155_ROUTER_V4_DIGEST,
    routerV4V3Digest: D158_ROUTER_V4_V3_DIGEST,
    symmetryFixesActive: { d143ChainFix: true, d149SupplyNeuralFix: true },
    seeds,
    arenas,
    commanders,
    maxTicks,
    decisionIntervalTicks,
    symmetricExecution: true,
    bootstrapReplicates,
    bootstrapMethod: 'seed_cluster_bootstrap',
    matchCount: matches.length,
    standings,
    headToHead,
    byArena,
    arenaSeatBias,
    violations,
    promotionGate,
    v3Parity,
    reportDigest: hashStringHex(digestPayload),
  };
}

export function aggregateD158PooledReport(options: {
  d158Matches: readonly D158MatchResult[];
  d158Seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  bootstrapReplicates?: number;
}): D158PooledReport {
  const shared = D158_SHARED_COMMANDER_IDS;
  const sharedSet = new Set<string>(shared);
  const k = shared.length;
  const idx = new Map<D158SharedCommanderId, number>();
  shared.forEach((c, i) => idx.set(c, i));

  const d158Seeds = [...(options.d158Seeds ?? D158_CONFIRMATION_SEEDS)];
  const arenas = [...(options.arenas ?? D142_TRUE_SYMMETRIC_ARENAS)];
  const bootstrapReplicates = options.bootstrapReplicates ?? D158_DEFAULT_BOOTSTRAP_REPLICATES;

  // Build exact pooled 3-commander H2H matrix (D155 aggregate + D158 exact matches)
  const wins = Array.from({ length: k }, () => new Float64Array(k));
  const totals = Array.from({ length: k }, () => new Float64Array(k));

  const h2hCounts = new Map<
    string,
    { a: D158SharedCommanderId; b: D158SharedCommanderId; winsA: number; draws: number; winsB: number }
  >();
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      const a = shared[i];
      const b = shared[j];
      h2hCounts.set(`${a}|${b}`, { a, b, winsA: 0, draws: 0, winsB: 0 });
    }
  }

  for (const row of D155_SHARED_H2H) {
    const i = idx.get(row.commanderA)!;
    const j = idx.get(row.commanderB)!;
    totals[i][j] += row.games;
    totals[j][i] += row.games;
    wins[i][j] += row.winsA + 0.5 * row.draws;
    wins[j][i] += row.winsB + 0.5 * row.draws;
    const rec = h2hCounts.get(`${row.commanderA}|${row.commanderB}`)!;
    rec.winsA += row.winsA;
    rec.draws += row.draws;
    rec.winsB += row.winsB;
  }

  const d158SharedMatches = options.d158Matches.filter(
    (m) => sharedSet.has(m.seat0) && sharedSet.has(m.seat1),
  );
  for (const m of d158SharedMatches) {
    const s0 = m.seat0 as D158SharedCommanderId;
    const s1 = m.seat1 as D158SharedCommanderId;
    const i = idx.get(s0)!;
    const j = idx.get(s1)!;
    totals[i][j] += 1;
    totals[j][i] += 1;
    if (m.winnerArmyId === 0) wins[i][j] += 1;
    else if (m.winnerArmyId === 1) wins[j][i] += 1;
    else {
      wins[i][j] += 0.5;
      wins[j][i] += 0.5;
    }

    const key = i < j ? `${s0}|${s1}` : `${s1}|${s0}`;
    const rec = h2hCounts.get(key)!;
    if (m.winnerArmyId === -1) rec.draws += 1;
    else if ((i < j && m.winnerArmyId === 0) || (i > j && m.winnerArmyId === 1)) rec.winsA += 1;
    else rec.winsB += 1;
  }

  const { rulesAnchored, meanAnchored } = computeDualAnchoredBradleyTerryFromMatrix(
    shared,
    wins,
    totals,
    'rules_baseline',
  );

  // Hybrid 1,000-resample bootstrap: exact D158 seed-cluster resampling + parametric multinomial draws from D155 aggregate H2H counts
  const rng = mulberry32(D158_POOLED_BOOTSTRAP_SEED >>> 0);
  const bySeed = new Map<number, D158MatchResult[]>();
  for (const m of d158SharedMatches) {
    const arr = bySeed.get(m.seed);
    if (arr) arr.push(m);
    else bySeed.set(m.seed, [m]);
  }
  const seedKeys = [...bySeed.keys()].sort((a, b) => a - b);
  const sCount = seedKeys.length;

  const eloRulesSamples = {} as Record<D158SharedCommanderId, number[]>;
  const eloMeanSamples = {} as Record<D158SharedCommanderId, number[]>;
  const wrSamples = {} as Record<D158SharedCommanderId, number[]>;
  for (const c of shared) {
    eloRulesSamples[c] = [];
    eloMeanSamples[c] = [];
    wrSamples[c] = [];
  }

  for (let r = 0; r < bootstrapReplicates; r += 1) {
    const bw = Array.from({ length: k }, () => new Float64Array(k));
    const bt = Array.from({ length: k }, () => new Float64Array(k));

    // D155 parametric multinomial draw per shared pair
    for (const row of D155_SHARED_H2H) {
      const i = idx.get(row.commanderA)!;
      const j = idx.get(row.commanderB)!;
      const pA = row.winsA / row.games;
      const pD = (row.winsA + row.draws) / row.games;
      let wa = 0;
      let d = 0;
      let wb = 0;
      for (let g = 0; g < row.games; g += 1) {
        const u = rng();
        if (u < pA) wa += 1;
        else if (u < pD) d += 1;
        else wb += 1;
      }
      bt[i][j] += row.games;
      bt[j][i] += row.games;
      bw[i][j] += wa + 0.5 * d;
      bw[j][i] += wb + 0.5 * d;
    }

    // D158 exact seed-cluster resampling
    for (let s = 0; s < sCount; s += 1) {
      const cluster = bySeed.get(seedKeys[Math.floor(rng() * sCount)])!;
      for (const m of cluster) {
        const i = idx.get(m.seat0 as D158SharedCommanderId)!;
        const j = idx.get(m.seat1 as D158SharedCommanderId)!;
        bt[i][j] += 1;
        bt[j][i] += 1;
        if (m.winnerArmyId === 0) bw[i][j] += 1;
        else if (m.winnerArmyId === 1) bw[j][i] += 1;
        else {
          bw[i][j] += 0.5;
          bw[j][i] += 0.5;
        }
      }
    }

    const res = computeDualAnchoredBradleyTerryFromMatrix(shared, bw, bt, 'rules_baseline');
    for (let i = 0; i < k; i += 1) {
      const c = shared[i];
      eloRulesSamples[c].push(res.rulesAnchored[c]);
      eloMeanSamples[c].push(res.meanAnchored[c]);
      let wSum = 0;
      let tSum = 0;
      for (let j = 0; j < k; j += 1) {
        if (i === j) continue;
        wSum += bw[i][j];
        tSum += bt[i][j];
      }
      wrSamples[c].push(wSum / Math.max(1, tSum));
    }
  }

  const headToHead: D158H2HRow<D158SharedCommanderId>[] = [];
  for (const rec of h2hCounts.values()) {
    const games = rec.winsA + rec.draws + rec.winsB;
    const scoreRateA = games > 0 ? (rec.winsA + 0.5 * rec.draws) / games : 0;
    headToHead.push({
      commanderA: rec.a,
      commanderB: rec.b,
      games,
      winsA: rec.winsA,
      draws: rec.draws,
      winsB: rec.winsB,
      scoreRateA: Number(scoreRateA.toFixed(4)),
      exactBinomialP: Number(exactTwoSidedBinomialP(rec.winsA, rec.winsB).toFixed(6)),
    });
  }

  // Exact pooled 3-commander standings (derived from pooled H2H so counts sum with zero conflation)
  const standings: D158StandingRow<D158SharedCommanderId>[] = shared
    .map((c) => {
      let games = 0;
      let w = 0;
      let d = 0;
      let l = 0;
      for (const h of headToHead) {
        if (h.commanderA === c) {
          games += h.games;
          w += h.winsA;
          d += h.draws;
          l += h.winsB;
        } else if (h.commanderB === c) {
          games += h.games;
          w += h.winsB;
          d += h.draws;
          l += h.winsA;
        }
      }

      // Compute exact seat0/seat1 splits across all games (D155 byArena + D158 all matches) for seat0Bias reporting
      let seat0Games = 0;
      let seat0Wins = 0;
      let seat1Games = 0;
      let seat1Wins = 0;
      let marginWeighted = 0;
      let marginGames = 0;
      for (const aRow of D155_SHARED_BY_ARENA) {
        if (aRow.commander !== c) continue;
        seat0Games += aRow.seat0Games;
        seat0Wins += aRow.seat0Wins;
        seat1Games += aRow.seat1Games;
        seat1Wins += aRow.seat1Wins;
        marginWeighted += aRow.meanMargin * aRow.games;
        marginGames += aRow.games;
      }
      for (const m of options.d158Matches) {
        if (m.seat0 === c) {
          seat0Games += 1;
          if (m.winnerArmyId === 0) seat0Wins += 1;
          marginWeighted += m.scoreMarginSeat0MinusSeat1;
          marginGames += 1;
        } else if (m.seat1 === c) {
          seat1Games += 1;
          if (m.winnerArmyId === 1) seat1Wins += 1;
          marginWeighted -= m.scoreMarginSeat0MinusSeat1;
          marginGames += 1;
        }
      }
      const seat0Rate = seat0Games > 0 ? seat0Wins / seat0Games : 0;
      const seat1Rate = seat1Games > 0 ? seat1Wins / seat1Games : 0;
      const winRate = games > 0 ? (w + 0.5 * d) / games : 0;
      const [rl, rh] = quantiles95(eloRulesSamples[c]);
      const [ml, mh] = quantiles95(eloMeanSamples[c]);
      const [wl, wh] = quantiles95(wrSamples[c]);

      return {
        commander: c,
        games,
        wins: w,
        draws: d,
        losses: l,
        winRate: Number(winRate.toFixed(4)),
        winRateCi95: [Number(wl.toFixed(4)), Number(wh.toFixed(4))] as [number, number],
        eloRulesAnchored: rulesAnchored[c],
        eloRulesAnchoredCi95: [Number(rl.toFixed(2)), Number(rh.toFixed(2))] as [number, number],
        eloMeanAnchored: meanAnchored[c],
        eloMeanAnchoredCi95: [Number(ml.toFixed(2)), Number(mh.toFixed(2))] as [number, number],
        meanMargin: Number((marginWeighted / Math.max(1, marginGames)).toFixed(6)),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: Number((seat0Rate - seat1Rate).toFixed(4)),
      };
    })
    .sort((a, b) => b.eloRulesAnchored - a.eloRulesAnchored || b.winRate - a.winRate);

  const byArenaAllGames: D158ArenaBreakdownRow<D158SharedCommanderId>[] = [];
  const arenaSeatBiasAllGames = {} as Record<D142TrueSymmetricArenaId, D158ArenaSeatBiasRow>;
  for (const arena of arenas) {
    const baseBias = D155_ARENA_SEAT_BIAS[arena];
    const am = options.d158Matches.filter((m) => m.arena === arena);
    let s0Wins = baseBias.seat0Wins;
    let draws = baseBias.draws;
    let s1Wins = baseBias.seat1Wins;
    for (const m of am) {
      if (m.winnerArmyId === 0) s0Wins += 1;
      else if (m.winnerArmyId === 1) s1Wins += 1;
      else draws += 1;
    }
    const g = baseBias.games + am.length;
    arenaSeatBiasAllGames[arena] = {
      games: g,
      seat0Wins: s0Wins,
      draws,
      seat1Wins: s1Wins,
      seat0Bias: Number((g > 0 ? (s0Wins - s1Wins) / g : 0).toFixed(4)),
    };

    const logicalTheater = resolveD142LogicalTheater(arena);
    for (const c of shared) {
      const base = D155_SHARED_BY_ARENA.find((r) => r.arena === arena && r.commander === c)!;
      let games = base.games;
      let winsC = base.wins;
      let drawsC = base.draws;
      let lossesC = base.losses;
      let marginSum = base.meanMargin * base.games;
      let seat0Games = base.seat0Games;
      let seat0Wins = base.seat0Wins;
      let seat1Games = base.seat1Games;
      let seat1Wins = base.seat1Wins;
      for (const m of am) {
        if (m.seat0 === c) {
          games += 1;
          seat0Games += 1;
          marginSum += m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 0) {
            winsC += 1;
            seat0Wins += 1;
          } else if (m.winnerArmyId === 1) {
            lossesC += 1;
          } else {
            drawsC += 1;
          }
        } else if (m.seat1 === c) {
          games += 1;
          seat1Games += 1;
          marginSum -= m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 1) {
            winsC += 1;
            seat1Wins += 1;
          } else if (m.winnerArmyId === 0) {
            lossesC += 1;
          } else {
            drawsC += 1;
          }
        }
      }
      const winRate = games > 0 ? (winsC + 0.5 * drawsC) / games : 0;
      const seat0Rate = seat0Games > 0 ? seat0Wins / seat0Games : 0;
      const seat1Rate = seat1Games > 0 ? seat1Wins / seat1Games : 0;
      byArenaAllGames.push({
        arena,
        logicalTheater,
        commander: c,
        games,
        wins: winsC,
        draws: drawsC,
        losses: lossesC,
        winRate: Number(winRate.toFixed(4)),
        meanMargin: Number((marginSum / Math.max(1, games)).toFixed(6)),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: Number((seat0Rate - seat1Rate).toFixed(4)),
      });
    }
  }

  const d158Viol = options.d158Matches.reduce(
    (acc, m) => ({
      conservation: acc.conservation + m.conservationViolations,
      trueDead: acc.trueDead + m.trueDeadViolations,
      fogLeak: acc.fogLeak + m.fogLeakViolations,
      nan: acc.nan + m.nanViolations,
    }),
    { conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 },
  );
  const violations = {
    conservation: D155_VIOLATIONS.conservation + d158Viol.conservation,
    trueDead: D155_VIOLATIONS.trueDead + d158Viol.trueDead,
    fogLeak: D155_VIOLATIONS.fogLeak + d158Viol.fogLeak,
    nan: D155_VIOLATIONS.nan + d158Viol.nan,
  };

  const v3Parity = runD142V3ParityCheck();
  const promotionGate = evaluatePromotionGate(
    standings,
    headToHead,
    ['theater_meta_router_v4', 'attention_memory_v2'],
    'rules_baseline',
    violations,
    v3Parity,
  );

  const sharedPairMatchCount = headToHead.reduce((acc, h) => acc + h.games, 0);
  const digestPayload = JSON.stringify({
    delivery: 'D158',
    phase: 'pooled_24seed_d155_plus_d158',
    routerV4Digest: D155_ROUTER_V4_DIGEST,
    d155Seeds: D155_BASELINE_SEEDS,
    d158Seeds,
    sharedPairMatchCount,
    standings: standings.map((s) => ({
      c: s.commander,
      w: s.wins,
      d: s.draws,
      l: s.losses,
      er: s.eloRulesAnchored,
      em: s.eloMeanAnchored,
    })),
    headToHead,
    verdict: promotionGate.verdict,
    promotedCommander: promotionGate.promotedCommander,
    v3Parity: v3Parity.digest,
  });

  return {
    delivery: 'D158',
    phase: 'pooled_24seed_d155_plus_d158',
    sourceDeliveries: ['D155', 'D158'],
    d155PerSeedMatchesIncluded: false,
    routerV4Digest: D155_ROUTER_V4_DIGEST,
    symmetryFixesActive: { d143ChainFix: true, d149SupplyNeuralFix: true },
    seeds: [...D155_BASELINE_SEEDS, ...d158Seeds],
    d155Seeds: [...D155_BASELINE_SEEDS],
    d158Seeds,
    arenas,
    commanders: [...shared],
    totalLiveMatchesAcrossBothDeliveries: D155_BASELINE_MATCH_COUNT + options.d158Matches.length,
    sharedPairMatchCount,
    bootstrapReplicates,
    bootstrapMethod: 'hybrid_d158_seed_cluster_plus_d155_aggregate_binomial',
    standings,
    headToHead,
    byArenaAllGames,
    arenaSeatBiasAllGames,
    violations,
    promotionGate,
    v3Parity,
    reportDigest: hashStringHex(digestPayload),
  };
}

export function runD158Confirmation(options?: {
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D158CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapReplicates?: number;
}): D158ConfirmationReport {
  const schedule = buildD158Schedule({
    seeds: options?.seeds,
    arenas: options?.arenas,
    commanders: options?.commanders,
  });
  const matches: D158MatchResult[] = schedule.map((req) =>
    runD158Match({
      ...req,
      maxTicks: options?.maxTicks,
      decisionIntervalTicks: options?.decisionIntervalTicks,
    }),
  );
  const fresh12Seed = aggregateD158FreshReport({
    matches,
    seeds: options?.seeds,
    arenas: options?.arenas,
    commanders: options?.commanders,
    maxTicks: options?.maxTicks,
    decisionIntervalTicks: options?.decisionIntervalTicks,
    bootstrapReplicates: options?.bootstrapReplicates,
  });
  const pooled24Seed = aggregateD158PooledReport({
    d158Matches: matches,
    d158Seeds: options?.seeds,
    arenas: options?.arenas,
    bootstrapReplicates: options?.bootstrapReplicates,
  });
  const reportDigest = hashStringHex(
    JSON.stringify({
      delivery: 'D158',
      freshDigest: fresh12Seed.reportDigest,
      pooledDigest: pooled24Seed.reportDigest,
    }),
  );
  return {
    delivery: 'D158',
    fresh12Seed,
    pooled24Seed,
    reportDigest,
  };
}
