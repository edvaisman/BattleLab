import { createInitialMemory, getCommanderProfile } from './commanders';
import { countFogLeakViolations, sanitizeLawfulObservation } from './lawfulObserver';
import { assertD75SeedInRange, createMulberry32, deriveSubSeed, hashStringHex } from './seeds';
import { getTheaterConfig } from './theaters';
import type {
  D75Action,
  D75CommanderDecision,
  D75DecisionLatencyStats,
  D75MatchOutcome,
  D75MatchRequest,
  D75MatchResult,
  D75RawObservation,
  D75Sector,
  D75SideState,
  D75TheaterConfig,
} from './types';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function totalAlive(side: D75SideState): number {
  return side.alive.left + side.alive.center + side.alive.right;
}

function createInitialSide(initialForce: number): D75SideState {
  const flank = Math.floor(initialForce * 0.28);
  const center = initialForce - flank * 2;
  return {
    initialForce,
    alive: { left: flank, center, right: flank },
    deaths: 0,
    routing: 0,
    supply: 1.0,
    morale: 1.0,
    objectiveControl: 0.5,
    reserveReady: Math.floor(initialForce * 0.24),
  };
}

function verifyConservation(side: D75SideState): number {
  const aliveSum = totalAlive(side);
  const accountTotal = aliveSum + side.deaths + side.routing;
  let violations = 0;
  if (accountTotal !== side.initialForce) violations += 1;
  if (side.alive.left < 0 || side.alive.center < 0 || side.alive.right < 0) violations += 1;
  if (side.deaths < 0 || side.routing < 0) violations += 1;
  return violations;
}

function applyCasualties(side: D75SideState, sector: D75Sector, rawLosses: number, routeFraction: number): void {
  const available = side.alive[sector];
  const clamped = Math.max(0, Math.min(available, Math.round(rawLosses)));
  if (clamped <= 0) return;
  const routingNow = Math.min(clamped, Math.round(clamped * clamp01(routeFraction)));
  const deathsNow = clamped - routingNow;
  side.alive[sector] -= clamped;
  side.deaths += deathsNow;
  side.routing += routingNow;
}

function rallyRouting(side: D75SideState, sector: D75Sector, count: number): void {
  const rallied = Math.max(0, Math.min(side.routing, Math.round(count)));
  if (rallied <= 0) return;
  side.routing -= rallied;
  side.alive[sector] += rallied;
}

function buildRawObservation(
  tick: number,
  theater: D75TheaterConfig,
  seat: 0 | 1,
  own: D75SideState,
  enemy: D75SideState,
  enemyLastAction: D75Action,
  rng: () => number,
): D75RawObservation {
  const sectors: readonly D75Sector[] = ['left', 'center', 'right'];
  const reports = sectors.map((sector) => {
    const staleness = Math.floor(rng() * (theater.reportStalenessMax + 1));
    const observedTick = Math.max(0, tick - staleness);
    const noiseFactor = 1 + (rng() * 2 - 1) * theater.reportNoiseScale * (1 + staleness / 220);
    const confidence = clamp01(0.92 - staleness / (theater.reportStalenessMax * 1.45) - rng() * 0.08);
    const pressureSignal = Math.max(-1, Math.min(1, (enemy.alive[sector] - own.alive[sector]) / 350));
    return {
      sector,
      observedTick,
      estimatedStrength: Math.max(0, enemy.alive[sector] * noiseFactor),
      confidence,
      stalenessTicks: staleness,
      pressureSignal,
    };
  });

  const progress = tick / Math.max(1, theater.maxTicks);
  const theaterPhase = progress < 0.3 ? 'opening' : progress < 0.72 ? 'mid' : 'endgame';

  // Intentionally include forbidden hidden/future fields to prove lawfulObserver strips them 100%.
  return {
    tick,
    maxTicks: theater.maxTicks,
    theater: theater.id,
    seat,
    own: {
      alive: { left: own.alive.left, center: own.alive.center, right: own.alive.right },
      totalAlive: totalAlive(own),
      deaths: own.deaths,
      routing: own.routing,
      supply: own.supply,
      morale: own.morale,
      objectiveControl: own.objectiveControl,
      reserveReady: own.reserveReady,
    },
    reports,
    objectiveDelta: own.objectiveControl - enemy.objectiveControl,
    theaterPhase,
    hiddenEnemyIntent: enemyLastAction,
    trueEnemyStrength: { left: enemy.alive.left, center: enemy.alive.center, right: enemy.alive.right },
    enemySupplySecret: enemy.supply,
    enemyQueuedAction: enemyLastAction,
    futureTickReport: {
      observedTick: tick + theater.tickStep,
      sector: 'center',
      estimatedStrength: enemy.alive.center,
    },
  };
}

