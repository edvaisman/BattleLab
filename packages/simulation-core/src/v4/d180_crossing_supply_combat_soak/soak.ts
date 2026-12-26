import type { ArmyId, ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import type { SimSnapshot } from '../../types.js';
import {
  applyDecisionToLiveSim,
  createInitialMemory,
  extractLiveLawfulObservation,
  hashStringHex,
  type D84CommanderMemory,
} from '../d113_attention_memory_v3/index.js';
import {
  buildD142ArenaScenario,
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
import { getD158CommanderProfile } from '../d158_24seed_router_v4_confirmation/router.js';
import {
  assertD180Seed,
  D180_ARENAS,
  D180_CROSSING_ARENA,
  D180_CROSSING_SEED,
  D180_DEFAULT_CHECKPOINT_TICK,
  D180_DEFAULT_DECISION_INTERVAL_TICKS,
  D180_DEFAULT_MAX_TICKS,
  D180_DELIVERY_ID,
  D180_EXPECTED_ROUTER_V4_DIGEST,
  D180_SEED_MAX,
  D180_SEED_MIN,
  D180_SNAPSHOT_INTERVAL_TICKS,
  D180_SOLDIERS_PER_ARMY,
  D180_SUPPLY_ARENA,
  D180_SUPPLY_SEED,
} from './seeds.js';
import type {
  D180AggregateLatencyStats,
  D180ArenaOutcomeSummary,
  D180CombatProgressionSample,
  D180CommanderId,
  D180CrossingSupplySoakReport,
  D180CrossingSupplySoakSummary,
  D180GateCheck,
  D180MatchRequest,
  D180MatchResult,
  D180RoutedDoctrineId,
  D180SeatSwapSymmetryCheck,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function round4(value: number): number {
  return Number(value.toFixed(4));
}

interface StatefulRng {
  next: () => number;
  getState: () => number;
  setState: (s: number) => void;
}

function createStatefulMulberry32(initialSeed: number): StatefulRng {
  let state = initialSeed >>> 0;
  return {
    next(): number {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    getState(): number {
      return state >>> 0;
    },
    setState(s: number): void {
      state = s >>> 0;
    },
  };
}

function computePercentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

export function computeD180Stats(values: readonly number[]): D180AggregateLatencyStats {
  if (values.length === 0) {
    return { count: 0, meanMs: 0, p95Ms: 0, maxMs: 0 };
  }
  let sum = 0;
  let max = -Infinity;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    sum += v;
    if (v > max) max = v;
  }
  return {
    count: values.length,
    meanMs: round4(sum / values.length),
    p95Ms: round4(computePercentile(values, 0.95)),
    maxMs: round4(max),
  };
}

/**
 * Scales each army's formations proportionally to `soldiersPerArmy` (default 5,000)
 * using deterministic largest-remainder rounding, preserving 180-degree point symmetry.
 */
export function scaleScenarioToDivisionD180(
  scenario: ScenarioV1,
  soldiersPerArmy = D180_SOLDIERS_PER_ARMY,
): ScenarioV1 {
  const scaled = structuredClone(scenario);
  for (const armyId of [0, 1] as const) {
    const forms = scaled.formations.filter((f) => f.armyId === armyId);
    const total = forms.reduce((acc, f) => acc + f.count, 0);
    if (total <= 0) {
      throw new Error(`Army ${armyId} has zero base soldiers in ${scenario.id}`);
    }
    const raw = forms.map((f) => (f.count / total) * soldiersPerArmy);
    const floors = raw.map((x) => Math.floor(x));
    const remainder = soldiersPerArmy - floors.reduce((acc, v) => acc + v, 0);
    const order = raw
      .map((x, idx) => ({ idx, frac: x - Math.floor(x) }))
      .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
    for (let k = 0; k < remainder; k += 1) {
      floors[order[k].idx] += 1;
    }
    forms.forEach((f, idx) => {
      f.count = floors[idx];
    });
  }
  return scaled;
}

export function buildD180DivisionScenario(
  arena: D142TrueSymmetricArenaId,
  seed: number,
  soldiersPerArmy = D180_SOLDIERS_PER_ARMY,
): ScenarioV1 {
  assertD180Seed(seed);
  return scaleScenarioToDivisionD180(buildD142ArenaScenario(arena, seed), soldiersPerArmy);
}

export function checkD180FiniteState(sim: BattleSimulation): number {
  let violations = 0;
  const arrays: readonly Float32Array[] = [
    sim.kinematicsA,
    sim.kinematicsB,
    sim.hp,
    sim.stamina,
    sim.attackCooldown,
    sim.chargeTimer,
    sim.deathTimer,
  ];
  for (const arr of arrays) {
    for (let i = 0; i < arr.length; i += 1) {
      if (!Number.isFinite(arr[i])) {
        violations += 1;
      }
    }
  }
  return violations;
}

function estimateSnapshotBytes(snap: SimSnapshot): number {
  let bytes = 0;
  for (const val of Object.values(snap)) {
    if (ArrayBuffer.isView(val)) {
      bytes += val.byteLength;
    } else if (val !== undefined) {
      bytes += JSON.stringify(val).length;
    }
  }
  return bytes;
}

function captureProgressionSample(sim: BattleSimulation): D180CombatProgressionSample {
  const sums = sim.getArmySummaries();
  const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
  return {
    tick: sim.tick,
    alive: [sums[0].alive, sums[1].alive],
    fighting: [sums[0].fighting, sums[1].fighting],
    routing: [sums[0].routing, sums[1].routing],
    withdrawn: [sums[0].withdrawn, sums[1].withdrawn],
    casualties: [sums[0].casualties, sums[1].casualties],
    kills: [sums[0].kills, sums[1].kills],
    totalCasualties: sums[0].casualties + sums[1].casualties,
    avgMorale: [round4(sums[0].avgMorale), round4(sums[1].avgMorale)],
    avgCohesion: [round4(sums[0].avgCohesion), round4(sums[1].avgCohesion)],
    avgStamina: [round4(sums[0].avgStamina), round4(sums[1].avgStamina)],
    controlTicks: [ct[0] ?? 0, ct[1] ?? 0],
  };
}

export function buildD180Schedule(options?: {
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
  snapshotIntervalTicks?: number;
}): D180MatchRequest[] {
  assertD180Seed(D180_CROSSING_SEED);
  assertD180Seed(D180_SUPPLY_SEED);
  const common = {
    soldiersPerArmy: options?.soldiersPerArmy,
    maxTicks: options?.maxTicks,
    checkpointTick: options?.checkpointTick,
    decisionIntervalTicks: options?.decisionIntervalTicks,
    snapshotIntervalTicks: options?.snapshotIntervalTicks,
  };
  return [
    {
      ...common,
      category: 'crossing_v4_vs_baseline',
      arena: D180_CROSSING_ARENA,
      seed: D180_CROSSING_SEED,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
    },
    {
      ...common,
      category: 'crossing_v4_vs_baseline',
      arena: D180_CROSSING_ARENA,
      seed: D180_CROSSING_SEED,
      seat0: 'rules_baseline',
      seat1: 'theater_meta_router_v4',
    },
    {
      ...common,
      category: 'supply_v4_vs_baseline',
      arena: D180_SUPPLY_ARENA,
      seed: D180_SUPPLY_SEED,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
    },
    {
      ...common,
      category: 'supply_v4_vs_baseline',
      arena: D180_SUPPLY_ARENA,
      seed: D180_SUPPLY_SEED,
      seat0: 'rules_baseline',
      seat1: 'theater_meta_router_v4',
    },
  ];
}

export function runD180MatchWithSamples(req: D180MatchRequest): {
  result: D180MatchResult;
  tickTimesMs: number[];
  seat0LatenciesMs: number[];
  seat1LatenciesMs: number[];
  resumedTicks: number;
} {
  assertD180Seed(req.seed);
  const startWall = nowMs();
  const soldiersPerArmy = req.soldiersPerArmy ?? D180_SOLDIERS_PER_ARMY;
  const expectedTotal = soldiersPerArmy * 2;
  const maxTicks = req.maxTicks ?? D180_DEFAULT_MAX_TICKS;
  const checkpointTick = req.checkpointTick ?? Math.floor(maxTicks / 2);
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D180_DEFAULT_DECISION_INTERVAL_TICKS;
  const snapshotIntervalTicks =
    req.snapshotIntervalTicks ?? D180_SNAPSHOT_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);

  const scenario = buildD180DivisionScenario(req.arena, req.seed, soldiersPerArmy);
  // 7th argument `true` enables symmetricExecution (both D143 and D149 active).
  const sim = new BattleSimulation(
    scenario,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    true,
  );

  const commanderIds: readonly [D180CommanderId, D180CommanderId] = [req.seat0, req.seat1];
  const profiles = [
    getD158CommanderProfile(req.seat0),
    getD158CommanderProfile(req.seat1),
  ] as const;
  const memories: [D84CommanderMemory, D84CommanderMemory] = [
    createInitialMemory(),
    createInitialMemory(),
  ];
  const rngs: [StatefulRng, StatefulRng] = [
    createStatefulMulberry32((req.seed ^ 0x51a7c3) >>> 0),
    createStatefulMulberry32((req.seed ^ 0x9b3e1d) >>> 0),
  ];

  const tickTimesMs: number[] = [];
  const latenciesMs: [number[], number[]] = [[], []];
  const routedCounts: [
    Partial<Record<D180RoutedDoctrineId, number>>,
    Partial<Record<D180RoutedDoctrineId, number>>,
  ] = [{}, {}];
  const progression: D180CombatProgressionSample[] = [];

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanInfinityViolations = 0;
  let ticksCheckedForConservation = 0;
  let firstCasualtyTick: number | null = null;
  let peakRoutingTotal = 0;

  let savedSnapshot: SimSnapshot | null = null;
  let savedMemories: [D84CommanderMemory, D84CommanderMemory] | null = null;
  let savedRngStates: [number, number] | null = null;
  let savedSnapshotBytes = 0;
  let savedAtTick = 0;

  const initialPop = sim.getPopulationCounts();
  if (
    initialPop.totalRepresented !== expectedTotal ||
    initialPop.alive + initialPop.dead + initialPop.withdrawn !== expectedTotal
  ) {
    conservationViolations += 1;
  }

  for (let stepIdx = 0; stepIdx < maxTicks; stepIdx += 1) {
    const tStep0 = nowMs();
    sim.step(undefined, false);
    tickTimesMs.push(nowMs() - tStep0);

    const pop = sim.getPopulationCounts();
    ticksCheckedForConservation += 1;
    if (
      pop.totalRepresented !== expectedTotal ||
      pop.alive + pop.dead + pop.withdrawn !== expectedTotal
    ) {
      conservationViolations += 1;
    }

    if (firstCasualtyTick === null && pop.dead > 0) {
      firstCasualtyTick = sim.tick;
    }

    const perTickAudit = checkConservationAndTrueDead(sim, prevDeathsByForm);
    conservationViolations += perTickAudit.conservationViolations;
    trueDeadViolations += perTickAudit.trueDeadViolations;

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
          nanInfinityViolations += 1;
        }

        if (commanderIds[side] === 'theater_meta_router_v4') {
          const routed = routeTheaterV4(logicalTheater).selectedCommander;
          routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
        }

        const tDec0 = nowMs();
        const decision = profiles[side].decide(
          extraction.observation,
          memories[side],
          rngs[side].next,
        );
        latenciesMs[side].push(nowMs() - tDec0);
        applyDecisionToLiveSim(sim, armyId, decision, extraction.frame);
      }

      const stepSums = sim.getArmySummaries();
      const routingNow = stepSums[0].routing + stepSums[1].routing;
      if (routingNow > peakRoutingTotal) {
        peakRoutingTotal = routingNow;
      }

      nanInfinityViolations += checkD180FiniteState(sim);
    }

    if (
      snapshotIntervalTicks > 0 &&
      (sim.tick % snapshotIntervalTicks === 0 || sim.tick === checkpointTick)
    ) {
      const sample = captureProgressionSample(sim);
      const routingNow = sample.routing[0] + sample.routing[1];
      if (routingNow > peakRoutingTotal) {
        peakRoutingTotal = routingNow;
      }
      if (progression.length === 0 || progression[progression.length - 1].tick !== sample.tick) {
        progression.push(sample);
      }
    }

    if (savedSnapshot === null && sim.tick === checkpointTick && sim.winnerArmyId < 0) {
      const rawSnap = sim.captureSnapshot();
      savedSnapshotBytes = estimateSnapshotBytes(rawSnap);
      savedSnapshot = structuredClone(rawSnap);
      savedMemories = [structuredClone(memories[0]), structuredClone(memories[1])];
      savedRngStates = [rngs[0].getState(), rngs[1].getState()];
      savedAtTick = sim.tick;
    }

    if (sim.winnerArmyId >= 0) break;
  }

  nanInfinityViolations += checkD180FiniteState(sim);
  const primaryFinalDigest = sim.getStateDigest();
  const primaryFinalPop = sim.getPopulationCounts();
  const primaryCt = sim.mission?.current.score.controlTicks ?? [0, 0];
  const summaries = sim.getArmySummaries();
  const finalRouting: [number, number] = [summaries[0].routing, summaries[1].routing];
  if (finalRouting[0] + finalRouting[1] > peakRoutingTotal) {
    peakRoutingTotal = finalRouting[0] + finalRouting[1];
  }
  if (progression.length === 0 || progression[progression.length - 1].tick !== sim.tick) {
    progression.push(captureProgressionSample(sim));
  }

  // Mid-combat checkpoint reload & bit-exact parity verification
  let resumedFinalDigest = '';
  let resumedFinalAlive = -1;
  let resumedFinalDead = -1;
  let resumedFinalWithdrawn = -1;
  let resumedCt: [number, number] = [0, 0];
  let resumedCasualties: [number, number] = [0, 0];
  let resumedTicks = 0;

  if (savedSnapshot !== null && savedMemories !== null && savedRngStates !== null) {
    const resumeScenario = buildD180DivisionScenario(req.arena, req.seed, soldiersPerArmy);
    const simResumed = new BattleSimulation(
      resumeScenario,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      true,
    );
    simResumed.resumeMission(savedSnapshot);
    const resumedMemories: [D84CommanderMemory, D84CommanderMemory] = [
      savedMemories[0],
      savedMemories[1],
    ];
    const resumedRngs: [StatefulRng, StatefulRng] = [
      createStatefulMulberry32(0),
      createStatefulMulberry32(0),
    ];
    resumedRngs[0].setState(savedRngStates[0]);
    resumedRngs[1].setState(savedRngStates[1]);

    const remainingSteps = maxTicks - savedAtTick;
    for (let s = 0; s < remainingSteps; s += 1) {
      simResumed.step(undefined, false);
      resumedTicks += 1;
      if (simResumed.tick === 1 || simResumed.tick % decisionIntervalTicks === 0) {
        const sides: readonly (0 | 1)[] = simResumed.tick % 2 === 0 ? [1, 0] : [0, 1];
        for (const side of sides) {
          const armyId: ArmyId = side;
          const extraction = extractLiveLawfulObservation(
            simResumed,
            armyId,
            logicalTheater,
            maxTicks,
          );
          const decision = profiles[side].decide(
            extraction.observation,
            resumedMemories[side],
            resumedRngs[side].next,
          );
          applyDecisionToLiveSim(simResumed, armyId, decision, extraction.frame);
        }
      }
      if (simResumed.winnerArmyId >= 0) break;
    }

    resumedFinalDigest = simResumed.getStateDigest();
    const resumedPop = simResumed.getPopulationCounts();
    resumedFinalAlive = resumedPop.alive;
    resumedFinalDead = resumedPop.dead;
    resumedFinalWithdrawn = resumedPop.withdrawn;
    const rct = simResumed.mission?.current.score.controlTicks ?? [0, 0];
    resumedCt = [rct[0] ?? 0, rct[1] ?? 0];
    const resumedSums = simResumed.getArmySummaries();
    resumedCasualties = [resumedSums[0].casualties, resumedSums[1].casualties];
  }

  const ctrlDiff = (primaryCt[0] ?? 0) - (primaryCt[1] ?? 0);
  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }
  const winnerCommander: D180CommanderId | 'draw' =
    winnerArmyId === 0 ? req.seat0 : winnerArmyId === 1 ? req.seat1 : 'draw';

  const primaryCasualties: [number, number] = [summaries[0].casualties, summaries[1].casualties];
  const totalCasualties = primaryCasualties[0] + primaryCasualties[1];
  const tickStats = computeD180Stats(tickTimesMs);
  const lat0Stats = computeD180Stats(latenciesMs[0]);
  const lat1Stats = computeD180Stats(latenciesMs[1]);

  const result: D180MatchResult = {
    category: req.category,
    arena: req.arena,
    logicalTheater,
    seed: req.seed,
    seat0: req.seat0,
    seat1: req.seat1,
    soldiersPerArmy,
    totalSoldiers: expectedTotal,
    symmetricExecution: true,
    ticks: sim.tick,
    simSeconds: round4(sim.tick / 20),
    ticksCheckedForConservation,
    winnerArmyId,
    winnerCommander,
    controlTicks: [primaryCt[0] ?? 0, primaryCt[1] ?? 0],
    casualties: primaryCasualties,
    kills: [summaries[0].kills, summaries[1].kills],
    totalCasualties,
    casualtyRatePct: round4((totalCasualties / expectedTotal) * 100),
    finalRouting,
    finalAvgMorale: [round4(summaries[0].avgMorale), round4(summaries[1].avgMorale)],
    finalAvgCohesion: [round4(summaries[0].avgCohesion), round4(summaries[1].avgCohesion)],
    finalAvgStamina: [round4(summaries[0].avgStamina), round4(summaries[1].avgStamina)],
    firstCasualtyTick,
    peakRoutingTotal,
    finalAlive: primaryFinalPop.alive,
    finalDead: primaryFinalPop.dead,
    finalWithdrawn: primaryFinalPop.withdrawn,
    conservationViolations,
    trueDeadViolations,
    fogLeakViolations,
    nanInfinityViolations,
    tickTimeMeanMs: tickStats.meanMs,
    tickTimeP95Ms: tickStats.p95Ms,
    tickTimeMaxMs: tickStats.maxMs,
    seat0LatencyMeanMs: lat0Stats.meanMs,
    seat0LatencyP95Ms: lat0Stats.p95Ms,
    seat0LatencyMaxMs: lat0Stats.maxMs,
    seat1LatencyMeanMs: lat1Stats.meanMs,
    seat1LatencyP95Ms: lat1Stats.p95Ms,
    seat1LatencyMaxMs: lat1Stats.maxMs,
    seat0DecisionCount: lat0Stats.count,
    seat1DecisionCount: lat1Stats.count,
    seat0RoutedCounts: routedCounts[0],
    seat1RoutedCounts: routedCounts[1],
    progression,
    checkpoint: {
      checkpointTick: savedAtTick,
      snapshotApproxBytes: savedSnapshotBytes,
      primaryFinalDigest,
      resumedFinalDigest,
      bitExactMatch:
        savedSnapshot !== null &&
        resumedFinalDigest === primaryFinalDigest &&
        resumedFinalAlive === primaryFinalPop.alive &&
        resumedFinalDead === primaryFinalPop.dead &&
        resumedFinalWithdrawn === primaryFinalPop.withdrawn &&
        resumedCt[0] === (primaryCt[0] ?? 0) &&
        resumedCt[1] === (primaryCt[1] ?? 0) &&
        resumedCasualties[0] === primaryCasualties[0] &&
        resumedCasualties[1] === primaryCasualties[1],
      primaryFinalAlive: primaryFinalPop.alive,
      resumedFinalAlive,
      primaryFinalDead: primaryFinalPop.dead,
      resumedFinalDead,
      primaryFinalWithdrawn: primaryFinalPop.withdrawn,
      resumedFinalWithdrawn,
      primaryControlTicks: [primaryCt[0] ?? 0, primaryCt[1] ?? 0],
      resumedControlTicks: resumedCt,
      primaryCasualties,
      resumedCasualties,
    },
    elapsedMs: round4(nowMs() - startWall),
  };

  return {
    result,
    tickTimesMs,
    seat0LatenciesMs: latenciesMs[0],
    seat1LatenciesMs: latenciesMs[1],
    resumedTicks,
  };
}

