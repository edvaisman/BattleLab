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
import { buildD141Scenario, resolveD141LogicalTheater } from './arenas.js';
import {
  assertD141Seed,
  D137_BASELINE_SEAT0_BIAS,
  D141_COMMANDERS,
  D141_DEFAULT_BOOTSTRAP_RESAMPLES,
  D141_DEFAULT_DECISION_INTERVAL_TICKS,
  D141_DEFAULT_MAX_TICKS,
  D141_SEALED_SEEDS,
  D141_TOURNAMENT_ARENAS,
  D141_V3_PARITY_SEED,
  D141_V3_PARITY_TICK,
} from './seeds.js';
import type {
  D141ArenaSummary,
  D141CommanderId,
  D141H2HVsRulesEntry,
  D141LadderEntry,
  D141MatchOutcome,
  D141MatchRequest,
  D141MatchResult,
  D141PromotionGateVerdict,
  D141TournamentArenaId,
  D141TournamentReport,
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

export function computeD141V3ParityDigest(): string {
  const sim = new BattleSimulation(contestedRidge(D141_V3_PARITY_SEED), false);
  for (let i = 0; i < D141_V3_PARITY_TICK; i += 1) {
    sim.step(undefined, false);
  }
  return sim.getStateDigest();
}

export function runD141LiveMatch(req: D141MatchRequest): D141MatchResult {
  assertD141Seed(req.seed);

  const maxTicks = req.maxTicks ?? D141_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D141_DEFAULT_DECISION_INTERVAL_TICKS;
  const budgetMs = req.decisionBudgetMs ?? 0.5;
  const symmetricExecution = req.symmetricExecution ?? true;
  const logicalTheater = resolveD141LogicalTheater(req.arena);

  const scenario = buildD141Scenario(req.arena, req.seed);
  const sim = new BattleSimulation(
    scenario,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    symmetricExecution,
  );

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
      const order: readonly [0, 1] | readonly [1, 0] =
        symmetricExecution && sim.tick % 2 === 0 ? [1, 0] : [0, 1];
      for (const side of order) {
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
  let outcome: D141MatchOutcome = 'draw';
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
    symmetricExecution,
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

export function buildD141SeedSchedule(
  seed: number,
  options?: {
    arenas?: readonly D141TournamentArenaId[];
    commanders?: readonly D141CommanderId[];
    maxTicks?: number;
    decisionIntervalTicks?: number;
    symmetricExecution?: boolean;
  },
): D141MatchRequest[] {
  assertD141Seed(seed);
  const arenas = options?.arenas ?? D141_TOURNAMENT_ARENAS;
  const commanders = options?.commanders ?? D141_COMMANDERS;
  const symmetricExecution = options?.symmetricExecution ?? true;
  const reqs: D141MatchRequest[] = [];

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
          symmetricExecution,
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
          symmetricExecution,
        });
      }
    }
  }
  return reqs;
}

export function runD141SeedShard(
  seed: number,
  options?: {
    arenas?: readonly D141TournamentArenaId[];
    commanders?: readonly D141CommanderId[];
    maxTicks?: number;
    decisionIntervalTicks?: number;
    symmetricExecution?: boolean;
  },
): D141MatchResult[] {
  const schedule = buildD141SeedSchedule(seed, options);
  return schedule.map((req) => runD141LiveMatch(req));
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
}

export function evaluatePromotionGate(
  ladder: D141LadderEntry[],
  h2hVsRules: D141H2HVsRulesEntry[],
  violations: { conservation: number; trueDead: number; fogLeak: number; nan: number },
): { verdict: D141PromotionGateVerdict; reasons: string[] } {
  const reasons: string[] = [];
  const totalViolations =
    violations.conservation + violations.trueDead + violations.fogLeak + violations.nan;
  if (totalViolations > 0) {
    return {
      verdict: 'REJECT',
      reasons: [`Integrity violations detected (${totalViolations} total).`],
    };
  }

  const neuralQualifiers = h2hVsRules.filter((h) => {
    const entry = ladder.find((e) => e.commander === h.challenger);
    return (
      entry !== undefined &&
      entry.winRate >= 0.55 &&
      h.ciSeparated &&
      h.eloDiff > 0 &&
      h.binomialP < 0.05
    );
  });

  if (neuralQualifiers.length > 0) {
    for (const q of neuralQualifiers) {
      const entry = ladder.find((e) => e.commander === q.challenger)!;
      reasons.push(
        `${q.challenger} clears all gates: WR=${(entry.winRate * 100).toFixed(1)}% (>=55%), eloDiff=+${q.eloDiff.toFixed(2)}, 95% CI separated, binomialP=${q.binomialP.toFixed(6)} (<0.05).`,
      );
    }
    return { verdict: 'PROMOTE', reasons };
  }

  const allNeuralSignificantlyWorse =
    h2hVsRules.length > 0 &&
    h2hVsRules.every((h) => h.eloDiff < 0 && h.ciSeparated && h.binomialP < 0.05);
  if (allNeuralSignificantlyWorse) {
    reasons.push('All neural commanders significantly trail rules_baseline with separated 95% CIs and p<0.05.');
    return { verdict: 'REJECT', reasons };
  }

  const top = ladder[0];
  reasons.push(
    `Top commander ${top.commander} (Elo ${top.btElo.toFixed(2)}, WR ${(top.winRate * 100).toFixed(1)}%) does not clear all three promotion gates (overall WR >= 55.0%, 95% Elo CI separation vs rules_baseline, and two-sided H2H binomial p < 0.05).`,
  );
  return { verdict: 'HOLD', reasons };
}