function matchupEdge(a: D75Action, b: D75Action, theater: D75TheaterConfig): number {
  // Exact zero-sum antisymmetric tactical rock-paper-scissors bonus: f(a,b) === -f(b,a).
  if (a === b) return 0;
  const raw = (x: D75Action, y: D75Action): number => {
    if (x === 'flank_left' && y === 'push_center') return 0.14 * theater.flankMultiplier;
    if (x === 'flank_right' && y === 'push_center') return 0.14 * theater.flankMultiplier;
    if (x === 'interdict_supply' && y === 'hold_center') return 0.16 * (1 + theater.objectiveWeightSupply);
    if (x === 'interdict_supply' && y === 'coordinated_push') return 0.10;
    if (x === 'feint_and_probe' && y === 'hold_center') return 0.13 + theater.crossingPenalty * 0.4;
    if (x === 'feint_and_probe' && y === 'screen_and_reserve') return 0.08;
    if (x === 'coordinated_push' && y === 'feint_and_probe') return 0.15;
    if (x === 'coordinated_push' && y === 'flank_left') return 0.11;
    if (x === 'coordinated_push' && y === 'flank_right') return 0.11;
    if (x === 'screen_and_reserve' && y === 'interdict_supply') return 0.12;
    if (x === 'screen_and_reserve' && y === 'flank_left') return 0.09;
    if (x === 'screen_and_reserve' && y === 'flank_right') return 0.09;
    if (x === 'hold_center' && y === 'push_center') return 0.12 + theater.centerDefenseBonus * 0.3;
    if (x === 'push_center' && y === 'screen_and_reserve') return 0.09 - theater.crossingPenalty * 0.3;
    if (x === 'push_center' && y === 'interdict_supply') return 0.11;
    return 0;
  };
  return raw(a, b) - raw(b, a);
}