export function runD180CrossingSupplyCombatSoak(options?: {
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
  snapshotIntervalTicks?: number;
}): D180CrossingSupplySoakReport {
  const startAll = nowMs();
  const soldiersPerArmy = options?.soldiersPerArmy ?? D180_SOLDIERS_PER_ARMY;
  const maxTicks = options?.maxTicks ?? D180_DEFAULT_MAX_TICKS;
  const checkpointTick = options?.checkpointTick ?? D180_DEFAULT_CHECKPOINT_TICK;
  const schedule = buildD180Schedule({
    soldiersPerArmy,
    maxTicks,
    checkpointTick,
    decisionIntervalTicks: options?.decisionIntervalTicks,
    snapshotIntervalTicks: options?.snapshotIntervalTicks,
  });

  const v3Parity = runD142V3ParityCheck();
  const matches: D180MatchResult[] = [];
  const allTickTimes: number[] = [];
  const tickTimesByArena = new Map<D142TrueSymmetricArenaId, number[]>();
  const routerV4Latencies: number[] = [];
  const baselineLatencies: number[] = [];
  let totalResumedTicksSimulated = 0;

  for (const req of schedule) {
    const run = runD180MatchWithSamples(req);
    matches.push(run.result);
    allTickTimes.push(...run.tickTimesMs);
    totalResumedTicksSimulated += run.resumedTicks;
    const arenaTimes = tickTimesByArena.get(req.arena) ?? [];
    arenaTimes.push(...run.tickTimesMs);
    tickTimesByArena.set(req.arena, arenaTimes);

    if (req.seat0 === 'theater_meta_router_v4') {
      routerV4Latencies.push(...run.seat0LatenciesMs);
    } else {
      baselineLatencies.push(...run.seat0LatenciesMs);
    }
    if (req.seat1 === 'theater_meta_router_v4') {
      routerV4Latencies.push(...run.seat1LatenciesMs);
    } else {
      baselineLatencies.push(...run.seat1LatenciesMs);
    }
  }

  const totalConservationViolations = matches.reduce((a, m) => a + m.conservationViolations, 0);
  const totalTrueDeadViolations = matches.reduce((a, m) => a + m.trueDeadViolations, 0);
  const totalFogLeakViolations = matches.reduce((a, m) => a + m.fogLeakViolations, 0);
  const totalNanInfinityViolations = matches.reduce((a, m) => a + m.nanInfinityViolations, 0);
  const checkpointMatchesPassed = matches.filter((m) => m.checkpoint.bitExactMatch).length;
  const matchesWithCasualties = matches.filter((m) => m.totalCasualties > 0).length;
  const totalCasualtiesAcrossMatches = matches.reduce((a, m) => a + m.totalCasualties, 0);
  const minCasualtiesInMatch =
    matches.length > 0 ? Math.min(...matches.map((m) => m.totalCasualties)) : 0;
  const maxCasualtiesInMatch =
    matches.length > 0 ? Math.max(...matches.map((m) => m.totalCasualties)) : 0;

  const crossingMatches = matches.filter((m) => m.arena === D180_CROSSING_ARENA);
  const supplyMatches = matches.filter((m) => m.arena === D180_SUPPLY_ARENA);

  const crossingRecord = {
    routerV4Wins: crossingMatches.filter((m) => m.winnerCommander === 'theater_meta_router_v4').length,
    rulesBaselineWins: crossingMatches.filter((m) => m.winnerCommander === 'rules_baseline').length,
    draws: crossingMatches.filter((m) => m.winnerCommander === 'draw').length,
  };
  const supplyRecord = {
    routerV4Wins: supplyMatches.filter((m) => m.winnerCommander === 'theater_meta_router_v4').length,
    rulesBaselineWins: supplyMatches.filter((m) => m.winnerCommander === 'rules_baseline').length,
    draws: supplyMatches.filter((m) => m.winnerCommander === 'draw').length,
  };

  // Seat-swap symmetry diagnostic across paired matches (same category, arena, seed)
  const seatSwapSymmetry: D180SeatSwapSymmetryCheck[] = [];
  for (let i = 0; i + 1 < matches.length; i += 2) {
    const a = matches[i];
    const b = matches[i + 1];
    if (a.category === b.category && a.arena === b.arena && a.seed === b.seed) {
      seatSwapSymmetry.push({
        category: a.category,
        arena: a.arena,
        seed: a.seed,
        seatOrderADigest: a.checkpoint.primaryFinalDigest,
        seatOrderBDigest: b.checkpoint.primaryFinalDigest,
        digestsMatch: a.checkpoint.primaryFinalDigest === b.checkpoint.primaryFinalDigest,
        seatOrderACasualties: a.casualties,
        seatOrderBCasualties: b.casualties,
        seatOrderAControlTicks: a.controlTicks,
        seatOrderBControlTicks: b.controlTicks,
      });
    }
  }

  const perArena: D180ArenaOutcomeSummary[] = D180_ARENAS.map((arena) => {
    const arenaMatches = matches.filter((m) => m.arena === arena);
    const totalCas = arenaMatches.reduce((a, m) => a + m.totalCasualties, 0);
    const sym = seatSwapSymmetry.find((s) => s.arena === arena);
    return {
      arena,
      logicalTheater: resolveD142LogicalTheater(arena),
      seed: arenaMatches[0]?.seed ?? 0,
      matches: arenaMatches.length,
      totalCasualties: totalCas,
      meanCasualtiesPerMatch:
        arenaMatches.length > 0 ? round4(totalCas / arenaMatches.length) : 0,
      routerV4Wins: arenaMatches.filter((m) => m.winnerCommander === 'theater_meta_router_v4').length,
      rulesBaselineWins: arenaMatches.filter((m) => m.winnerCommander === 'rules_baseline').length,
      draws: arenaMatches.filter((m) => m.winnerCommander === 'draw').length,
      seatSwapDigestsMatch: sym?.digestsMatch ?? false,
      checkpointMatchesPassed: arenaMatches.filter((m) => m.checkpoint.bitExactMatch).length,
      tickTimeMs: computeD180Stats(tickTimesByArena.get(arena) ?? []),
    };
  });

  const championRouterDigestMatch = D155_ROUTER_V4_DIGEST === D180_EXPECTED_ROUTER_V4_DIGEST;
  const seatSwapMatched = seatSwapSymmetry.filter((s) => s.digestsMatch).length;
  const totalTicksSimulated = matches.reduce((a, m) => a + m.ticks, 0);

  const gates: D180GateCheck[] = [
    {
      id: 'v3_parity',
      label: 'V3 default parity matches 261fe2f9743dce02',
      pass: v3Parity.pass,
      detail: `digest=${v3Parity.digest}, expected=${v3Parity.expected}`,
    },
    {
      id: 'router_v4_digest',
      label: 'Champion router_v4 digest matches d62f8badd72b860a',
      pass: championRouterDigestMatch,
      detail: `actual=${D155_ROUTER_V4_DIGEST}, expected=${D180_EXPECTED_ROUTER_V4_DIGEST}`,
    },
    {
      id: 'soldier_conservation',
      label: 'Zero soldier conservation violations across all ticks',
      pass: totalConservationViolations === 0,
      detail: `violations=${totalConservationViolations}`,
    },
    {
      id: 'true_dead_monotonic',
      label: 'Zero trueDead monotonicity violations',
      pass: totalTrueDeadViolations === 0,
      detail: `violations=${totalTrueDeadViolations}`,
    },
    {
      id: 'fog_of_war_isolation',
      label: 'Zero fog-of-war leak violations',
      pass: totalFogLeakViolations === 0,
      detail: `violations=${totalFogLeakViolations}`,
    },
    {
      id: 'no_nan_infinity',
      label: 'Zero NaN/Infinity violations across state and observations',
      pass: totalNanInfinityViolations === 0,
      detail: `violations=${totalNanInfinityViolations}`,
    },
    {
      id: 'checkpoint_bit_exact',
      label: 'Bit-exact mid-combat checkpoint save/resume on all matches',
      pass: checkpointMatchesPassed === matches.length && matches.length > 0,
      detail: `passed=${checkpointMatchesPassed}/${matches.length}`,
    },
    {
      id: 'sustained_combat_casualties',
      label: 'Sustained combat casualties (totalCasualties > 0 on every match)',
      pass: matchesWithCasualties === matches.length && matches.length > 0,
      detail: `matchesWithCasualties=${matchesWithCasualties}/${matches.length}, total=${totalCasualtiesAcrossMatches}`,
    },
  ];

  const allGatesPass = gates.every((g) => g.pass);
  const summary: D180CrossingSupplySoakSummary = {
    totalMatches: matches.length,
    totalSoldiersPerMatch: soldiersPerArmy * 2,
    totalTicksSimulated,
    totalResumedTicksSimulated,
    totalAllTicksSimulated: totalTicksSimulated + totalResumedTicksSimulated,
    matchesWithCasualties,
    totalCasualtiesAcrossMatches,
    meanCasualtiesPerMatch:
      matches.length > 0 ? round4(totalCasualtiesAcrossMatches / matches.length) : 0,
    minCasualtiesInMatch,
    maxCasualtiesInMatch,
    checkpointMatchesPassed,
    checkpointMatchesTotal: matches.length,
    seatSwapSymmetryChecked: seatSwapSymmetry.length,
    seatSwapSymmetryMatched: seatSwapMatched,
    totalConservationViolations,
    totalTrueDeadViolations,
    totalFogLeakViolations,
    totalNanInfinityViolations,
    crossingRecord,
    supplyRecord,
    perArena,
    tickTimeMs: computeD180Stats(allTickTimes),
    routerV4InferenceMs: computeD180Stats(routerV4Latencies),
    rulesBaselineInferenceMs: computeD180Stats(baselineLatencies),
    totalElapsedMs: round4(nowMs() - startAll),
  };

  const reportDigest = hashStringHex(
    JSON.stringify({
      delivery: 180,
      deliveryId: D180_DELIVERY_ID,
      arenas: D180_ARENAS,
      championRouterDigest: D155_ROUTER_V4_DIGEST,
      v3ParityDigest: v3Parity.digest,
      matchDigests: matches.map((m) => ({
        category: m.category,
        arena: m.arena,
        seed: m.seed,
        seat0: m.seat0,
        seat1: m.seat1,
        ticks: m.ticks,
        casualties: m.casualties,
        controlTicks: m.controlTicks,
        finalDigest: m.checkpoint.primaryFinalDigest,
      })),
    }),
  );

  return {
    delivery: 180,
    deliveryId: D180_DELIVERY_ID,
    seedMin: D180_SEED_MIN,
    seedMax: D180_SEED_MAX,
    arenas: D180_ARENAS,
    championRouterId: 'theater_meta_router_v4',
    championRouterDigest: D155_ROUTER_V4_DIGEST,
    expectedChampionRouterDigest: D180_EXPECTED_ROUTER_V4_DIGEST,
    championRouterDigestMatch,
    symmetricExecution: true,
    v3Parity,
    matches,
    seatSwapSymmetry,
    summary,
    gates,
    allGatesPass,
    reportDigest,
  };
}
