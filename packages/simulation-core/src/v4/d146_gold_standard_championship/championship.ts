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
import { routeTheaterV2 } from '../d130_router_v2_tournament/router.js';
import {
  buildD142ArenaScenario,
  D142_TRUE_SYMMETRIC_ARENAS,
  resolveD142LogicalTheater,
} from '../d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import {
  checkConservationAndTrueDead,
  runD142V3ParityCheck,
} from '../d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { getD142CommanderProfile } from '../d142_true_symmetric_trilogy_and_router_v3/router.js';
import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import {
  assertD146Seed,
  D146_BOOTSTRAP_SEED,
  D146_CHAMPIONSHIP_SEEDS,
  D146_DEFAULT_BOOTSTRAP_REPLICATES,
  D146_DEFAULT_DECISION_INTERVAL_TICKS,
  D146_DEFAULT_MAX_TICKS,
} from './seeds.js';
import type {
  D146ArenaBiasComparisonRow,
  D146ArenaBreakdownRow,
  D146ArenaSeatBiasRow,
  D146CandidateGate,
  D146ChampionshipReport,
  D146CommanderId,
  D146GateCheck,
  D146H2HRow,
  D146MatchRequest,
  D146MatchResult,
  D146PromotionGate,
  D146RoutedDoctrineId,
  D146StandingRow,
} from './types.js';

export const D146_COMMANDER_IDS: readonly D146CommanderId[] = [
  'attention_memory_v2',
  'attention_memory_v3',
  'theater_meta_router_v2',
  'rules_baseline',
] as const;

export const D145_ARENA_SEAT0_BIAS_BASELINE: Readonly<Record<D142TrueSymmetricArenaId, number>> = {
  v4_true_symmetric_crossing: 0.5278,
  v4_true_symmetric_ridge: 0.0694,
  v4_true_symmetric_supply: 0.25,
};

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD146MatchPairs(
  commanders: readonly D146CommanderId[] = D146_COMMANDER_IDS,
): Array<[D146CommanderId, D146CommanderId]> {
  const pairs: Array<[D146CommanderId, D146CommanderId]> = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = 0; j < commanders.length; j += 1) {
      if (i === j) continue;
      pairs.push([commanders[i], commanders[j]]);
    }
  }
  return pairs;
}

export function buildD146Schedule(options?: {
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D146CommanderId[];
}): D146MatchRequest[] {
  const seeds = options?.seeds ?? D146_CHAMPIONSHIP_SEEDS;
  const arenas = options?.arenas ?? D142_TRUE_SYMMETRIC_ARENAS;
  const commanders = options?.commanders ?? D146_COMMANDER_IDS;
  const pairs = buildD146MatchPairs(commanders);
  const requests: D146MatchRequest[] = [];
  for (const seed of seeds) {
    assertD146Seed(seed);
    for (const arena of arenas) {
      for (const [seat0, seat1] of pairs) {
        requests.push({ arena, seed, seat0, seat1 });
      }
    }
  }
  return requests;
}

