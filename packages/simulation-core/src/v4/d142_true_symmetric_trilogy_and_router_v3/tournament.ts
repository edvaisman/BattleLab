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
} from './arenas.js';
import { checkConservationAndTrueDead, runD142V3ParityCheck } from './audit.js';
import {
  D142_COMMANDER_IDS,
  D142_ROUTER_V3_DIGEST,
  getD142CommanderProfile,
  routeTheaterV3,
} from './router.js';
import {
  assertD142Seed,
  D142_DEFAULT_DECISION_INTERVAL_TICKS,
  D142_DEFAULT_MAX_TICKS,
  D142_TOURNAMENT_SEEDS,
} from './seeds.js';
import type {
  D142ArenaBreakdownRow,
  D142CommanderId,
  D142H2HRow,
  D142MatchRequest,
  D142MatchResult,
  D142PromotionGate,
  D142RoutedDoctrineId,
  D142StandingRow,
  D142TournamentReport,
  D142TrueSymmetricArenaId,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildD142TournamentPairs(
  commanders: readonly D142CommanderId[] = D142_COMMANDER_IDS,
): Array<[D142CommanderId, D142CommanderId]> {
  const pairs: Array<[D142CommanderId, D142CommanderId]> = [];
  for (let i = 0; i < commanders.length; i += 1) {
    for (let j = 0; j < commanders.length; j += 1) {
      if (i === j) continue;
      pairs.push([commanders[i], commanders[j]]);
    }
  }
  return pairs;
}

export function runD142TournamentMatch(req: D142MatchRequest): D142MatchResult {
  assertD142Seed(req.seed);
  const maxTicks = req.maxTicks ?? D142_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D142_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);
  const scenario = buildD142ArenaScenario(req.arena, req.seed);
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
        if (cmdId === 'theater_meta_router_v3') {
          const r = routeTheaterV3(logicalTheater).selectedCommander;
          routedCounts[side][r] = (routedCounts[side][r] ?? 0) + 1;
        } else if (cmdId === 'theater_meta_router_v2') {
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

  const winnerCommander: D142CommanderId | 'draw' =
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

export function computeD142BradleyTerryElo(
  commanders: readonly D142CommanderId[],
  matches: readonly D142MatchResult[],
  anchor: D142CommanderId = 'rules_baseline',
): Record<D142CommanderId, number> {
  const k = commanders.length;
  const idx = new Map<D142CommanderId, number>();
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

  const anchorIdx = idx.get(anchor) ?? 0;
  const anchorLog = Math.log(Math.max(1e-12, strength[anchorIdx]));
  const scale = 400 / Math.log(10);
  const out = {} as Record<D142CommanderId, number>;
  for (let i = 0; i < k; i += 1) {
    const elo = 1500 + scale * (Math.log(Math.max(1e-12, strength[i])) - anchorLog);
    out[commanders[i]] = Number(elo.toFixed(2));
  }
  return out;
}

export function computeD142BootstrapCis(
  commanders: readonly D142CommanderId[],
  matches: readonly D142MatchResult[],
  replicates = 1000,
  seed = 211_999_001,
): {
  eloCi95: Record<D142CommanderId, [number, number]>;
  wrCi95: Record<D142CommanderId, [number, number]>;
} {
  const rng = mulberry32(seed >>> 0);
  const eloSamples: Record<D142CommanderId, number[]> = {} as Record<D142CommanderId, number[]>;
  const wrSamples: Record<D142CommanderId, number[]> = {} as Record<D142CommanderId, number[]>;
  for (const c of commanders) {
    eloSamples[c] = [];
    wrSamples[c] = [];
  }

  const n = matches.length;
  for (let r = 0; r < replicates; r += 1) {
    const sample: D142MatchResult[] = new Array(n);
    const games: Record<string, number> = {};
    const score: Record<string, number> = {};
    for (let i = 0; i < n; i += 1) {
      const m = matches[Math.floor(rng() * n)];
      sample[i] = m;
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
    const elo = computeD142BradleyTerryElo(commanders, sample);
    for (const c of commanders) {
      eloSamples[c].push(elo[c]);
      wrSamples[c].push((score[c] ?? 0) / Math.max(1, games[c] ?? 0));
    }
  }

  const eloCi95 = {} as Record<D142CommanderId, [number, number]>;
  const wrCi95 = {} as Record<D142CommanderId, [number, number]>;
  const loIdx = Math.floor(replicates * 0.025);
  const hiIdx = Math.min(replicates - 1, Math.ceil(replicates * 0.975) - 1);
  for (const c of commanders) {
    eloSamples[c].sort((a, b) => a - b);
    wrSamples[c].sort((a, b) => a - b);
    eloCi95[c] = [
      Number(eloSamples[c][loIdx].toFixed(2)),
      Number(eloSamples[c][hiIdx].toFixed(2)),
    ];
    wrCi95[c] = [
      Number(wrSamples[c][loIdx].toFixed(4)),
      Number(wrSamples[c][hiIdx].toFixed(4)),
    ];
  }
  return { eloCi95, wrCi95 };
}

export function aggregateD142Tournament(options: {
  matches: readonly D142MatchResult[];
  seeds?: readonly number[];
  arenas?: readonly D142TrueSymmetricArenaId[];
  commanders?: readonly D142CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D142TournamentReport {
  const matches = options.matches;
  const seeds = options.seeds ?? D142_TOURNAMENT_SEEDS;
  const arenas = options.arenas ?? D142_TRUE_SYMMETRIC_ARENAS;
  const commanders = options.commanders ?? D142_COMMANDER_IDS;
  const maxTicks = options.maxTicks ?? D142_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D142_DEFAULT_DECISION_INTERVAL_TICKS;

  const eloMap = computeD142BradleyTerryElo(commanders, matches);
  const { eloCi95, wrCi95 } = computeD142BootstrapCis(commanders, matches);

  const standings: D142StandingRow[] = commanders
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
        elo: eloMap[c],
        eloCi95: eloCi95[c],
        meanMargin: Number((marginSum / Math.max(1, games)).toFixed(6)),
        seat0Games,
        seat0Wins,
        seat1Games,
        seat1Wins,
        seat0Bias: Number((seat0Rate - seat1Rate).toFixed(4)),
      };
    })
    .sort((a, b) => b.elo - a.elo);

  const headToHead: D142H2HRow[] = [];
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
      const ciA = eloCi95[a];
      const ciB = eloCi95[b];
      const ciSeparated = ciA[0] > ciB[1] || ciB[0] > ciA[1];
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
        ciSeparated,
      });
    }
  }

  const byArena: D142ArenaBreakdownRow[] = [];
  const arenaSeatBias = {} as D142TournamentReport['arenaSeatBias'];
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
          ((s0w / Math.max(1, s0g)) - (s1w / Math.max(1, s1g))).toFixed(4),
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

  const r3 = standings.find((s) => s.commander === 'theater_meta_router_v3');
  const rules = standings.find((s) => s.commander === 'rules_baseline');
  const h2hR3Rules = headToHead.find(
    (h) => h.a === 'theater_meta_router_v3' && h.b === 'rules_baseline',
  );
  const v3Parity = runD142V3ParityCheck();

  const checks: D142PromotionGate['checks'] = [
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
    {
      name: 'router_v3_elo_gt_rules',
      pass: (r3?.elo ?? 0) > (rules?.elo ?? 0),
      value: `${r3?.elo ?? 0} vs ${rules?.elo ?? 0}`,
      threshold: 'router_v3 > rules_baseline',
    },
    {
      name: 'router_v3_h2h_p_lt_005',
      pass: (h2hR3Rules?.exactBinomialP ?? 1) < 0.05 && (h2hR3Rules?.aScoreRate ?? 0) > 0.5,
      value: `p=${h2hR3Rules?.exactBinomialP ?? 1}, scoreRate=${h2hR3Rules?.aScoreRate ?? 0}`,
      threshold: 'p < 0.05 and scoreRate > 0.5',
    },
    {
      name: 'router_v3_vs_rules_ci_separated',
      pass: Boolean(h2hR3Rules?.ciSeparated) && (r3?.eloCi95[0] ?? 0) > (rules?.eloCi95[1] ?? 0),
      value: `r3=[${r3?.eloCi95[0]}, ${r3?.eloCi95[1]}], rules=[${rules?.eloCi95[0]}, ${rules?.eloCi95[1]}]`,
      threshold: 'non-overlapping 95% Elo CI',
    },
  ];

  const reportDigest = hashStringHex(
    JSON.stringify({
      delivery: 142,
      routerV3Digest: D142_ROUTER_V3_DIGEST,
      matchCount: matches.length,
      standings: standings.map((s) => ({ c: s.commander, elo: s.elo, wr: s.winRate })),
      v3Parity: v3Parity.digest,
    }),
  );

  return {
    delivery: 142,
    seeds: [...seeds],
    arenas: [...arenas],
    commanders: [...commanders],
    maxTicks,
    decisionIntervalTicks,
    matchCount: matches.length,
    routerV3Digest: D142_ROUTER_V3_DIGEST,
    standings,
    headToHead,
    byArena,
    arenaSeatBias,
    violations: { conservation, trueDead, fogLeak, nan },
    promotionGate: {
      pass: checks.every((c) => c.pass),
      checks,
    },
    v3Parity,
    reportDigest,
  };
}
