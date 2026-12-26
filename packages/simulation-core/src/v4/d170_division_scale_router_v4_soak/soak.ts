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
  getD155CommanderProfile,
  routeTheaterV4,
} from '../d155_router_v4_championship/router.js';
import type { D155RoutedDoctrineId } from '../d155_router_v4_championship/types.js';
import {
  assertD170Seed,
  D170_ARENA_SEEDS,
  D170_DEFAULT_DECISION_INTERVAL_TICKS,
  D170_DEFAULT_MAX_TICKS,
  D170_DELIVERY_ID,
  D170_EXPECTED_ROUTER_V4_DIGEST,
  D170_SEED_MAX,
  D170_SEED_MIN,
  D170_SOLDIERS_PER_ARMY,
} from './seeds.js';
import type {
  D170AggregateLatencyStats,
  D170CommanderId,
  D170DivisionSoakReport,
  D170GateCheck,
  D170MatchRequest,
  D170MatchResult,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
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

export function computeD170Stats(values: readonly number[]): D170AggregateLatencyStats {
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
    meanMs: Number((sum / values.length).toFixed(4)),
    p95Ms: Number(computePercentile(values, 0.95).toFixed(4)),
    maxMs: Number(max.toFixed(4)),
  };
}

/**
 * Scales each army's formations proportionally to `soldiersPerArmy` (default 5,000)
 * using deterministic largest-remainder rounding, preserving 180-degree point symmetry.
 */
export function scaleScenarioToDivision(
  scenario: ScenarioV1,
  soldiersPerArmy = D170_SOLDIERS_PER_ARMY,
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
    let remainder = soldiersPerArmy - floors.reduce((acc, v) => acc + v, 0);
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

export function buildD170DivisionScenario(
  arena: D142TrueSymmetricArenaId,
  seed: number,
  soldiersPerArmy = D170_SOLDIERS_PER_ARMY,
): ScenarioV1 {
  assertD170Seed(seed);
  return scaleScenarioToDivision(buildD142ArenaScenario(arena, seed), soldiersPerArmy);
}

export function checkD170FiniteState(sim: BattleSimulation): number {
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

export function buildD170Schedule(options?: {
  arenas?: readonly D142TrueSymmetricArenaId[];
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
}): D170MatchRequest[] {
  const arenas = options?.arenas ?? D142_TRUE_SYMMETRIC_ARENAS;
  const requests: D170MatchRequest[] = [];
  for (const arena of arenas) {
    const seed = D170_ARENA_SEEDS[arena];
    assertD170Seed(seed);
    requests.push({
      arena,
      seed,
      seat0: 'theater_meta_router_v4',
      seat1: 'rules_baseline',
      soldiersPerArmy: options?.soldiersPerArmy,
      maxTicks: options?.maxTicks,
      checkpointTick: options?.checkpointTick,
      decisionIntervalTicks: options?.decisionIntervalTicks,
    });
    requests.push({
      arena,
      seed,
      seat0: 'rules_baseline',
      seat1: 'theater_meta_router_v4',
      soldiersPerArmy: options?.soldiersPerArmy,
      maxTicks: options?.maxTicks,
      checkpointTick: options?.checkpointTick,
      decisionIntervalTicks: options?.decisionIntervalTicks,
    });
  }
  return requests;
}

export function runD170MatchWithSamples(req: D170MatchRequest): {
  result: D170MatchResult;
  tickTimesMs: number[];
  seat0LatenciesMs: number[];
  seat1LatenciesMs: number[];
} {
  assertD170Seed(req.seed);
  const startWall = nowMs();
  const soldiersPerArmy = req.soldiersPerArmy ?? D170_SOLDIERS_PER_ARMY;
  const expectedTotal = soldiersPerArmy * 2;
  const maxTicks = req.maxTicks ?? D170_DEFAULT_MAX_TICKS;
  const checkpointTick = req.checkpointTick ?? Math.floor(maxTicks / 2);
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D170_DEFAULT_DECISION_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);

  const scenario = buildD170DivisionScenario(req.arena, req.seed, soldiersPerArmy);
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

  const commanderIds: readonly [D170CommanderId, D170CommanderId] = [req.seat0, req.seat1];
  const profiles = [
    getD155CommanderProfile(req.seat0),
    getD155CommanderProfile(req.seat1),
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
    Partial<Record<D155RoutedDoctrineId, number>>,
    Partial<Record<D155RoutedDoctrineId, number>>,
  ] = [{}, {}];

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanInfinityViolations = 0;
  let ticksCheckedForConservation = 0;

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
        const decision = profiles[side].decide(extraction.observation, memories[side], rngs[side].next);
        latenciesMs[side].push(nowMs() - tDec0);
        applyDecisionToLiveSim(sim, armyId, decision, extraction.frame);
      }

      nanInfinityViolations += checkD170FiniteState(sim);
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

  nanInfinityViolations += checkD170FiniteState(sim);
  const primaryFinalDigest = sim.getStateDigest();
  const primaryFinalPop = sim.getPopulationCounts();
  const primaryCt = sim.mission?.current.score.controlTicks ?? [0, 0];

  // Mid-match checkpoint reload & bit-exact parity verification
  let resumedFinalDigest = '';
  let resumedFinalAlive = -1;
  let resumedFinalDead = -1;
  let resumedCt: [number, number] = [0, 0];
  if (savedSnapshot !== null && savedMemories !== null && savedRngStates !== null) {
    const resumeScenario = buildD170DivisionScenario(req.arena, req.seed, soldiersPerArmy);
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
    const rct = simResumed.mission?.current.score.controlTicks ?? [0, 0];
    resumedCt = [rct[0] ?? 0, rct[1] ?? 0];
  }

  const summaries = sim.getArmySummaries();
  const ctrlDiff = (primaryCt[0] ?? 0) - (primaryCt[1] ?? 0);
  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }
  const winnerCommander: D170CommanderId | 'draw' =
    winnerArmyId === 0 ? req.seat0 : winnerArmyId === 1 ? req.seat1 : 'draw';

  const tickStats = computeD170Stats(tickTimesMs);
  const lat0Stats = computeD170Stats(latenciesMs[0]);
  const lat1Stats = computeD170Stats(latenciesMs[1]);

  const result: D170MatchResult = {
    arena: req.arena,
    logicalTheater,
    seed: req.seed,
    seat0: req.seat0,
    seat1: req.seat1,
    soldiersPerArmy,
    totalSoldiers: expectedTotal,
    symmetricExecution: true,
    ticks: sim.tick,
    ticksCheckedForConservation,
    winnerArmyId,
    winnerCommander,
    controlTicks: [primaryCt[0] ?? 0, primaryCt[1] ?? 0],
    casualties: [summaries[0].casualties, summaries[1].casualties],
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
    checkpoint: {
      checkpointTick: savedAtTick,
      snapshotApproxBytes: savedSnapshotBytes,
      primaryFinalDigest,
      resumedFinalDigest,
      bitExactMatch:
        savedAtTick > 0 &&
        resumedFinalDigest.length > 0 &&
        primaryFinalDigest === resumedFinalDigest,
      primaryFinalAlive: primaryFinalPop.alive,
      resumedFinalAlive,
      primaryFinalDead: primaryFinalPop.dead,
      resumedFinalDead,
      primaryControlTicks: [primaryCt[0] ?? 0, primaryCt[1] ?? 0],
      resumedControlTicks: resumedCt,
    },
    elapsedMs: Number((nowMs() - startWall).toFixed(2)),
  };

  return {
    result,
    tickTimesMs,
    seat0LatenciesMs: latenciesMs[0],
    seat1LatenciesMs: latenciesMs[1],
  };
}