export function runD146Match(req: D146MatchRequest): D146MatchResult {
  assertD146Seed(req.seed);
  const maxTicks = req.maxTicks ?? D146_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D146_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
  // 7th argument `true` enables symmetricExecution AND activates D143's v3/chain/ tick-20/25 symmetry fix.
  const sim = new BattleSimulation(scenario, false, undefined, undefined, undefined, undefined, true);

  const commanderIds = [req.seat0, req.seat1] as const;
  const profiles = [
    getD142CommanderProfile(req.seat0),
    getD142CommanderProfile(req.seat1),
  ] as const;
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((req.seed ^ 0x51a7c3) >>> 0),
    mulberry32((req.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const latenciesMs: [number[], number[]] = [[], []];
  const routedCounts: [
    Partial<Record<D146RoutedDoctrineId, number>>,
    Partial<Record<D146RoutedDoctrineId, number>>,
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
        if (cmdId === 'theater_meta_router_v2') {
          const routed = routeTheaterV2(logicalTheater).selectedCommander;
          if (
            routed === 'attention_memory_v2' ||
            routed === 'attention_memory_v3' ||
            routed === 'rules_baseline'
          ) {
            routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
          }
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

  const winnerCommander: D146CommanderId | 'draw' =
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

export function computeD146DualAnchoredBradleyTerryElo(
  commanders: readonly D146CommanderId[],
  matches: readonly D146MatchResult[],
  anchor: D146CommanderId = 'rules_baseline',
): {
  rulesAnchored: Record<D146CommanderId, number>;
  meanAnchored: Record<D146CommanderId, number>;
} {
  const k = commanders.length;
  const idx = new Map<D146CommanderId, number>();
  commanders.forEach((c, i) => idx.set(c, i));

  const wins = Array.from({ length: k }, () => new Float64Array(k));
  const totals = Array.from({ length: k }, () => new Float64Array(k));
  for (const m of matches) {
    const i = idx.get(m.seat0);
    const j = idx.get(m.seat1);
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

  const rulesAnchored = {} as Record<D146CommanderId, number>;
  const meanAnchored = {} as Record<D146CommanderId, number>;
  for (let i = 0; i < k; i += 1) {
    const c = commanders[i];
    rulesAnchored[c] = Number((1500 + scale * (logStrengths[i] - anchorLog)).toFixed(2));
    meanAnchored[c] = Number((1500 + scale * (logStrengths[i] - meanLog)).toFixed(2));
  }
  return { rulesAnchored, meanAnchored };
}

export function computeD146SeedClusterBootstrapCis(
  commanders: readonly D146CommanderId[],
  matches: readonly D146MatchResult[],
  replicates = D146_DEFAULT_BOOTSTRAP_REPLICATES,
  seed = D146_BOOTSTRAP_SEED,
): {
  eloRulesCi95: Record<D146CommanderId, [number, number]>;
  eloMeanCi95: Record<D146CommanderId, [number, number]>;
  wrCi95: Record<D146CommanderId, [number, number]>;
} {
  const rng = mulberry32(seed >>> 0);
  const bySeed = new Map<number, D146MatchResult[]>();
  for (const m of matches) {
    const arr = bySeed.get(m.seed);
    if (arr) arr.push(m);
    else bySeed.set(m.seed, [m]);
  }
  const seedKeys = [...bySeed.keys()].sort((a, b) => a - b);
  const sCount = seedKeys.length;

  const eloRulesSamples = {} as Record<D146CommanderId, number[]>;
  const eloMeanSamples = {} as Record<D146CommanderId, number[]>;
  const wrSamples = {} as Record<D146CommanderId, number[]>;
  for (const c of commanders) {
    eloRulesSamples[c] = [];
    eloMeanSamples[c] = [];
    wrSamples[c] = [];
  }

  for (let r = 0; r < replicates; r += 1) {
    const sample: D146MatchResult[] = [];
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
    const { rulesAnchored, meanAnchored } = computeD146DualAnchoredBradleyTerryElo(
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

  const eloRulesCi95 = {} as Record<D146CommanderId, [number, number]>;
  const eloMeanCi95 = {} as Record<D146CommanderId, [number, number]>;
  const wrCi95 = {} as Record<D146CommanderId, [number, number]>;
  const loIdx = Math.floor(replicates * 0.025);
  const hiIdx = Math.min(replicates - 1, Math.ceil(replicates * 0.975) - 1);
  for (const c of commanders) {
    eloRulesSamples[c].sort((a, b) => a - b);
    eloMeanSamples[c].sort((a, b) => a - b);
    wrSamples[c].sort((a, b) => a - b);
    eloRulesCi95[c] = [
      Number(eloRulesSamples[c][loIdx].toFixed(2)),
      Number(eloRulesSamples[c][hiIdx].toFixed(2)),
    ];
    eloMeanCi95[c] = [
      Number(eloMeanSamples[c][loIdx].toFixed(2)),
      Number(eloMeanSamples[c][hiIdx].toFixed(2)),
    ];
    wrCi95[c] = [
      Number(wrSamples[c][loIdx].toFixed(4)),
      Number(wrSamples[c][hiIdx].toFixed(4)),
    ];
  }
  return { eloRulesCi95, eloMeanCi95, wrCi95 };
}

export function aggregateD146Championship(options: {
  matches: readonly D146MatchResult[];
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D146CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapReplicates?: number;
}): D146ChampionshipReport {
  const matches = options.matches;
  const seeds = [...(options.seeds ?? D146_CHAMPIONSHIP_SEEDS)];
  const arenas = [...(options.arenas ?? D142_TRUE_SYMMETRIC_ARENAS)];
  const commanders = [...(options.commanders ?? D146_COMMANDER_IDS)];
  const maxTicks = options.maxTicks ?? D146_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D146_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapReplicates = options.bootstrapReplicates ?? D146_DEFAULT_BOOTSTRAP_REPLICATES;

  const { rulesAnchored, meanAnchored } = computeD146DualAnchoredBradleyTerryElo(
    commanders,
    matches,
    'rules_baseline',
  );
  const { eloRulesCi95, eloMeanCi95, wrCi95 } = computeD146SeedClusterBootstrapCis(
    commanders,
    matches,
    bootstrapReplicates,
  );

  const standings: D146StandingRow[] = commanders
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

  const headToHead: D146H2HRow[] = [];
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

  const byArena: D146ArenaBreakdownRow[] = [];
  const arenaSeatBias = {} as Record<D142TrueSymmetricArenaId, D146ArenaSeatBiasRow>;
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

  const d145VsD146ArenaBias: D146ArenaBiasComparisonRow[] = arenas.map((arena) => {
    const d145Seat0Bias = D145_ARENA_SEAT0_BIAS_BASELINE[arena];
    const d146Seat0Bias = arenaSeatBias[arena].seat0Bias;
    const absBiasBefore = Math.abs(d145Seat0Bias);
    const absBiasAfter = Math.abs(d146Seat0Bias);
    return {
      arena,
      d145Seat0Bias,
      d146Seat0Bias,
      deltaSeat0Bias: Number((d146Seat0Bias - d145Seat0Bias).toFixed(4)),
      absBiasBefore: Number(absBiasBefore.toFixed(4)),
      absBiasAfter: Number(absBiasAfter.toFixed(4)),
      absBiasReduction: Number((absBiasBefore - absBiasAfter).toFixed(4)),
    };
  });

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
  const safetyChecks: D146GateCheck[] = [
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

  const rulesRow = standings.find((r) => r.commander === 'rules_baseline')!;
  const candidateIds: readonly D146CommanderId[] = [
    'attention_memory_v3',
    'attention_memory_v2',
    'theater_meta_router_v2',
  ];
  const candidates: D146CandidateGate[] = candidateIds.map((cid) => {
    const row = standings.find((r) => r.commander === cid)!;
    const h2h = headToHead.find(
      (h) =>
        (h.commanderA === cid && h.commanderB === 'rules_baseline') ||
        (h.commanderA === 'rules_baseline' && h.commanderB === cid),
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

  const promotionGate: D146PromotionGate = {
    verdict: overallVerdict,
    promotedCommander: promotedCandidates[0]?.commander ?? null,
    safetyPass,
    safetyChecks,
    candidates,
  };

  const digestPayload = JSON.stringify({
    delivery: 'D146',
    symmetryFixActive: true,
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
    delivery: 'D146',
    symmetryFixActive: true,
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
    d145VsD146ArenaBias,
    violations,
    promotionGate,
    v3Parity,
    reportDigest: hashStringHex(digestPayload),
  };
}

export function runD146Championship(options?: {
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D146CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapReplicates?: number;
}): D146ChampionshipReport {
  const schedule = buildD146Schedule({
    seeds: options?.seeds,
    arenas: options?.arenas,
    commanders: options?.commanders,
  });
  const matches: D146MatchResult[] = schedule.map((req) =>
    runD146Match({
      ...req,
      maxTicks: options?.maxTicks,
      decisionIntervalTicks: options?.decisionIntervalTicks,
    }),
  );
  return aggregateD146Championship({
    matches,
    seeds: options?.seeds,
    arenas: options?.arenas,
    commanders: options?.commanders,
    maxTicks: options?.maxTicks,
    decisionIntervalTicks: options?.decisionIntervalTicks,
    bootstrapReplicates: options?.bootstrapReplicates,
  });
}