export function aggregateD141Tournament(options: {
  matches: D141MatchResult[];
  seeds?: readonly number[];
  arenas?: readonly D141TournamentArenaId[];
  commanders?: readonly D141CommanderId[];
  maxTicks?: number;
  decisionIntervalTicks?: number;
  bootstrapResamples?: number;
  symmetricExecution?: boolean;
  v3ParityDigest?: string;
}): D141TournamentReport {
  const matches = options.matches;
  const seeds = options.seeds ?? D141_SEALED_SEEDS;
  const arenas = options.arenas ?? D141_TOURNAMENT_ARENAS;
  const commanders = options.commanders ?? D141_COMMANDERS;
  const maxTicks = options.maxTicks ?? D141_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    options.decisionIntervalTicks ?? D141_DEFAULT_DECISION_INTERVAL_TICKS;
  const bootstrapResamples = options.bootstrapResamples ?? D141_DEFAULT_BOOTSTRAP_RESAMPLES;
  const symmetricExecution = options.symmetricExecution ?? true;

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

  const ladderUnsorted: D141LadderEntry[] = commanders.map((cmd) => {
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
        allLat.push(...m.seat0LatenciesMs);
      } else if (m.seat1 === cmd) {
        if (m.outcome === 'seat1_win') wins += 1;
        else if (m.outcome === 'seat0_win') losses += 1;
        else draws += 1;
        deltaSum -= m.scoreMargin;
        allLat.push(...m.seat1LatenciesMs);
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
  const h2hVsRules: D141H2HVsRulesEntry[] = commanders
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
      return {
        challenger,
        wins,
        draws,
        losses,
        games,
        winRate: Number((games > 0 ? wins / games : 0).toFixed(4)),
        scoreRate: Number((games > 0 ? (wins + 0.5 * draws) / games : 0).toFixed(4)),
        binomialP: Number(exactTwoSidedBinomialP(wins, losses).toFixed(6)),
        eloDiff: Number((chEntry.btElo - (rulesEntry?.btElo ?? 1500)).toFixed(2)),
        ciSeparated,
        meanScoreDelta: Number((games > 0 ? deltaSum / games : 0).toFixed(6)),
      };
    });

  const perArena: D141ArenaSummary[] = arenas.map((arena) => {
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
    const byCommander = {} as D141ArenaSummary['byCommander'];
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
    const seat0Bias = Number(((s0w - s1w) / Math.max(1, aMatches.length)).toFixed(4));
    const d137Seat0Bias = D137_BASELINE_SEAT0_BIAS[arena];
    return {
      arena,
      matches: aMatches.length,
      decisiveMatches: s0w + s1w,
      seat0Wins: s0w,
      seat1Wins: s1w,
      draws,
      seat0Bias,
      d137Seat0Bias,
      seat0BiasAbsDeltaVsD137: Number((Math.abs(seat0Bias) - Math.abs(d137Seat0Bias)).toFixed(4)),
      byCommander,
    };
  });

  const overallSeat0Bias = Number(
    ((seat0WinsAll - seat1WinsAll) / Math.max(1, matches.length)).toFixed(4),
  );
  const d137OverallSeat0Bias = D137_BASELINE_SEAT0_BIAS.overall;
  const violations = { conservation, trueDead, fogLeak, nan };
  const gate = evaluatePromotionGate(ladder, h2hVsRules, violations);
  const v3ParityDigest = options.v3ParityDigest ?? computeD141V3ParityDigest();

  const payload = JSON.stringify({
    delivery: 141,
    symmetricExecution,
    seeds,
    totalMatches: matches.length,
    ladder: ladder.map((e) => [e.commander, e.btElo, e.wins, e.draws, e.losses]),
    perArena: perArena.map((a) => [a.arena, a.seat0Bias, a.decisiveMatches]),
  });

  return {
    delivery: 141,
    symmetricExecution,
    seeds,
    arenas,
    commanders,
    maxTicks,
    decisionIntervalTicks,
    bootstrapResamples,
    totalMatches: matches.length,
    decisiveMatches: seat0WinsAll + seat1WinsAll,
    totalDecisions,
    overallSeat0Bias,
    d137OverallSeat0Bias,
    overallSeat0BiasAbsDeltaVsD137: Number(
      (Math.abs(overallSeat0Bias) - Math.abs(d137OverallSeat0Bias)).toFixed(4),
    ),
    ladder,
    h2hVsRules,
    perArena,
    violations,
    promotionGateVerdict: gate.verdict,
    promotionGateReasons: gate.reasons,
    v3ParityDigest,
    reportDigest: digestState(payload),
    matches,
  };
}