export function runD170Match(req: D170MatchRequest): D170MatchResult {
  return runD170MatchWithSamples(req).result;
}

export function runD170DivisionSoak(options?: {
  arenas?: readonly D142TrueSymmetricArenaId[];
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTick?: number;
  decisionIntervalTicks?: number;
}): D170DivisionSoakReport {
  const startAll = nowMs();
  const soldiersPerArmy = options?.soldiersPerArmy ?? D170_SOLDIERS_PER_ARMY;
  const schedule = buildD170Schedule({
    arenas: options?.arenas,
    soldiersPerArmy,
    maxTicks: options?.maxTicks,
    checkpointTick: options?.checkpointTick,
    decisionIntervalTicks: options?.decisionIntervalTicks,
  });

  const matches: D170MatchResult[] = [];
  const allTickTimesMs: number[] = [];
  const routerLatenciesMs: number[] = [];
  const rulesLatenciesMs: number[] = [];

  for (const req of schedule) {
    const out = runD170MatchWithSamples(req);
    matches.push(out.result);
    allTickTimesMs.push(...out.tickTimesMs);
    if (req.seat0 === 'theater_meta_router_v4') {
      routerLatenciesMs.push(...out.seat0LatenciesMs);
      rulesLatenciesMs.push(...out.seat1LatenciesMs);
    } else {
      rulesLatenciesMs.push(...out.seat0LatenciesMs);
      routerLatenciesMs.push(...out.seat1LatenciesMs);
    }
  }

  const v3Parity = runD142V3ParityCheck();

  const totalTicksSimulated = matches.reduce((a, m) => a + m.ticks, 0);
  const checkpointMatchesPassed = matches.filter((m) => m.checkpoint.bitExactMatch).length;
  const totalConservationViolations = matches.reduce((a, m) => a + m.conservationViolations, 0);
  const totalTrueDeadViolations = matches.reduce((a, m) => a + m.trueDeadViolations, 0);
  const totalFogLeakViolations = matches.reduce((a, m) => a + m.fogLeakViolations, 0);
  const totalNanInfinityViolations = matches.reduce((a, m) => a + m.nanInfinityViolations, 0);
  const routerV4Wins = matches.filter((m) => m.winnerCommander === 'theater_meta_router_v4').length;
  const rulesBaselineWins = matches.filter((m) => m.winnerCommander === 'rules_baseline').length;
  const draws = matches.filter((m) => m.winnerCommander === 'draw').length;

  const summary = {
    totalMatches: matches.length,
    totalSoldiersPerMatch: soldiersPerArmy * 2,
    totalTicksSimulated,
    checkpointMatchesPassed,
    checkpointMatchesTotal: matches.length,
    totalConservationViolations,
    totalTrueDeadViolations,
    totalFogLeakViolations,
    totalNanInfinityViolations,
    routerV4Wins,
    rulesBaselineWins,
    draws,
    tickTimeMs: computeD170Stats(allTickTimesMs),
    routerV4InferenceMs: computeD170Stats(routerLatenciesMs),
    rulesBaselineInferenceMs: computeD170Stats(rulesLatenciesMs),
    totalElapsedMs: Number((nowMs() - startAll).toFixed(2)),
  };

  const routerDigestMatch = D155_ROUTER_V4_DIGEST === D170_EXPECTED_ROUTER_V4_DIGEST;
  const gates: D170GateCheck[] = [
    {
      id: 'router_v4_digest',
      label: 'Promoted champion router_v4 digest match',
      pass: routerDigestMatch,
      detail: `${D155_ROUTER_V4_DIGEST} === ${D170_EXPECTED_ROUTER_V4_DIGEST}`,
    },
    {
      id: 'division_scale',
      label: 'Exact 10,000-soldier division scale every match',
      pass: matches.every((m) => m.totalSoldiers === soldiersPerArmy * 2),
      detail: `soldiersPerMatch=${soldiersPerArmy * 2}, matches=${matches.length}`,
    },
    {
      id: 'conservation',
      label: 'Zero conservation violations every tick',
      pass: totalConservationViolations === 0,
      detail: `violations=${totalConservationViolations} across ${totalTicksSimulated} ticks`,
    },
    {
      id: 'true_dead',
      label: 'Zero trueDead monotonicity violations',
      pass: totalTrueDeadViolations === 0,
      detail: `violations=${totalTrueDeadViolations}`,
    },
    {
      id: 'fog_of_war',
      label: 'Zero fog-of-war leak violations',
      pass: totalFogLeakViolations === 0,
      detail: `violations=${totalFogLeakViolations}`,
    },
    {
      id: 'nan_infinity',
      label: 'Zero NaN/Infinity violations',
      pass: totalNanInfinityViolations === 0,
      detail: `violations=${totalNanInfinityViolations}`,
    },
    {
      id: 'checkpoint_parity',
      label: 'Bit-exact mid-match checkpoint save/reload parity',
      pass: checkpointMatchesPassed === matches.length,
      detail: `${checkpointMatchesPassed}/${matches.length} bit-exact digest matches`,
    },
    {
      id: 'v3_parity',
      label: 'V3 determinism parity preserved',
      pass: v3Parity.pass,
      detail: `${v3Parity.digest} === ${v3Parity.expected}`,
    },
  ];

  const allGatesPass = gates.every((g) => g.pass);

  const reportDigest = hashStringHex(
    JSON.stringify({
      delivery: 170,
      routerDigest: D155_ROUTER_V4_DIGEST,
      matches: matches.map((m) => ({
        arena: m.arena,
        seed: m.seed,
        seat0: m.seat0,
        seat1: m.seat1,
        ticks: m.ticks,
        digest: m.checkpoint.primaryFinalDigest,
        resumedDigest: m.checkpoint.resumedFinalDigest,
      })),
      v3Parity,
    }),
  );

  return {
    delivery: 170,
    deliveryId: D170_DELIVERY_ID,
    seedMin: D170_SEED_MIN,
    seedMax: D170_SEED_MAX,
    routerId: 'theater_meta_router_v4',
    routerDigest: D155_ROUTER_V4_DIGEST,
    expectedRouterDigest: D170_EXPECTED_ROUTER_V4_DIGEST,
    routerDigestMatch,
    symmetricExecution: true,
    v3Parity,
    matches,
    summary,
    gates,
    allGatesPass,
    reportDigest,
  };
}
