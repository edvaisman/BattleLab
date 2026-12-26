import {
  contestedRidge,
  mixedCrossing,
  supplyLines,
  type ArmyId,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { createInitialMemory, getD113CommanderProfile } from './commanders.js';
import { computeLatencyStats } from './elo.js';
import { extractLiveLawfulObservation } from './liveObserver.js';
import { applyDecisionToLiveSim } from './orderAdapter.js';
import {
  assertD113EsSeed,
  assertD113SeedInSplit,
  D113_DEFAULT_DECISION_INTERVAL_TICKS,
  D113_DEFAULT_MAX_TICKS,
  mulberry32,
} from './seeds.js';
import type {
  D84Action,
  D113CommanderId,
  D113CommanderProfile,
  D113MatchOutcome,
  D113MatchRequest,
  D113MatchResult,
  D97TheaterId,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function buildLiveScenario(theater: D97TheaterId, seed: number): ScenarioV1 {
  if (theater === 'v3_mixed_crossing') return mixedCrossing(seed);
  if (theater === 'v4_supply_lines') return supplyLines(seed);
  return contestedRidge(seed);
}

function checkConservationAndTrueDead(
  sim: BattleSimulation,
  prevDeathsByForm: number[],
): { conservationViolations: number; trueDeadViolations: number } {
  let conservationViolations = 0;
  let trueDeadViolations = 0;

  const pop = sim.getPopulationCounts();
  const accounted = pop.alive + pop.dead + pop.withdrawn;
  if (accounted !== pop.totalRepresented) {
    conservationViolations += 1;
  }

  for (let i = 0; i < sim.formations.length; i += 1) {
    const f = sim.formations[i];
    if (f.aliveCount < 0 || f.deaths < 0 || f.routingCount < 0) {
      conservationViolations += 1;
    }
    if (f.routingCount > f.aliveCount) {
      conservationViolations += 1;
    }
    if (f.aliveCount + f.deaths > f.initialCount) {
      conservationViolations += 1;
    }
    if (f.deaths < prevDeathsByForm[i]) {
      trueDeadViolations += 1;
    }
    prevDeathsByForm[i] = f.deaths;
  }

  return { conservationViolations, trueDeadViolations };
}

export interface D113ProfileMatchResult {
  outcome: D113MatchOutcome;
  seat0Score: number;
  seat1Score: number;
  scoreMargin: number;
  ticksPlayed: number;
  totalDeaths: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
}

/**
 * Lightweight dev-only ES match evaluator running directly inside live BattleSimulation.
 * Strictly enforces dev-only ES seed bounds (165,000,000-165,499,999).
 */
export function runLiveEsMatch(params: {
  seed: number;
  theater: D97TheaterId;
  seat0: D113CommanderProfile;
  seat1: D113CommanderProfile;
  maxTicks?: number;
  decisionIntervalTicks?: number;
}): D113ProfileMatchResult {
  assertD113EsSeed(params.seed);

  const maxTicks = params.maxTicks ?? D113_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    params.decisionIntervalTicks ?? D113_DEFAULT_DECISION_INTERVAL_TICKS;

  const scenario = buildLiveScenario(params.theater, params.seed);
  const sim = BattleSimulation.forV4(scenario, false);

  const profiles = [params.seat0, params.seat1] as const;
  const memories = [createInitialMemory(), createInitialMemory()] as const;
  const rngs = [
    mulberry32((params.seed ^ 0x51a7c3) >>> 0),
    mulberry32((params.seed ^ 0x9b3e1d) >>> 0),
  ] as const;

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
          params.theater,
          maxTicks,
        );
        fogLeakViolations += extraction.fogLeakViolations;
        if (!Number.isFinite(extraction.observation.objectiveDelta) || !Number.isFinite(extraction.observation.own.supply) || !Number.isFinite(extraction.observation.own.morale)) {
          nanViolations += 1;
        }
        const decision = profiles[side].decide(
          extraction.observation,
          memories[side],
          rngs[side],
        );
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

  const seat0Score = 0.45 * s0AliveRatio + 0.30 * s0KillRatio + 0.25 * s0ControlRatio;
  const seat1Score = 0.45 * s1AliveRatio + 0.30 * s1KillRatio + 0.25 * s1ControlRatio;
  const scoreMargin = seat0Score - seat1Score;

  let outcome: D113MatchOutcome = 'draw';
  if (sim.winnerArmyId === 0) outcome = 'seat0_win';
  else if (sim.winnerArmyId === 1) outcome = 'seat1_win';
  else if (scoreMargin > 0.002) outcome = 'seat0_win';
  else if (scoreMargin < -0.002) outcome = 'seat1_win';

  return {
    outcome,
    seat0Score,
    seat1Score,
    scoreMargin,
    ticksPlayed: sim.tick,
    totalDeaths: s0.casualties + s1.casualties,
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanViolations,
  };
}

/**
 * Runs a single long-horizon live BattleSimulation match (default 1,600 ticks)
 * with neural commanders wired through the fog-safe observation + order pipeline.
 */
export function runLiveMatch(req: D113MatchRequest): D113MatchResult {
  assertD113SeedInSplit(req.seed, req.split);

  const maxTicks = req.maxTicks ?? D113_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D113_DEFAULT_DECISION_INTERVAL_TICKS;
  const budgetMs = req.decisionBudgetMs ?? 0.5;

  const scenario = buildLiveScenario(req.theater, req.seed);
  const sim = BattleSimulation.forV4(scenario, false);

  const profiles = [
    getD113CommanderProfile(req.seat0),
    getD113CommanderProfile(req.seat1),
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
          req.theater,
          maxTicks,
        );
        fogLeakViolations += extraction.fogLeakViolations;
        if (!Number.isFinite(extraction.observation.objectiveDelta) || !Number.isFinite(extraction.observation.own.supply) || !Number.isFinite(extraction.observation.own.morale)) {
          nanViolations += 1;
        }

        const t0 = nowMs();
        const decision = profiles[side].decide(
          extraction.observation,
          memories[side],
          rngs[side],
        );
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
  let outcome: D113MatchOutcome = 'draw';
  if (sim.winnerArmyId === 0) outcome = 'seat0_win';
  else if (sim.winnerArmyId === 1) outcome = 'seat1_win';
  else if (scoreMargin > 0.002) outcome = 'seat0_win';
  else if (scoreMargin < -0.002) outcome = 'seat1_win';

  return {
    pairId: req.pairId,
    isSwapped: req.isSwapped,
    seed: req.seed,
    split: req.split,
    theater: req.theater,
    seat0: req.seat0 as D113CommanderId,
    seat1: req.seat1 as D113CommanderId,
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