function summarizeLatency(samples: number[], budgetMs: number): D75DecisionLatencyStats {
  if (samples.length === 0) {
    return { count: 0, totalMs: 0, meanMs: 0, p95Ms: 0, maxMs: 0, budgetExceeded: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const totalMs = samples.reduce((acc, v) => acc + v, 0);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  const budgetExceeded = samples.filter((v) => v > budgetMs).length;
  return {
    count: samples.length,
    totalMs: Number(totalMs.toFixed(4)),
    meanMs: Number((totalMs / samples.length).toFixed(4)),
    p95Ms: Number(sorted[p95Idx].toFixed(4)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(4)),
    budgetExceeded,
  };
}

function computeSideScore(side: D75SideState, theater: D75TheaterConfig): number {
  const aliveRatio = totalAlive(side) / side.initialForce;
  const raw =
    theater.objectiveWeightForce * aliveRatio +
    theater.objectiveWeightControl * side.objectiveControl +
    theater.objectiveWeightSupply * side.supply;
  return Number((raw * 100).toFixed(4));
}

function resolveTurnStep(
  sideA: D75SideState,
  sideB: D75SideState,
  decA: D75CommanderDecision,
  decB: D75CommanderDecision,
  theater: D75TheaterConfig,
  turnNoiseA: number,
  turnNoiseB: number,
): void {
  const edgeAB = matchupEdge(decA.action, decB.action, theater);
  const aliveA = totalAlive(sideA);
  const aliveB = totalAlive(sideB);

  // Supply and reserve updates (symmetric rules).
  const supplyDrainA =
    theater.supplyDrainPerTick * (0.75 + 0.5 * decA.commitment) +
    (decB.action === 'interdict_supply' ? theater.interdictSupplyPenalty : 0) -
    (decA.action === 'screen_and_reserve' ? 0.035 : 0);
  const supplyDrainB =
    theater.supplyDrainPerTick * (0.75 + 0.5 * decB.commitment) +
    (decA.action === 'interdict_supply' ? theater.interdictSupplyPenalty : 0) -
    (decB.action === 'screen_and_reserve' ? 0.035 : 0);

  sideA.supply = clamp01(sideA.supply - supplyDrainA);
  sideB.supply = clamp01(sideB.supply - supplyDrainB);

  if (decA.action === 'screen_and_reserve') {
    rallyRouting(sideA, decA.targetSector, Math.min(20, Math.floor(sideA.routing * 0.25)));
    sideA.reserveReady = Math.min(260, sideA.reserveReady + 18);
  } else {
    sideA.reserveReady = Math.max(40, sideA.reserveReady - Math.round(decA.commitment * 14));
  }
  if (decB.action === 'screen_and_reserve') {
    rallyRouting(sideB, decB.targetSector, Math.min(20, Math.floor(sideB.routing * 0.25)));
    sideB.reserveReady = Math.min(260, sideB.reserveReady + 18);
  } else {
    sideB.reserveReady = Math.max(40, sideB.reserveReady - Math.round(decB.commitment * 14));
  }

  // Combat power for each side (strictly symmetric formula).
  const powerA =
    (aliveA / sideA.initialForce) *
    (0.55 + 0.25 * sideA.supply + 0.20 * sideA.morale) *
    (0.85 + 0.28 * decA.commitment) *
    (1 + edgeAB + turnNoiseA);
  const powerB =
    (aliveB / sideB.initialForce) *
    (0.55 + 0.25 * sideB.supply + 0.20 * sideB.morale) *
    (0.85 + 0.28 * decB.commitment) *
    (1 - edgeAB + turnNoiseB);

  const baseLossRate = 0.044 + (theater.id === 'river_crossing' ? 0.008 : 0.0);
  const defModA = decA.action === 'hold_center' ? 1 - theater.centerDefenseBonus * 0.45 : 1;
  const defModB = decB.action === 'hold_center' ? 1 - theater.centerDefenseBonus * 0.45 : 1;

  const lossA = aliveA * baseLossRate * (powerB / Math.max(0.25, powerA + powerB)) * 2 * defModA;
  const lossB = aliveB * baseLossRate * (powerA / Math.max(0.25, powerA + powerB)) * 2 * defModB;

  const routeFracA = clamp01(0.22 + (1 - sideA.morale) * 0.35 + (decA.action === 'screen_and_reserve' ? 0.08 : 0));
  const routeFracB = clamp01(0.22 + (1 - sideB.morale) * 0.35 + (decB.action === 'screen_and_reserve' ? 0.08 : 0));

  applyCasualties(sideA, decB.targetSector, lossA, routeFracA);
  applyCasualties(sideB, decA.targetSector, lossB, routeFracB);

  // Objective control update (exact zero-sum around 0.5).
  const controlDelta =
    0.11 * (powerA - powerB) +
    0.05 * edgeAB +
    0.025 * (decA.action === 'coordinated_push' ? 1 : 0) -
    0.025 * (decB.action === 'coordinated_push' ? 1 : 0);

  sideA.objectiveControl = clamp01(sideA.objectiveControl + controlDelta);
  sideB.objectiveControl = clamp01(1 - sideA.objectiveControl);

  // Morale update (symmetric).
  const moraleDeltaA = (powerA - powerB) * 0.09 - (1 - sideA.supply) * 0.03 + (decA.action === 'screen_and_reserve' ? 0.03 : 0);
  const moraleDeltaB = (powerB - powerA) * 0.09 - (1 - sideB.supply) * 0.03 + (decB.action === 'screen_and_reserve' ? 0.03 : 0);
  sideA.morale = clamp01(sideA.morale + moraleDeltaA);
  sideB.morale = clamp01(sideB.morale + moraleDeltaB);
}

/**
 * Runs a single deterministic match between seat0 and seat1.
 * Side-swap fairness is guaranteed by:
 * 1. Exact symmetric initial states.
 * 2. Identical mirrored combat resolution & conservation rules.
 * 3. Independent symmetric RNG streams derived solely from (seed, theater, 'obsA'/'obsB'/'turn').
 */
export function runD75Match(req: D75MatchRequest): D75MatchResult {
  assertD75SeedInRange(req.seed, req.split);
  const theater = getTheaterConfig(req.theater);
  const cmd0 = getCommanderProfile(req.seat0);
  const cmd1 = getCommanderProfile(req.seat1);
  const decisionBudgetMs = req.decisionBudgetMs ?? 12.0;

  const side0 = createInitialSide(theater.initialForcePerSide);
  const side1 = createInitialSide(theater.initialForcePerSide);
  const mem0 = createInitialMemory();
  const mem1 = createInitialMemory();

  // Symmetric observation/decision RNG streams tied to seat-independent match roles
  // so swapping seats gives each commander the exact mirrored stochastic environment.
  const obsRng0 = createMulberry32(deriveSubSeed(req.seed, `${req.theater}:obs:0`));
  const obsRng1 = createMulberry32(deriveSubSeed(req.seed, `${req.theater}:obs:1`));
  const decRng0 = createMulberry32(deriveSubSeed(req.seed, `${req.theater}:dec:0`));
  const decRng1 = createMulberry32(deriveSubSeed(req.seed, `${req.theater}:dec:1`));
  const combatRng = createMulberry32(deriveSubSeed(req.seed, `${req.theater}:combat`));

  const lat0: number[] = [];
  const lat1: number[] = [];
  let conservationViolations = 0;
  let fogLeakViolations = 0;
  let lastAction0: D75Action = 'hold_center';
  let lastAction1: D75Action = 'hold_center';
  let ticksPlayed = 0;

  for (let tick = theater.tickStep; tick <= theater.maxTicks; tick += theater.tickStep) {
    const raw0 = buildRawObservation(tick, theater, 0, side0, side1, lastAction1, obsRng0);
    const raw1 = buildRawObservation(tick, theater, 1, side1, side0, lastAction0, obsRng1);

    const obs0 = sanitizeLawfulObservation(raw0);
    const obs1 = sanitizeLawfulObservation(raw1);

    fogLeakViolations += countFogLeakViolations(obs0);
    fogLeakViolations += countFogLeakViolations(obs1);

    const t0Start = nowMs();
    const d0 = cmd0.decide(obs0, mem0, decRng0);
    lat0.push(nowMs() - t0Start);

    const t1Start = nowMs();
    const d1 = cmd1.decide(obs1, mem1, decRng1);
    lat1.push(nowMs() - t1Start);

    lastAction0 = d0.action;
    lastAction1 = d1.action;

    // Draw symmetric combat noise centered at 0.
    const nBase = (combatRng() - 0.5) * 0.03;
    resolveTurnStep(side0, side1, d0, d1, theater, nBase, -nBase);

    conservationViolations += verifyConservation(side0);
    conservationViolations += verifyConservation(side1);
    ticksPlayed = tick;
  }

  const seat0Score = computeSideScore(side0, theater);
  const seat1Score = computeSideScore(side1, theater);
  const scoreMargin = Number((seat0Score - seat1Score).toFixed(4));

  let outcome: D75MatchOutcome = 'draw';
  if (scoreMargin > 0.25) outcome = 'seat0_win';
  else if (scoreMargin < -0.25) outcome = 'seat1_win';

  const seat0Remaining = totalAlive(side0);
  const seat1Remaining = totalAlive(side1);

  const digest = hashStringHex(
    [
      req.pairId,
      req.isSwapped ? 'swap' : 'norm',
      req.seed,
      req.theater,
      req.seat0,
      req.seat1,
      outcome,
      seat0Score.toFixed(4),
      seat1Score.toFixed(4),
      seat0Remaining,
      seat1Remaining,
      side0.deaths,
      side1.deaths,
      conservationViolations,
      fogLeakViolations,
    ].join('|'),
  );

  return {
    pairId: req.pairId,
    isSwapped: req.isSwapped,
    seed: req.seed,
    split: req.split,
    theater: req.theater,
    seat0: req.seat0,
    seat1: req.seat1,
    outcome,
    seat0Score,
    seat1Score,
    scoreMargin,
    ticksPlayed,
    seat0Remaining,
    seat1Remaining,
    seat0Deaths: side0.deaths,
    seat1Deaths: side1.deaths,
    seat0Objective: Number(side0.objectiveControl.toFixed(4)),
    seat1Objective: Number(side1.objectiveControl.toFixed(4)),
    conservationViolations,
    fogLeakViolations,
    seat0Latency: summarizeLatency(lat0, decisionBudgetMs),
    seat1Latency: summarizeLatency(lat1, decisionBudgetMs),
    digest,
  };
}
