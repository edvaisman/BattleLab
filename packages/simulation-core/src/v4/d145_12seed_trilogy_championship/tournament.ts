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
import { routeTheaterV2 } from '../d130_router_v2_tournament/router.js';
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
import { getD142CommanderProfile } from '../d142_true_symmetric_trilogy_and_router_v3/router.js';
import type { D142RoutedDoctrineId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import {
  assertD145Seed,
  D145_DEFAULT_DECISION_INTERVAL_TICKS,
  D145_DEFAULT_MAX_TICKS,
  D145_TOURNAMENT_SEEDS,
} from './seeds.js';
import type {
  D145ArenaBreakdownRow,
  D145ArenaId,
  D145AstraVerdict,
  D145CandidateGateSummary,
  D145CommanderId,
  D145GateCheck,
  D145H2HRow,
  D145MatchRequest,
  D145MatchResult,
  D145StandingRow,
  D145TournamentReport,
} from './types.js';

export const D145_COMMANDER_IDS: readonly D145CommanderId[] = [
  'attention_memory_v2',
  'attention_memory_v3',
  'theater_meta_router_v2',
  'rules_baseline',
];

export const D145_ARENAS: readonly D145ArenaId[] = D142_TRUE_SYMMETRIC_ARENAS;

export const D145_DEFAULT_BOOTSTRAP_REPLICATES = 1000;

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD145TournamentPairs(
  commanders: readonly D145CommanderId[] = D145_COMMANDER_IDS,
): Array<[D145CommanderId, D145CommanderId]> {
  const pairs: Array<[D145CommanderId, D145CommanderId]> = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = 0; j < commanders.length; j += 1) {
      if (i === j) continue;
      pairs.push([commanders[i], commanders[j]]);
    }
  }
  return pairs;
}

export function runD145TournamentMatch(req: D145MatchRequest): D145MatchResult {
  assertD145Seed(req.seed);
  const maxTicks = req.maxTicks ?? D145_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D145_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
  const sim = new BattleSimulation(
    scenario,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );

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
    Partial<Record<D142RoutedDoctrineId, number>>,
    Partial<Record<D142RoutedDoctrineId, number>>,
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
          const r = routeTheaterV2(logicalTheater).selectedCommander;
          if (
            r === 'rules_baseline' ||
            r === 'attention_memory_v3' ||
            r === 'attention_memory_v2'
          ) {
            routedCounts[side][r] = (routedCounts[side][r] ?? 0) + 1;
          }
        }

        const t0 = nowMs();
        const decision = profiles[side].decide(
          extraction.observation,
          memories[side],
          rngs[side],
        );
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
    (ctrlDiff / 2400) * 0.5 +
    ((summaries[1].casualties - summaries[0].casualties) / 1500) * 0.5;

  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }

  const winnerCommander: D145CommanderId | 'draw' =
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

export function computeD145BradleyTerryElo(
  commanders: readonly D145CommanderId[],
  matches: readonly D145MatchResult[],
  anchor: D145CommanderId | 'mean' = 'rules_baseline',
): Record<D145CommanderId, number> {
  const k = commanders.length;
  const idx = new Map<D145CommanderId, number>();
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

  const logStrengths = Array.from({ length: k }, (_, i) =>
    Math.log(Math.max(1e-12, strength[i])),
  );
  const anchorLog =
    anchor === 'mean'
      ? logStrengths.reduce((sum, v) => sum + v, 0) / Math.max(1, k)
      : logStrengths[idx.get(anchor) ?? 0];

  const scale = 400 / Math.log(10);
  const out = {} as Record<D145CommanderId, number>;
  for (let i = 0; i < k; i += 1) {
    const elo = 1500 + scale * (logStrengths[i] - anchorLog);
    out[commanders[i]] = Number(elo.toFixed(2));
  }
  return out;
}

