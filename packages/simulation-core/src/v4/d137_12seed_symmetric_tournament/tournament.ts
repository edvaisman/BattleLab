import { contestedRidge, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { digestState } from '../../digest.js';
import {
  applyDecisionToLiveSim,
  computeLatencyStats,
  createInitialMemory,
  extractLiveLawfulObservation,
  mulberry32,
  type D84Action,
} from '../d113_attention_memory_v3/index.js';
import {
  computeD130BradleyTerryElo,
  computeD130BootstrapEloCi,
  decideTheaterMetaRouterV2,
  exactTwoSidedBinomialP,
  getD130CommanderProfile,
  type D130RoutedDoctrineId,
} from '../d130_router_v2_tournament/index.js';
import { buildD135Scenario, resolveLogicalTheater } from '../d135_seat_bias_audit/arenas.js';
import {
  assertD137Seed,
  D137_COMMANDERS,
  D137_DEFAULT_BOOTSTRAP_RESAMPLES,
  D137_DEFAULT_DECISION_INTERVAL_TICKS,
  D137_DEFAULT_MAX_TICKS,
  D137_SEALED_SEEDS,
  D137_TOURNAMENT_ARENAS,
  D137_V3_PARITY_EXPECTED_DIGEST,
  D137_V3_PARITY_SEED,
  D137_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D137ArenaId,
  D137ArenaSummary,
  D137CommanderId,
  D137H2HVsRulesEntry,
  D137LadderEntry,
  D137MatchOutcome,
  D137MatchRequest,
  D137MatchResult,
  D137PromotionGateEvaluation,
  D137TournamentReport,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function checkConservationAndTrueDead(
  sim: BattleSimulation,
  prevDeathsByForm: number[],
): { conservationViolations: number; trueDeadViolations: number } {
  let conservationViolations = 0;
  let trueDeadViolations = 0;

  const pop = sim.getPopulationCounts();
  if (pop.alive + pop.dead + pop.withdrawn !== pop.totalRepresented) {
    conservationViolations += 1;
  }

  for (let i = 0; i < sim.formations.length; i += 1) {
    const f = sim.formations[i];
    if (f.aliveCount < 0 || f.deaths < 0 || f.routingCount < 0) conservationViolations += 1;
    if (f.routingCount > f.aliveCount) conservationViolations += 1;
    if (f.aliveCount + f.deaths > f.initialCount) conservationViolations += 1;
    if (f.deaths < prevDeathsByForm[i]) trueDeadViolations += 1;
    prevDeathsByForm[i] = f.deaths;
  }

  return { conservationViolations, trueDeadViolations };
}

export function computeD137V3ParityDigest(): string {
  const sim = new BattleSimulation(contestedRidge(D137_V3_PARITY_SEED), false);
  for (let i = 0; i < D137_V3_PARITY_TICK; i += 1) {
    sim.step(undefined, false);
  }
  return sim.getStateDigest();
}

export function runD137LiveMatch(req: D137MatchRequest): D137MatchResult {
  assertD137Seed(req.seed);

  const maxTicks = req.maxTicks ?? D137_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D137_DEFAULT_DECISION_INTERVAL_TICKS;
  const budgetMs = req.decisionBudgetMs ?? 0.5;
  const logicalTheater = resolveLogicalTheater(req.arena);

  const scenario = buildD135Scenario(req.arena, req.seed);
  const sim = BattleSimulation.forV4(scenario, false);

  const commanderIds = [req.seat0, req.seat1] as const;
  const profiles = [
    getD130CommanderProfile(req.seat0),
    getD130CommanderProfile(req.seat1),
  ] as const;
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((req.seed ^ 0x51a7c3) >>> 0),
    mulberry32((req.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

  const latenciesMs: [number[], number[]] = [[], []];
  const actionCounts: [Partial<Record<D84Action, number>>, Partial<Record<D84Action, number>>] = [
    {},
    {},
  ];
  const routedCounts: [
    Partial<Record<D130RoutedDoctrineId, number>>,
    Partial<Record<D130RoutedDoctrineId, number>>,
  ] = [{}, {}];
  const ordersIssued = [0, 0];
  const decisionsCount = [0, 0];

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanViolations = 0;

  for (let stepIdx = 0; stepIdx < maxTicks; stepIdx += 1) {
    sim.step(undefined, false);

    if (sim.tick === 1 || sim.tick % decisionIntervalTicks === 0) {
      for (const side of [0, 1] as const) {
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

        const t0 = nowMs();
        let decision;
        if (commanderIds[side] === 'theater_meta_router_v2') {
          const out = decideTheaterMetaRouterV2(
            extraction.observation,
            memories[side],
            rngs[side],
          );
          decision = out.decision;
          const rKey = out.resolution.selectedCommander;
          routedCounts[side][rKey] = (routedCounts[side][rKey] ?? 0) + 1;
        } else {
          decision = profiles[side].decide(
            extraction.observation,
            memories[side],
            rngs[side],
          );
          const selfKey = commanderIds[side] as D130RoutedDoctrineId;
          routedCounts[side][selfKey] = (routedCounts[side][selfKey] ?? 0) + 1;
        }
        const dt = Math.max(0, nowMs() - t0);
        latenciesMs[side].push(dt);
        decisionsCount[side] += 1;
        actionCounts[side][decision.action] = (actionCounts[side][decision.action] ?? 0) + 1;

        const applied = applyDecisionToLiveSim(
          sim,
          armyId,
          decision,
          extraction.frame,
        );
        ordersIssued[side] += applied.ordersIssued;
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

  const summaries = sim.getArmySummaries();
  const s0 = summaries[0];
  const s1 = summaries[1];
  const controlTicks = sim.mission?.current.score.controlTicks ?? [0, 0];
  const c0 = controlTicks[0] ?? 0;
  const c1 = controlTicks[1] ?? 0;

  const s0AliveRatio = s0.alive / Math.max(1, s0.initial);
  const s1AliveRatio = s1.alive / Math.max(1, s1.initial);
  const s0KillRatio = s1.casualties / Math.max(1, s1.initial);
  const s1KillRatio = s0.casualties / Math.max(1, s0.initial);
  const totalControl = Math.max(1, c0 + c1);
  const s0ControlRatio = c0 + c1 > 0 ? c0 / totalControl : 0.5;
  const s1ControlRatio = c0 + c1 > 0 ? c1 / totalControl : 0.5;

  const seat0Score = Number(
    (0.45 * s0AliveRatio + 0.30 * s0KillRatio + 0.25 * s0ControlRatio).toFixed(6),
  );
  const seat1Score = Number(
    (0.45 * s1AliveRatio + 0.30 * s1KillRatio + 0.25 * s1ControlRatio).toFixed(6),
  );
  const scoreMargin = Number((seat0Score - seat1Score).toFixed(6));

  const endedByWinnerArmyId = sim.winnerArmyId === 0 || sim.winnerArmyId === 1;
  let outcome: D137MatchOutcome = 'draw';
  if (sim.winnerArmyId === 0) outcome = 'seat0_win';
  else if (sim.winnerArmyId === 1) outcome = 'seat1_win';
  else if (scoreMargin > 0.002) outcome = 'seat0_win';
  else if (scoreMargin < -0.002) outcome = 'seat1_win';

  return {
    pairId: req.pairId,
    isSwapped: req.isSwapped,
    seed: req.seed,
    arena: req.arena,
    logicalTheater,
    seat0: req.seat0,
    seat1: req.seat1,
    outcome,
    endedByWinnerArmyId,
    seat0Score,
    seat1Score,
    scoreMargin,
    ticksPlayed: sim.tick,
    totalDeaths: s0.casualties + s1.casualties,
    seat0Initial: s0.initial,
    seat1Initial: s1.initial,
    seat0Alive: s0.alive,
    seat1Alive: s1.alive,
    seat0Deaths: s0.casualties,
    seat1Deaths: s1.casualties,
    seat0Routing: s0.routing,
    seat1Routing: s1.routing,
    seat0ControlTicks: c0,
    seat1ControlTicks: c1,
    seat0OrdersIssued: ordersIssued[0],
    seat1OrdersIssued: ordersIssued[1],
    seat0Decisions: decisionsCount[0],
    seat1Decisions: decisionsCount[1],
    seat0ActionCounts: actionCounts[0],
    seat1ActionCounts: actionCounts[1],
    seat0RoutedCounts: routedCounts[0],
    seat1RoutedCounts: routedCounts[1],
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
    seat0Latency: computeLatencyStats(latenciesMs[0], budgetMs),
    seat1Latency: computeLatencyStats(latenciesMs[1], budgetMs),
    seat0LatenciesMs: latenciesMs[0],
    seat1LatenciesMs: latenciesMs[1],
    finalStateDigest: sim.getStateDigest(),
  };
}

export function buildD137SeedSchedule(
  seed: number,
  options?: {
    arenas?: readonly D137ArenaId[];
    commanders?: readonly D137CommanderId[];
    maxTicks?: number;
    decisionIntervalTicks?: number;
  },
): D137MatchRequest[] {
  assertD137Seed(seed);
  const arenas = options?.arenas ?? D137_TOURNAMENT_ARENAS;
  const commanders = options?.commanders ?? D137_COMMANDERS;
  const reqs: D137MatchRequest[] = [];

  for (const arena of arenas) {
    for (let i = 0; i < commanders.length; i += 1) {
      for (let j = i + 1; j < commanders.length; j += 1) {
        const a = commanders[i];
        const b = commanders[j];
        const pairId = `${arena}:${seed}:${a}_vs_${b}`;
        reqs.push({
          pairId,
          isSwapped: false,
          seed,
          arena,
          seat0: a,
          seat1: b,
          maxTicks: options?.maxTicks,
          decisionIntervalTicks: options?.decisionIntervalTicks,
        });
        reqs.push({
          pairId,
          isSwapped: true,
          seed,
          arena,
          seat0: b,
          seat1: a,
          maxTicks: options?.maxTicks,
          decisionIntervalTicks: options?.decisionIntervalTicks,
        });
      }
    }
  }
  return reqs;
}

export function runD137SeedShard(
  seed: number,
  options?: {
    arenas?: readonly D137ArenaId[];
    commanders?: readonly D137CommanderId[];
    maxTicks?: number;
    decisionIntervalTicks?: number;
  },
): D137MatchResult[] {
  const schedule = buildD137SeedSchedule(seed, options);
  return schedule.map((req) => runD137LiveMatch(req));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

export function evaluateD137PromotionGate(options: {
  ladder: D137LadderEntry[];
  h2hVsRules: D137H2HVsRulesEntry[];
  violations: {
    conservation: number;
    trueDead: number;
    fogLeak: number;
    nan: number;
  };
  v3ParityDigest: string;
}): D137PromotionGateEvaluation {
  const { ladder, h2hVsRules, violations, v3ParityDigest } = options;
  const rulesEntry = ladder.find((e) => e.commander === 'rules_baseline') ?? {
    btElo: 1500,
    ciLow: 1500,
    ciHigh: 1500,
    winRate: 0.5,
  };
  const neuralLadder = ladder.filter((e) => e.commander !== 'rules_baseline');
  const topNeural = neuralLadder[0];
  const topH2H = h2hVsRules.find((h) => h.challenger === topNeural.commander) ?? {
    challenger: topNeural.commander,
    wins: 0,
    draws: 0,
    losses: 0,
    games: 0,
    winRate: 0,
    scoreRate: 0,
    binomialP: 1,
    eloDiff: 0,
    ciSeparated: false,
    overallWrGateMet: false,
    binomialGateMet: false,
    meanScoreDelta: 0,
  };

  const integrityGateMet =
    violations.conservation === 0 &&
    violations.trueDead === 0 &&
    violations.fogLeak === 0 &&
    violations.nan === 0;
  const parityGateMet = v3ParityDigest === D137_V3_PARITY_EXPECTED_DIGEST;
  const wrGateMet = topNeural.winRate >= 0.55;
  const ciGateMet = topH2H.ciSeparated && topH2H.eloDiff > 0;
  const binomialGateMet = topH2H.binomialP < 0.05 && topH2H.wins > topH2H.losses;

  let verdict: D137PromotionGateEvaluation['verdict'] = 'HOLD';
  let rationale = '';

  if (!integrityGateMet || !parityGateMet) {
    verdict = 'REJECT';
    rationale = `REJECT due to integrity/parity failure (integrity=${integrityGateMet}, parity=${parityGateMet}).`;
  } else if (topH2H.eloDiff <= 0) {
    verdict = 'REJECT';
    rationale = `REJECT: top neural commander ${topNeural.commander} (${topNeural.btElo.toFixed(2)}) did not outperform rules_baseline (${rulesEntry.btElo.toFixed(2)}).`;
  } else if (wrGateMet && ciGateMet && binomialGateMet) {
    verdict = 'PROMOTE';
    rationale = `PROMOTE: ${topNeural.commander} beats rules_baseline by +${topH2H.eloDiff.toFixed(2)} Elo with 95% CI separation, overall WR ${(topNeural.winRate * 100).toFixed(1)}% >= 55.0%, and H2H p=${topH2H.binomialP.toFixed(6)} < 0.05.`;
  } else {
    const missing: string[] = [];
    if (!wrGateMet) missing.push(`overall WR ${(topNeural.winRate * 100).toFixed(1)}% < 55.0%`);
    if (!ciGateMet) missing.push('95% Elo CIs overlap rules_baseline');
    if (!binomialGateMet) missing.push(`H2H binomial p=${topH2H.binomialP.toFixed(6)} >= 0.05`);
    verdict = 'HOLD';
    rationale = `HOLD: ${topNeural.commander} leads rules_baseline by +${topH2H.eloDiff.toFixed(2)} Elo (${(topNeural.winRate * 100).toFixed(1)}% WR) with clean integrity/parity, but missing: ${missing.join('; ')}.`;
  }

  return {
    verdict,
    candidate: topNeural.commander,
    candidateElo: topNeural.btElo,
    rulesElo: rulesEntry.btElo,
    eloDiff: Number((topNeural.btElo - rulesEntry.btElo).toFixed(2)),
    candidateOverallWinRate: topNeural.winRate,
    candidateH2HWinRate: topH2H.winRate,
    h2hBinomialP: topH2H.binomialP,
    ciSeparated: ciGateMet,
    wrGateMet,
    ciGateMet,
    binomialGateMet,
    integrityGateMet,
    parityGateMet,
    rationale,
  };
}

export function aggregateD137Tournament(options: {
  matches: D137MatchResult[];
  seeds?: readonly number[];
  label?: string;
  arenas?: readonly D137ArenaId[];
  commanders?: readonly D137CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapResamples?: number;
  v3ParityDigest?: string;
}): D137TournamentReport {
  const matches = options.matches;
  const seeds = options.seeds ?? D137_SEALED_SEEDS;
  const label = options.label ?? `${seeds.length}-seed-symmetric`;
  const arenas = options.arenas ?? D137_TOURNAMENT_ARENAS;
  const commanders = options.commanders ?? D137_COMMANDERS;
  const maxTicks = options.maxTicks ?? D137_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D137_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapResamples = options.bootstrapResamples ?? D137_DEFAULT_BOOTSTRAP_RESAMPLES;

  const btMatches = matches.map((m) => ({
    ...m,
    split: 'sealed' as const,
    theater: m.logicalTheater,
  }));
  const d130Cmds = commanders as unknown as Parameters<typeof computeD130BradleyTerryElo>[0];
  const d130Matches = btMatches as unknown as Parameters<typeof computeD130BradleyTerryElo>[1];
  const eloMap = computeD130BradleyTerryElo(d130Cmds, d130Matches);
  const ciMap = computeD130BootstrapEloCi(d130Cmds, d130Matches, {
    resamples: bootstrapResamples,
  });

  let conservation = 0;
  let trueDead = 0;
  let fogLeak = 0;
  let nan = 0;
  let totalDecisions = 0;
  let seat0WinsAll = 0;
  let seat1WinsAll = 0;

  for (const m of matches) {
    conservation += m.conservationViolations;
    trueDead += m.trueDeadViolations;
    fogLeak += m.fogLeakViolations;
    nan += m.nanViolations;
    totalDecisions += m.seat0Decisions + m.seat1Decisions;
    if (m.outcome === 'seat0_win') seat0WinsAll += 1;
    else if (m.outcome === 'seat1_win') seat1WinsAll += 1;
  }

  const ladderUnsorted: D137LadderEntry[] = commanders.map((cmd) => {
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let deltaSum = 0;
    const allLat: number[] = [];

    for (const m of matches) {
      if (m.seat0 === cmd) {
        if (m.outcome === 'seat0_win') wins += 1;
        else if (m.outcome === 'seat1_win') losses += 1;
        else draws += 1;
        deltaSum += m.scoreMargin;
        if (m.seat0LatenciesMs) allLat.push(...m.seat0LatenciesMs);
      } else if (m.seat1 === cmd) {
        if (m.outcome === 'seat1_win') wins += 1;
        else if (m.outcome === 'seat0_win') losses += 1;
        else draws += 1;
        deltaSum -= m.scoreMargin;
        if (m.seat1LatenciesMs) allLat.push(...m.seat1LatenciesMs);
      }
    }
    const games = wins + draws + losses;
    allLat.sort((a, b) => a - b);
    const ci = ciMap[cmd as keyof typeof ciMap] ?? { low: 1500, high: 1500 };
    return {
      rank: 0,
      commander: cmd,
      btElo: Number((eloMap[cmd as keyof typeof eloMap] ?? 1500).toFixed(2)),
      ciLow: Number(ci.low.toFixed(2)),
      ciHigh: Number(ci.high.toFixed(2)),
      wins,
      draws,
      losses,
      games,
      winRate: Number((games > 0 ? wins / games : 0).toFixed(4)),
      scoreRate: Number((games > 0 ? (wins + 0.5 * draws) / games : 0).toFixed(4)),
      meanScoreDelta: Number((games > 0 ? deltaSum / games : 0).toFixed(6)),
      medianLatencyMs: Number(percentile(allLat, 0.5).toFixed(4)),
      p95LatencyMs: Number(percentile(allLat, 0.95).toFixed(4)),
    };
  });

  ladderUnsorted.sort((a, b) => b.btElo - a.btElo || b.winRate - a.winRate);
  const ladder = ladderUnsorted.map((e, idx) => ({ ...e, rank: idx + 1 }));

  const rulesEntry = ladder.find((e) => e.commander === 'rules_baseline');
  const h2hVsRules: D137H2HVsRulesEntry[] = commanders
    .filter((c) => c !== 'rules_baseline')
    .map((challenger) => {
      let wins = 0;
      let draws = 0;
      let losses = 0;
      let deltaSum = 0;
      for (const m of matches) {
        if (m.seat0 === challenger && m.seat1 === 'rules_baseline') {
          if (m.outcome === 'seat0_win') wins += 1;
          else if (m.outcome === 'seat1_win') losses += 1;
          else draws += 1;
          deltaSum += m.scoreMargin;
        } else if (m.seat1 === challenger && m.seat0 === 'rules_baseline') {
          if (m.outcome === 'seat1_win') wins += 1;
          else if (m.outcome === 'seat0_win') losses += 1;
          else draws += 1;
          deltaSum -= m.scoreMargin;
        }
      }
      const games = wins + draws + losses;
      const chEntry = ladder.find((e) => e.commander === challenger)!;
      const ciSeparated = rulesEntry
        ? chEntry.ciLow > rulesEntry.ciHigh || chEntry.ciHigh < rulesEntry.ciLow
        : false;
      const binomialP = Number(exactTwoSidedBinomialP(wins, losses).toFixed(6));
      return {
        challenger,
        wins,
        draws,
        losses,
        games,
        winRate: Number((games > 0 ? wins / games : 0).toFixed(4)),
        scoreRate: Number((games > 0 ? (wins + 0.5 * draws) / games : 0).toFixed(4)),
        binomialP,
        eloDiff: Number((chEntry.btElo - (rulesEntry?.btElo ?? 1500)).toFixed(2)),
        ciSeparated,
        overallWrGateMet: chEntry.winRate >= 0.55,
        binomialGateMet: binomialP < 0.05 && wins > losses,
        meanScoreDelta: Number((games > 0 ? deltaSum / games : 0).toFixed(6)),
      };
    });

  const perArena: D137ArenaSummary[] = arenas.map((arena) => {
    const aMatches = matches.filter((m) => m.arena === arena);
    const aBt = aMatches.map((m) => ({
      ...m,
      split: 'sealed' as const,
      theater: m.logicalTheater,
    }));
    const aElo = computeD130BradleyTerryElo(
      d130Cmds,
      aBt as unknown as Parameters<typeof computeD130BradleyTerryElo>[1],
    );
    let s0w = 0;
    let s1w = 0;
    let draws = 0;
    for (const m of aMatches) {
      if (m.outcome === 'seat0_win') s0w += 1;
      else if (m.outcome === 'seat1_win') s1w += 1;
      else draws += 1;
    }
    const byCommander = {} as D137ArenaSummary['byCommander'];
    for (const cmd of commanders) {
      let w = 0;
      let d = 0;
      let l = 0;
      for (const m of aMatches) {
        if (m.seat0 === cmd) {
          if (m.outcome === 'seat0_win') w += 1;
          else if (m.outcome === 'seat1_win') l += 1;
          else d += 1;
        } else if (m.seat1 === cmd) {
          if (m.outcome === 'seat1_win') w += 1;
          else if (m.outcome === 'seat0_win') l += 1;
          else d += 1;
        }
      }
      const g = w + d + l;
      byCommander[cmd] = {
        btElo: Number((aElo[cmd as keyof typeof aElo] ?? 1500).toFixed(2)),
        wins: w,
        draws: d,
        losses: l,
        winRate: Number((g > 0 ? w / g : 0).toFixed(4)),
        scoreRate: Number((g > 0 ? (w + 0.5 * d) / g : 0).toFixed(4)),
      };
    }
    return {
      arena,
      matches: aMatches.length,
      decisiveMatches: s0w + s1w,
      seat0Wins: s0w,
      seat1Wins: s1w,
      draws,
      seat0Bias: Number(((s0w - s1w) / Math.max(1, aMatches.length)).toFixed(4)),
      byCommander,
    };
  });

  const violations = { conservation, trueDead, fogLeak, nan };
  const v3ParityDigest = options.v3ParityDigest ?? computeD137V3ParityDigest();
  const promotionGate = evaluateD137PromotionGate({
    ladder,
    h2hVsRules,
    violations,
    v3ParityDigest,
  });

  const payload = JSON.stringify({
    label,
    seeds,
    totalMatches: matches.length,
    ladder: ladder.map((e) => [e.commander, e.btElo, e.wins, e.draws, e.losses]),
    perArena: perArena.map((a) => [a.arena, a.seat0Bias, a.decisiveMatches]),
    verdict: promotionGate.verdict,
  });

  return {
    delivery: 137,
    label,
    seedCount: seeds.length,
    seeds,
    arenas,
    commanders,
    maxTicks,
    decisionIntervalTicks,
    bootstrapResamples,
    totalMatches: matches.length,
    decisiveMatches: seat0WinsAll + seat1WinsAll,
    totalDecisions,
    overallSeat0Bias: Number(
      ((seat0WinsAll - seat1WinsAll) / Math.max(1, matches.length)).toFixed(4),
    ),
    ladder,
    h2hVsRules,
    perArena,
    violations,
    promotionGate,
    v3ParityDigest,
    reportDigest: digestState(payload),
    matches,
  };
}
