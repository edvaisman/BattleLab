import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  buildLiveScenario,
  computeLatencyStats,
  createInitialMemory,
  extractLiveLawfulObservation,
  mulberry32,
  type D84Action,
} from '../d113_attention_memory_v3/index.js';
import { decideTheaterMetaRouterV1 } from '../d123_theater_meta_router/index.js';
import { decideTheaterMetaRouterV2, getD130CommanderProfile } from './router.js';
import {
  assertD130SealedSeed,
  D130_DEFAULT_DECISION_INTERVAL_TICKS,
  D130_DEFAULT_MAX_TICKS,
} from './seeds.js';
import type {
  D113MatchOutcome,
  D130MatchRequest,
  D130MatchResult,
  D130RoutedDoctrineId,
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

/**
 * Runs a single sealed live BattleSimulation match using D130 commander profiles
 * and strictly enforced D130 sealed seed bounds (198,500,000-198,999,999).
 */
export function runD130LiveMatch(req: D130MatchRequest): D130MatchResult {
  assertD130SealedSeed(req.seed);

  const maxTicks = req.maxTicks ?? D130_DEFAULT_MAX_TICKS;
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D130_DEFAULT_DECISION_INTERVAL_TICKS;
  const budgetMs = req.decisionBudgetMs ?? 0.5;

  const scenario = buildLiveScenario(req.theater, req.seed);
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
          req.theater,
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
        } else if (commanderIds[side] === 'theater_meta_router_v1') {
          const out = decideTheaterMetaRouterV1(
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
  let outcome: D113MatchOutcome = 'draw';
  if (sim.winnerArmyId === 0) outcome = 'seat0_win';
  else if (sim.winnerArmyId === 1) outcome = 'seat1_win';
  else if (scoreMargin > 0.002) outcome = 'seat0_win';
  else if (scoreMargin < -0.002) outcome = 'seat1_win';

  return {
    pairId: req.pairId,
    isSwapped: req.isSwapped,
    seed: req.seed,
    split: 'sealed',
    theater: req.theater,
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