export function computeD145ClusterBootstrapCis(
  commanders: readonly D145CommanderId[],
  matches: readonly D145MatchResult[],
  replicates = D145_DEFAULT_BOOTSTRAP_REPLICATES,
  seed = 214_999_001,
): {
  eloRulesAnchoredCi95: Record<D145CommanderId, [number, number]>;
  eloMeanAnchoredCi95: Record<D145CommanderId, [number, number]>;
  wrCi95: Record<D145CommanderId, [number, number]>;
} {
  const rng = mulberry32(seed >>> 0);
  const clustersBySeed = new Map<number, D145MatchResult[]>();
  for (const m of matches) {
    const list = clustersBySeed.get(m.seed);
    if (list) list.push(m);
    else clustersBySeed.set(m.seed, [m]);
  }
  const clusterKeys = Array.from(clustersBySeed.keys()).sort((a, b) => a - b);
  const numClusters = clusterKeys.length;

  const eloRulesSamples = {} as Record<D145CommanderId, number[]>;
  const eloMeanSamples = {} as Record<D145CommanderId, number[]>;
  const wrSamples = {} as Record<D145CommanderId, number[]>;
  for (const c of commanders) {
    eloRulesSamples[c] = [];
    eloMeanSamples[c] = [];
    wrSamples[c] = [];
  }

  for (let r = 0; r < replicates; r += 1) {
    const sample: D145MatchResult[] = [];
    const games: Record<string, number> = {};
    const score: Record<string, number> = {};
    for (let ci = 0; ci < numClusters; ci += 1) {
      const pickedSeed = clusterKeys[Math.floor(rng() * numClusters)];
      const clusterMatches = clustersBySeed.get(pickedSeed) ?? [];
      for (const m of clusterMatches) {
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
    const eloRules = computeD145BradleyTerryElo(commanders, sample, 'rules_baseline');
    const eloMean = computeD145BradleyTerryElo(commanders, sample, 'mean');
    for (const c of commanders) {
      eloRulesSamples[c].push(eloRules[c]);
      eloMeanSamples[c].push(eloMean[c]);
      wrSamples[c].push((score[c] ?? 0) / Math.max(1, games[c] ?? 0));
    }
  }

  const eloRulesAnchoredCi95 = {} as Record<D145CommanderId, [number, number]>;
  const eloMeanAnchoredCi95 = {} as Record<D145CommanderId, [number, number]>;
  const wrCi95 = {} as Record<D145CommanderId, [number, number]>;
  const loIdx = Math.floor(replicates * 0.025);
  const hiIdx = Math.min(replicates - 1, Math.ceil(replicates * 0.975) - 1);

  for (const c of commanders) {
    eloRulesSamples[c].sort((a, b) => a - b);
    eloMeanSamples[c].sort((a, b) => a - b);
    wrSamples[c].sort((a, b) => a - b);
    eloRulesAnchoredCi95[c] = [
      Number(eloRulesSamples[c][loIdx].toFixed(2)),
      Number(eloRulesSamples[c][hiIdx].toFixed(2)),
    ];
    eloMeanAnchoredCi95[c] = [
      Number(eloMeanSamples[c][loIdx].toFixed(2)),
      Number(eloMeanSamples[c][hiIdx].toFixed(2)),
    ];
    wrCi95[c] = [
      Number(wrSamples[c][loIdx].toFixed(4)),
      Number(wrSamples[c][hiIdx].toFixed(4)),
    ];
  }
  return { eloRulesAnchoredCi95, eloMeanAnchoredCi95, wrCi95 };
}

export function aggregateD145Tournament(options: {
  matches: readonly D145MatchResult[];
  seeds?: readonly number[];
  arenas?: readonly D145ArenaId[];
  commanders?: readonly D145CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapReplicates?: number;
  bootstrapSeed?: number;
}): D145TournamentReport {
  const matches = options.matches;
  const seeds = options.seeds ?? D145_TOURNAMENT_SEEDS;
  const arenas = options.arenas ?? D145_ARENAS;
  const commanders = options.commanders ?? D145_COMMANDER_IDS;
  const maxTicks = options.maxTicks ?? D145_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D145_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapReplicates =
    options.bootstrapReplicates ?? D145_DEFAULT_BOOTSTRAP_REPLICATES;
  const bootstrapSeed = options.bootstrapSeed ?? 214_999_001;

  const eloRulesMap = computeD145BradleyTerryElo(commanders, matches, 'rules_baseline');
  const eloMeanMap = computeD145BradleyTerryElo(commanders, matches, 'mean');
  const { eloRulesAnchoredCi95, eloMeanAnchoredCi95, wrCi95 } =
    computeD145ClusterBootstrapCis(commanders, matches, bootstrapReplicates, bootstrapSeed);

  const standings: D145StandingRow[] = commanders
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
        eloRulesAnchored: eloRulesMap[c],
        eloRulesAnchoredCi95: eloRulesAnchoredCi95[c],
        eloMeanAnchored: eloMeanMap[c],
        eloMeanAnchoredCi95: eloMeanAnchoredCi95[c],
        meanMargin: Number((marginSum / Math.max(1, games)).toFixed(6)),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: Number((seat0Rate - seat1Rate).toFixed(4)),
      };
    })
    .sort((a, b) => b.eloRulesAnchored - a.eloRulesAnchored);

  const headToHead: D145H2HRow[] = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = i + 1; j < commanders.length; j += 1) {
      const a = commanders[i];
      const b = commanders[j];
      let games = 0;
      let aWins = 0;
      let draws = 0;
      let bWins = 0;
      let aMarginSum = 0;
      for (const m of matches) {
        if (m.seat0 === a && m.seat1 === b) {
          games += 1;
          aMarginSum += m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 0) aWins += 1;
          else if (m.winnerArmyId === 1) bWins += 1;
          else draws += 1;
        } else if (m.seat0 === b && m.seat1 === a) {
          games += 1;
          aMarginSum -= m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 1) aWins += 1;
          else if (m.winnerArmyId === 0) bWins += 1;
          else draws += 1;
        }
      }
      const ciRulesA = eloRulesAnchoredCi95[a];
      const ciRulesB = eloRulesAnchoredCi95[b];
      const ciMeanA = eloMeanAnchoredCi95[a];
      const ciMeanB = eloMeanAnchoredCi95[b];
      headToHead.push({
        a,
        b,
        games,
        aWins,
        draws,
        bWins,
        aScoreRate: Number(((aWins + 0.5 * draws) / Math.max(1, games)).toFixed(4)),
        exactBinomialP: Number(exactTwoSidedBinomialP(aWins, bWins).toFixed(6)),
        aMeanMargin: Number((aMarginSum / Math.max(1, games)).toFixed(6)),
        ciSeparatedRulesAnchored: ciRulesA[0] > ciRulesB[1] || ciRulesB[0] > ciRulesA[1],
        ciSeparatedMeanAnchored: ciMeanA[0] > ciMeanB[1] || ciMeanB[0] > ciMeanA[1],
      });
    }
  }

  const byArena: D145ArenaBreakdownRow[] = [];
  const arenaSeatBias = {} as D145TournamentReport['arenaSeatBias'];
  for (const arena of arenas) {
    const am = matches.filter((m) => m.arena === arena);
    let aS0 = 0;
    let aD = 0;
    let aS1 = 0;
    for (const m of am) {
      if (m.winnerArmyId === 0) aS0 += 1;
      else if (m.winnerArmyId === 1) aS1 += 1;
      else aD += 1;
    }
    arenaSeatBias[arena] = {
      games: am.length,
      seat0Wins: aS0,
      draws: aD,
      seat1Wins: aS1,
      seat0Bias: Number(((aS0 - aS1) / Math.max(1, am.length)).toFixed(4)),
    };

    for (const c of commanders) {
      let games = 0;
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let marginSum = 0;
      let s0g = 0;
      let s0w = 0;
      let s1g = 0;
      let s1w = 0;
      for (const m of am) {
        if (m.seat0 === c) {
          games += 1;
          s0g += 1;
          marginSum += m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 0) {
            wins += 1;
            s0w += 1;
          } else if (m.winnerArmyId === 1) losses += 1;
          else draws += 1;
        } else if (m.seat1 === c) {
          games += 1;
          s1g += 1;
          marginSum -= m.scoreMarginSeat0MinusSeat1;
          if (m.winnerArmyId === 1) {
            wins += 1;
            s1w += 1;
          } else if (m.winnerArmyId === 0) losses += 1;
          else draws += 1;
        }
      }
      byArena.push({
        arena,
        commander: c,
        games,
        wins,
        draws,
        losses,
        winRate: Number(((wins + 0.5 * draws) / Math.max(1, games)).toFixed(4)),
        meanMargin: Number((marginSum / Math.max(1, games)).toFixed(6)),
        seat0Bias: Number(
          (s0w / Math.max(1, s0g) - s1w / Math.max(1, s1g)).toFixed(4),
        ),
      });
    }
  }

  let conservation = 0;
  let trueDead = 0;
  let fogLeak = 0;
  let nan = 0;
  for (const m of matches) {
    conservation += m.conservationViolations;
    trueDead += m.trueDeadViolations;
    fogLeak += m.fogLeakViolations;
    nan += m.nanViolations;
  }

  const v3Parity = runD142V3ParityCheck();
  const safetyChecks: D145GateCheck[] = [
    {
      name: 'zero_violations',
      pass: conservation === 0 && trueDead === 0 && fogLeak === 0 && nan === 0,
      value: `cons=${conservation}, td=${trueDead}, fog=${fogLeak}, nan=${nan}`,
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

  const rulesRow = standings.find((s) => s.commander === 'rules_baseline');
  const candidateIds: Array<Exclude<D145CommanderId, 'rules_baseline'>> = [
    'attention_memory_v2',
    'attention_memory_v3',
    'theater_meta_router_v2',
  ];

  const candidateSummaries: D145CandidateGateSummary[] = candidateIds.map((cid) => {
    const row = standings.find((s) => s.commander === cid);
    const h2h = headToHead.find((h) => h.a === cid && h.b === 'rules_baseline');
    const gate1Rules =
      Boolean(h2h?.ciSeparatedRulesAnchored) &&
      (row?.eloRulesAnchoredCi95[0] ?? 0) > (rulesRow?.eloRulesAnchoredCi95[1] ?? 0);
    const gate1Mean =
      Boolean(h2h?.ciSeparatedMeanAnchored) &&
      (row?.eloMeanAnchoredCi95[0] ?? 0) > (rulesRow?.eloMeanAnchoredCi95[1] ?? 0);
    const gate2Wr = (row?.winRate ?? 0) > 0.5;
    const gate3H2h =
      (h2h?.exactBinomialP ?? 1) < 0.05 && (h2h?.aScoreRate ?? 0) > 0.5;

    const checks: D145GateCheck[] = [
      {
        name: 'gate1_elo_ci_separated_rules_anchored',
        pass: gate1Rules,
        value: `cand=[${row?.eloRulesAnchoredCi95[0]}, ${row?.eloRulesAnchoredCi95[1]}], rules=[${rulesRow?.eloRulesAnchoredCi95[0]}, ${rulesRow?.eloRulesAnchoredCi95[1]}]`,
        threshold: 'candidate CI low > rules CI high (rules-1500 anchored)',
      },
      {
        name: 'gate1_elo_ci_separated_mean_anchored',
        pass: gate1Mean,
        value: `cand=[${row?.eloMeanAnchoredCi95[0]}, ${row?.eloMeanAnchoredCi95[1]}], rules=[${rulesRow?.eloMeanAnchoredCi95[0]}, ${rulesRow?.eloMeanAnchoredCi95[1]}]`,
        threshold: 'candidate CI low > rules CI high (mean-1500 anchored)',
      },
      {
        name: 'gate2_overall_wr_gt_50pct',
        pass: gate2Wr,
        value: `${((row?.winRate ?? 0) * 100).toFixed(2)}%`,
        threshold: '> 50.00%',
      },
      {
        name: 'gate3_h2h_vs_rules_binomial_p_lt_005',
        pass: gate3H2h,
        value: `${h2h?.aWins ?? 0}-${h2h?.draws ?? 0}-${h2h?.bWins ?? 0} (${((h2h?.aScoreRate ?? 0) * 100).toFixed(2)}%), p=${h2h?.exactBinomialP ?? 1}`,
        threshold: 'scoreRate > 50% and p < 0.05',
      },
    ];

    const gatesCleared = [gate1Rules, gate2Wr, gate3H2h].filter(Boolean).length;
    let verdict: D145AstraVerdict;
    if (!safetyPass || (row?.eloRulesAnchored ?? 0) <= (rulesRow?.eloRulesAnchored ?? 0)) {
      verdict = 'REJECT';
    } else if (gatesCleared === 3) {
      verdict = 'PROMOTE';
    } else {
      verdict = 'HOLD';
    }

    return {
      commander: cid,
      verdict,
      gatesCleared,
      totalAstraGates: 3,
      gate1EloCiSeparatedRulesAnchored: gate1Rules,
      gate1EloCiSeparatedMeanAnchored: gate1Mean,
      gate2WinRateGt50: gate2Wr,
      gate3H2HBinomialPLt005: gate3H2h,
      checks,
    };
  });

  const promoted = candidateSummaries
    .filter((c) => c.verdict === 'PROMOTE')
    .sort((a, b) => {
      const ra = standings.find((s) => s.commander === a.commander)?.eloRulesAnchored ?? 0;
      const rb = standings.find((s) => s.commander === b.commander)?.eloRulesAnchored ?? 0;
      return rb - ra;
    })[0] ?? null;

  const overallVerdict: D145AstraVerdict = !safetyPass
    ? 'REJECT'
    : promoted
      ? 'PROMOTE'
      : candidateSummaries.some((c) => c.verdict === 'HOLD')
        ? 'HOLD'
        : 'REJECT';

  const reportDigest = hashStringHex(
    JSON.stringify({
      delivery: 145,
      matchCount: matches.length,
      standings: standings.map((s) => ({
        c: s.commander,
        eloRules: s.eloRulesAnchored,
        eloMean: s.eloMeanAnchored,
        wr: s.winRate,
      })),
      v3Parity: v3Parity.digest,
    }),
  );

  return {
    delivery: 145,
    seeds: [...seeds],
    arenas: [...arenas],
    commanders: [...commanders],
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
    violations: { conservation, trueDead, fogLeak, nan },
    promotionGate: {
      verdict: overallVerdict,
      promotedCommander: promoted?.commander ?? null,
      safetyPass,
      safetyChecks,
      candidates: candidateSummaries,
    },
    v3Parity,
    reportDigest,
  };
}
