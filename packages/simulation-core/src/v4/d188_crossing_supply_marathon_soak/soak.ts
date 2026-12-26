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
import {
  D158_ROUTER_V4_V3_DIGEST,
  getD158CommanderProfile,
  routeTheaterV4V3,
} from '../d158_24seed_router_v4_confirmation/router.js';
import {
  assertD188Seed,
  D188_ARENAS,
  D188_CROSSING_ARENA,
  D188_CROSSING_SEED,
  D188_DEFAULT_CHECKPOINT_TICKS,
  D188_DEFAULT_DECISION_INTERVAL_TICKS,
  D188_DEFAULT_MAX_TICKS,
  D188_DELIVERY_ID,
  D188_EXPECTED_ROUTER_V4_DIGEST,
  D188_EXPECTED_ROUTER_V4_V3_DIGEST,
  D188_MAX_HEAP_GROWTH_MB,
  D188_MAX_RSS_GROWTH_MB,
  D188_SEED_MAX,
  D188_SEED_MIN,
  D188_SNAPSHOT_INTERVAL_TICKS,
  D188_SOLDIERS_PER_ARMY,
  D188_SUPPLY_ARENA,
  D188_SUPPLY_SEED,
} from './seeds.js';
import type {
  D188AggregateLatencyStats,
  D188ArenaSummary,
  D188CheckpointChainVerification,
  D188CheckpointLegResult,
  D188CombatProgressionSample,
  D188CommanderId,
  D188CrossingSupplyMarathonReport,
  D188GateCheck,
  D188MarathonSoakSummary,
  D188MatchRequest,
  D188MatchResult,
  D188MemoryGrowthSummary,
  D188MemorySnapshot,
  D188QuarterLatencyStats,
  D188RoutedDoctrineId,
  D188SeatSwapSymmetryCheck,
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

function bytesToMb(bytes: number): number {
  return round4(bytes / (1024 * 1024));
}

function captureMemorySnapshot(tick: number): D188MemorySnapshot {
  const usage =
    typeof process !== 'undefined' && typeof process.memoryUsage === 'function'
      ? process.memoryUsage()
      : { rss: 0, heapUsed: 0, heapTotal: 0, external: 0 };
  return {
    tick,
    rssBytes: usage.rss,
    heapUsedBytes: usage.heapUsed,
    heapTotalBytes: usage.heapTotal,
    externalBytes: usage.external,
    rssMb: bytesToMb(usage.rss),
    heapUsedMb: bytesToMb(usage.heapUsed),
  };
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

export function computeD188Stats(values: readonly number[]): D188AggregateLatencyStats {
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

export function computeD188QuarterLatency(
  tickTimesMs: readonly number[],
  maxTicks: number,
): D188QuarterLatencyStats[] {
  const quarterSize = Math.max(1, Math.floor(maxTicks / 4));
  const labels: readonly ('Q1' | 'Q2' | 'Q3' | 'Q4')[] = ['Q1', 'Q2', 'Q3', 'Q4'];
  const out: D188QuarterLatencyStats[] = [];
  for (let q = 0; q < 4; q += 1) {
    const startIdx = q * quarterSize;
    const endIdx = q === 3 ? tickTimesMs.length : Math.min(tickTimesMs.length, (q + 1) * quarterSize);
    const slice = startIdx < endIdx ? tickTimesMs.slice(startIdx, endIdx) : [];
    const stats = computeD188Stats(slice);
    out.push({
      quarter: labels[q],
      tickStart: startIdx,
      tickEnd: q === 3 ? maxTicks : (q + 1) * quarterSize,
      count: stats.count,
      meanMs: stats.meanMs,
      p95Ms: stats.p95Ms,
      maxMs: stats.maxMs,
    });
  }
  return out;
}

/**
 * Scales each army's formations proportionally to `soldiersPerArmy` (default 5,000)
 * using deterministic largest-remainder rounding, preserving 180-degree point symmetry.
 */
export function scaleScenarioToDivisionD188(
  scenario: ScenarioV1,
  soldiersPerArmy = D188_SOLDIERS_PER_ARMY,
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

export function buildD188DivisionScenario(
  arena: D142TrueSymmetricArenaId,
  seed: number,
  soldiersPerArmy = D188_SOLDIERS_PER_ARMY,
): ScenarioV1 {
  assertD188Seed(seed);
  return scaleScenarioToDivisionD188(buildD142ArenaScenario(arena, seed), soldiersPerArmy);
}

export function checkD188FiniteState(sim: BattleSimulation): number {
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

function captureProgressionSample(sim: BattleSimulation): D188CombatProgressionSample {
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

export function buildD188Schedule(options?: {
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTicks?: readonly number[];
  decisionIntervalTicks?: number;
  snapshotIntervalTicks?: number;
}): D188MatchRequest[] {
  assertD188Seed(D188_CROSSING_SEED);
  assertD188Seed(D188_SUPPLY_SEED);
  const shared = {
    soldiersPerArmy: options?.soldiersPerArmy,
    maxTicks: options?.maxTicks,
    checkpointTicks: options?.checkpointTicks,
    decisionIntervalTicks: options?.decisionIntervalTicks,
    snapshotIntervalTicks: options?.snapshotIntervalTicks,
  };
  return [
    {
      ...shared,
      arena: D188_CROSSING_ARENA,
      seed: D188_CROSSING_SEED,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
    },
    {
      ...shared,
      arena: D188_CROSSING_ARENA,
      seed: D188_CROSSING_SEED,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
    },
    {
      ...shared,
      arena: D188_SUPPLY_ARENA,
      seed: D188_SUPPLY_SEED,
      seat0: 'theater_meta_router_v4',
      seat1: 'theater_meta_router_v4_v3',
    },
    {
      ...shared,
      arena: D188_SUPPLY_ARENA,
      seed: D188_SUPPLY_SEED,
      seat0: 'theater_meta_router_v4_v3',
      seat1: 'theater_meta_router_v4',
    },
  ];
}

interface PrimaryCheckpointRecord {
  tick: number;
  digest: string;
  alive: number;
  dead: number;
  withdrawn: number;
  controlTicks: [number, number];
  casualties: [number, number];
  snapshot?: SimSnapshot;
  snapshotBytes?: number;
  memories?: [D84CommanderMemory, D84CommanderMemory];
  rngStates?: [number, number];
}

export function runD188MatchWithSamples(req: D188MatchRequest): {
  result: D188MatchResult;
  tickTimesMs: number[];
  seat0LatenciesMs: number[];
  seat1LatenciesMs: number[];
  chainedResumeTicks: number;
} {
  assertD188Seed(req.seed);
  const startWall = nowMs();
  const soldiersPerArmy = req.soldiersPerArmy ?? D188_SOLDIERS_PER_ARMY;
  const expectedTotal = soldiersPerArmy * 2;
  const maxTicks = req.maxTicks ?? D188_DEFAULT_MAX_TICKS;
  const rawCheckpoints = req.checkpointTicks ?? D188_DEFAULT_CHECKPOINT_TICKS;
  const checkpointTicks = [...new Set(rawCheckpoints.filter((t) => t > 0 && t < maxTicks))].sort(
    (a, b) => a - b,
  );
  const checkpointSet = new Set(checkpointTicks);
  const midTick = Math.floor(maxTicks / 2);
  const decisionIntervalTicks =
    req.decisionIntervalTicks ?? D188_DEFAULT_DECISION_INTERVAL_TICKS;
  const snapshotIntervalTicks =
    req.snapshotIntervalTicks ?? D188_SNAPSHOT_INTERVAL_TICKS;
  const logicalTheater = resolveD142LogicalTheater(req.arena);

  const memStart = captureMemorySnapshot(0);
  let memMid: D188MemorySnapshot | null = null;

  const scenario = buildD188DivisionScenario(req.arena, req.seed, soldiersPerArmy);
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

  const commanderIds: readonly [D188CommanderId, D188CommanderId] = [req.seat0, req.seat1];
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
    Partial<Record<D188RoutedDoctrineId, number>>,
    Partial<Record<D188RoutedDoctrineId, number>>,
  ] = [{}, {}];
  const progression: D188CombatProgressionSample[] = [];
  const primaryCheckpoints = new Map<number, PrimaryCheckpointRecord>();

  const prevDeathsByForm = new Array<number>(sim.formations.length).fill(0);
  let conservationViolations = 0;
  let trueDeadViolations = 0;
  let fogLeakViolations = 0;
  let nanInfinityViolations = 0;
  let ticksCheckedForConservation = 0;
  let firstCasualtyTick: number | null = null;
  let peakRoutingTotal = 0;

  const initialPop = sim.getPopulationCounts();
  if (
    initialPop.totalRepresented !== expectedTotal ||
    initialPop.alive + initialPop.dead + initialPop.withdrawn !== expectedTotal
  ) {
    conservationViolations += 1;
  }

  const firstCheckpointTick = checkpointTicks.length > 0 ? checkpointTicks[0] : -1;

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

        if (commanderIds[side] === 'theater_meta_router_v4_v3') {
          const routed = routeTheaterV4V3(logicalTheater).selectedCommander;
          routedCounts[side][routed] = (routedCounts[side][routed] ?? 0) + 1;
        } else {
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

      nanInfinityViolations += checkD188FiniteState(sim);
    }

    if (memMid === null && sim.tick === midTick) {
      memMid = captureMemorySnapshot(sim.tick);
    }

    if (
      snapshotIntervalTicks > 0 &&
      (sim.tick % snapshotIntervalTicks === 0 || checkpointSet.has(sim.tick))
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

    if (checkpointSet.has(sim.tick)) {
      const ctNow = sim.mission?.current.score.controlTicks ?? [0, 0];
      const sumsNow = sim.getArmySummaries();
      const rec: PrimaryCheckpointRecord = {
        tick: sim.tick,
        digest: sim.getStateDigest(),
        alive: pop.alive,
        dead: pop.dead,
        withdrawn: pop.withdrawn,
        controlTicks: [ctNow[0] ?? 0, ctNow[1] ?? 0],
        casualties: [sumsNow[0].casualties, sumsNow[1].casualties],
      };
      // Only snapshot the initial anchor tick from the primary run; subsequent legs chain
      // directly from the previous resumed simulation state (0 -> 1200 -> 2400 -> 3600 -> 4800).
      if (sim.tick === firstCheckpointTick && sim.winnerArmyId < 0) {
        const rawSnap = sim.captureSnapshot();
        rec.snapshotBytes = estimateSnapshotBytes(rawSnap);
        rec.snapshot = structuredClone(rawSnap);
        rec.memories = [structuredClone(memories[0]), structuredClone(memories[1])];
        rec.rngStates = [rngs[0].getState(), rngs[1].getState()];
      }
      primaryCheckpoints.set(sim.tick, rec);
    }

    if (sim.winnerArmyId >= 0) break;
  }

  nanInfinityViolations += checkD188FiniteState(sim);
  const primaryFinalDigest = sim.getStateDigest();
  const primaryFinalPop = sim.getPopulationCounts();
  const primaryCt = sim.mission?.current.score.controlTicks ?? [0, 0];
  const summaries = sim.getArmySummaries();
  const primaryCasualties: [number, number] = [summaries[0].casualties, summaries[1].casualties];
  const finalRouting: [number, number] = [summaries[0].routing, summaries[1].routing];
  if (finalRouting[0] + finalRouting[1] > peakRoutingTotal) {
    peakRoutingTotal = finalRouting[0] + finalRouting[1];
  }
  if (progression.length === 0 || progression[progression.length - 1].tick !== sim.tick) {
    progression.push(captureProgressionSample(sim));
  }

  const memEnd = captureMemorySnapshot(sim.tick);
  const memMidFinal = memMid ?? memEnd;
  const rssDeltaStartToMidMb = round4(memMidFinal.rssMb - memStart.rssMb);
  const rssDeltaStartToEndMb = round4(memEnd.rssMb - memStart.rssMb);
  const rssDeltaMidToEndMb = round4(memEnd.rssMb - memMidFinal.rssMb);
  const heapUsedDeltaStartToMidMb = round4(memMidFinal.heapUsedMb - memStart.heapUsedMb);
  const heapUsedDeltaStartToEndMb = round4(memEnd.heapUsedMb - memStart.heapUsedMb);
  const heapUsedDeltaMidToEndMb = round4(memEnd.heapUsedMb - memMidFinal.heapUsedMb);
  const memory: D188MemoryGrowthSummary = {
    start: memStart,
    mid: memMidFinal,
    end: memEnd,
    rssDeltaStartToMidMb,
    rssDeltaStartToEndMb,
    rssDeltaMidToEndMb,
    heapUsedDeltaStartToMidMb,
    heapUsedDeltaStartToEndMb,
    heapUsedDeltaMidToEndMb,
    boundedGrowthPass:
      rssDeltaStartToEndMb <= D188_MAX_RSS_GROWTH_MB &&
      heapUsedDeltaStartToEndMb <= D188_MAX_HEAP_GROWTH_MB,
  };

  primaryCheckpoints.set(sim.tick, {
    tick: sim.tick,
    digest: primaryFinalDigest,
    alive: primaryFinalPop.alive,
    dead: primaryFinalPop.dead,
    withdrawn: primaryFinalPop.withdrawn,
    controlTicks: [primaryCt[0] ?? 0, primaryCt[1] ?? 0],
    casualties: primaryCasualties,
  });

  // Full chained mid-combat resume: 1200 -> 2400 -> 3600 -> 4800
  const legs: D188CheckpointLegResult[] = [];
  let chainedResumeTicks = 0;
  let chainedFinalDigest = '';

  const initialAnchor = firstCheckpointTick > 0 ? primaryCheckpoints.get(firstCheckpointTick) : undefined;
  if (
    initialAnchor?.snapshot &&
    initialAnchor.memories &&
    initialAnchor.rngStates
  ) {
    let activeSnap: SimSnapshot = initialAnchor.snapshot;
    let activeSnapBytes = initialAnchor.snapshotBytes ?? 0;
    let activeMemories: [D84CommanderMemory, D84CommanderMemory] = initialAnchor.memories;
    let activeRngStates: [number, number] = initialAnchor.rngStates;
    let activeFromTick = initialAnchor.tick;

    const legTargets = [
      ...checkpointTicks.slice(1).filter((t) => t < sim.tick),
      sim.tick,
    ].filter((t) => t > activeFromTick);

    for (const targetTick of legTargets) {
      const targetPrimary = primaryCheckpoints.get(targetTick);
      if (!targetPrimary) break;

      const tLeg0 = nowMs();
      const resumeScenario = buildD188DivisionScenario(req.arena, req.seed, soldiersPerArmy);
      const simResumed = new BattleSimulation(
        resumeScenario,
        false,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
      );
      simResumed.resumeMission(activeSnap);
      const legMemories: [D84CommanderMemory, D84CommanderMemory] = [
        structuredClone(activeMemories[0]),
        structuredClone(activeMemories[1]),
      ];
      const legRngs: [StatefulRng, StatefulRng] = [
        createStatefulMulberry32(0),
        createStatefulMulberry32(0),
      ];
      legRngs[0].setState(activeRngStates[0]);
      legRngs[1].setState(activeRngStates[1]);

      const stepsToRun = targetTick - activeFromTick;
      for (let s = 0; s < stepsToRun; s += 1) {
        simResumed.step(undefined, false);
        chainedResumeTicks += 1;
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
              legMemories[side],
              legRngs[side].next,
            );
            applyDecisionToLiveSim(simResumed, armyId, decision, extraction.frame);
          }
        }
        if (simResumed.winnerArmyId >= 0) break;
      }

      const legDigest = simResumed.getStateDigest();
      const legPop = simResumed.getPopulationCounts();
      const legCtRaw = simResumed.mission?.current.score.controlTicks ?? [0, 0];
      const legCt: [number, number] = [legCtRaw[0] ?? 0, legCtRaw[1] ?? 0];
      const legSums = simResumed.getArmySummaries();
      const legCasualties: [number, number] = [legSums[0].casualties, legSums[1].casualties];

      const bitExactMatch =
        simResumed.tick === targetPrimary.tick &&
        legDigest === targetPrimary.digest &&
        legPop.alive === targetPrimary.alive &&
        legPop.dead === targetPrimary.dead &&
        legPop.withdrawn === targetPrimary.withdrawn &&
        legCt[0] === targetPrimary.controlTicks[0] &&
        legCt[1] === targetPrimary.controlTicks[1] &&
        legCasualties[0] === targetPrimary.casualties[0] &&
        legCasualties[1] === targetPrimary.casualties[1];

      legs.push({
        fromTick: activeFromTick,
        toTick: targetTick,
        snapshotApproxBytes: activeSnapBytes,
        primaryDigestAtTarget: targetPrimary.digest,
        resumedDigestAtTarget: legDigest,
        bitExactMatch,
        primaryAlive: targetPrimary.alive,
        resumedAlive: legPop.alive,
        primaryDead: targetPrimary.dead,
        resumedDead: legPop.dead,
        primaryWithdrawn: targetPrimary.withdrawn,
        resumedWithdrawn: legPop.withdrawn,
        primaryControlTicks: targetPrimary.controlTicks,
        resumedControlTicks: legCt,
        primaryCasualties: targetPrimary.casualties,
        resumedCasualties: legCasualties,
        elapsedMs: round4(nowMs() - tLeg0),
      });

      if (targetTick < sim.tick && simResumed.winnerArmyId < 0) {
        const nextRawSnap = simResumed.captureSnapshot();
        activeSnapBytes = estimateSnapshotBytes(nextRawSnap);
        activeSnap = structuredClone(nextRawSnap);
        activeMemories = [structuredClone(legMemories[0]), structuredClone(legMemories[1])];
        activeRngStates = [legRngs[0].getState(), legRngs[1].getState()];
        activeFromTick = simResumed.tick;
      } else {
        chainedFinalDigest = legDigest;
      }
    }
  }

  const checkpointChain: D188CheckpointChainVerification = {
    checkpointTicks,
    chainMode: 'chained_sequential_resume',
    legs,
    allLegsBitExact: legs.length > 0 && legs.every((l) => l.bitExactMatch),
    finalChainedDigestMatch:
      chainedFinalDigest !== '' && chainedFinalDigest === primaryFinalDigest,
    primaryFinalDigest,
    chainedFinalDigest,
  };

  const ctrlDiff = (primaryCt[0] ?? 0) - (primaryCt[1] ?? 0);
  let winnerArmyId: -1 | 0 | 1 =
    sim.winnerArmyId === 0 || sim.winnerArmyId === 1 ? sim.winnerArmyId : -1;
  if (winnerArmyId < 0) {
    if (ctrlDiff > 0) winnerArmyId = 0;
    else if (ctrlDiff < 0) winnerArmyId = 1;
  }
  const winnerCommander: D188CommanderId | 'draw' =
    winnerArmyId === 0 ? req.seat0 : winnerArmyId === 1 ? req.seat1 : 'draw';

  const totalCasualties = primaryCasualties[0] + primaryCasualties[1];
  const tickStats = computeD188Stats(tickTimesMs);
  const lat0Stats = computeD188Stats(latenciesMs[0]);
  const lat1Stats = computeD188Stats(latenciesMs[1]);
  const quarterLatency = computeD188QuarterLatency(tickTimesMs, maxTicks);

  const result: D188MatchResult = {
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
    quarterLatency,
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
    memory,
    progression,
    checkpointChain,
    primaryFinalDigest,
    elapsedMs: round4(nowMs() - startWall),
  };

  return {
    result,
    tickTimesMs,
    seat0LatenciesMs: latenciesMs[0],
    seat1LatenciesMs: latenciesMs[1],
    chainedResumeTicks,
  };
}

export function runD188CrossingSupplyMarathonSoak(options?: {
  soldiersPerArmy?: number;
  maxTicks?: number;
  checkpointTicks?: readonly number[];
  decisionIntervalTicks?: number;
  snapshotIntervalTicks?: number;
}): D188CrossingSupplyMarathonReport {
  const startAll = nowMs();
  const soldiersPerArmy = options?.soldiersPerArmy ?? D188_SOLDIERS_PER_ARMY;
  const maxTicks = options?.maxTicks ?? D188_DEFAULT_MAX_TICKS;
  const checkpointTicks = options?.checkpointTicks ?? D188_DEFAULT_CHECKPOINT_TICKS;
  const schedule = buildD188Schedule({
    soldiersPerArmy,
    maxTicks,
    checkpointTicks,
    decisionIntervalTicks: options?.decisionIntervalTicks,
    snapshotIntervalTicks: options?.snapshotIntervalTicks,
  });

  const v3Parity = runD142V3ParityCheck();
  const matches: D188MatchResult[] = [];
  const allTickTimes: number[] = [];
  const arenaTickTimes = new Map<D142TrueSymmetricArenaId, number[]>();
  const arenaQuarterBuckets = new Map<
    D142TrueSymmetricArenaId,
    [number[], number[], number[], number[]]
  >();
  const arenaChainedTicks = new Map<D142TrueSymmetricArenaId, number>();
  const quarterBuckets: [number[], number[], number[], number[]] = [[], [], [], []];
  const quarterSize = Math.max(1, Math.floor(maxTicks / 4));
  const routerV4Latencies: number[] = [];
  const routerV4V3Latencies: number[] = [];
  let totalChainedResumeTicks = 0;

  for (const arena of D188_ARENAS) {
    arenaTickTimes.set(arena, []);
    arenaQuarterBuckets.set(arena, [[], [], [], []]);
    arenaChainedTicks.set(arena, 0);
  }

  for (const req of schedule) {
    const run = runD188MatchWithSamples(req);
    matches.push(run.result);
    allTickTimes.push(...run.tickTimesMs);
    totalChainedResumeTicks += run.chainedResumeTicks;
    arenaTickTimes.get(req.arena)!.push(...run.tickTimesMs);
    arenaChainedTicks.set(
      req.arena,
      (arenaChainedTicks.get(req.arena) ?? 0) + run.chainedResumeTicks,
    );
    const aq = arenaQuarterBuckets.get(req.arena)!;
    for (let i = 0; i < run.tickTimesMs.length; i += 1) {
      const q = Math.min(3, Math.floor(i / quarterSize));
      quarterBuckets[q].push(run.tickTimesMs[i]);
      aq[q].push(run.tickTimesMs[i]);
    }
    if (req.seat0 === 'theater_meta_router_v4') {
      routerV4Latencies.push(...run.seat0LatenciesMs);
    } else {
      routerV4V3Latencies.push(...run.seat0LatenciesMs);
    }
    if (req.seat1 === 'theater_meta_router_v4') {
      routerV4Latencies.push(...run.seat1LatenciesMs);
    } else {
      routerV4V3Latencies.push(...run.seat1LatenciesMs);
    }
  }

  const totalConservationViolations = matches.reduce((a, m) => a + m.conservationViolations, 0);
  const totalTrueDeadViolations = matches.reduce((a, m) => a + m.trueDeadViolations, 0);
  const totalFogLeakViolations = matches.reduce((a, m) => a + m.fogLeakViolations, 0);
  const totalNanInfinityViolations = matches.reduce((a, m) => a + m.nanInfinityViolations, 0);
  const checkpointMatchesPassed = matches.filter(
    (m) => m.checkpointChain.allLegsBitExact && m.checkpointChain.finalChainedDigestMatch,
  ).length;
  const totalCheckpointLegs = matches.reduce((a, m) => a + m.checkpointChain.legs.length, 0);
  const totalCheckpointLegsPassed = matches.reduce(
    (a, m) => a + m.checkpointChain.legs.filter((l) => l.bitExactMatch).length,
    0,
  );
  const matchesWithCasualties = matches.filter((m) => m.totalCasualties > 0).length;
  const totalCasualtiesAcrossMatches = matches.reduce((a, m) => a + m.totalCasualties, 0);
  const minCasualtiesInMatch =
    matches.length > 0 ? Math.min(...matches.map((m) => m.totalCasualties)) : 0;
  const maxCasualtiesInMatch =
    matches.length > 0 ? Math.max(...matches.map((m) => m.totalCasualties)) : 0;
  const maxRssDeltaStartToEndMb =
    matches.length > 0 ? Math.max(...matches.map((m) => m.memory.rssDeltaStartToEndMb)) : 0;
  const maxHeapUsedDeltaStartToEndMb =
    matches.length > 0
      ? Math.max(...matches.map((m) => m.memory.heapUsedDeltaStartToEndMb))
      : 0;
  const allMemoryBounded = matches.every((m) => m.memory.boundedGrowthPass);

  const record = {
    routerV4Wins: matches.filter((m) => m.winnerCommander === 'theater_meta_router_v4').length,
    routerV4V3Wins: matches.filter((m) => m.winnerCommander === 'theater_meta_router_v4_v3').length,
    draws: matches.filter((m) => m.winnerCommander === 'draw').length,
  };

  const labels: readonly ('Q1' | 'Q2' | 'Q3' | 'Q4')[] = ['Q1', 'Q2', 'Q3', 'Q4'];
  const buildQuarters = (
    buckets: [number[], number[], number[], number[]],
  ): D188QuarterLatencyStats[] =>
    labels.map((quarter, q) => {
      const stats = computeD188Stats(buckets[q]);
      return {
        quarter,
        tickStart: q * quarterSize,
        tickEnd: q === 3 ? maxTicks : (q + 1) * quarterSize,
        count: stats.count,
        meanMs: stats.meanMs,
        p95Ms: stats.p95Ms,
        maxMs: stats.maxMs,
      };
    });

  const quarterLatencyMs = buildQuarters(quarterBuckets);

  // Pair seat-swap symmetry checks per arena (Crossing, Supply)
  const seatSwapSymmetry: D188SeatSwapSymmetryCheck[] = [];
  for (const arena of D188_ARENAS) {
    const arenaMatches = matches.filter((m) => m.arena === arena);
    if (arenaMatches.length >= 2) {
      const a = arenaMatches[0];
      const b = arenaMatches[1];
      seatSwapSymmetry.push({
        arena,
        seed: a.seed,
        seatOrderADigest: a.primaryFinalDigest,
        seatOrderBDigest: b.primaryFinalDigest,
        digestsMatch: a.primaryFinalDigest === b.primaryFinalDigest,
        seatOrderACasualties: a.casualties,
        seatOrderBCasualties: b.casualties,
        seatOrderAControlTicks: a.controlTicks,
        seatOrderBControlTicks: b.controlTicks,
      });
    }
  }

  const perArena: D188ArenaSummary[] = D188_ARENAS.map((arena) => {
    const am = matches.filter((m) => m.arena === arena);
    const sym = seatSwapSymmetry.find((s) => s.arena === arena);
    const totalCas = am.reduce((acc, m) => acc + m.totalCasualties, 0);
    const firstCasCandidates = am
      .map((m) => m.firstCasualtyTick)
      .filter((t): t is number => t !== null);
    return {
      arena,
      logicalTheater: resolveD142LogicalTheater(arena),
      seed: arena === D188_CROSSING_ARENA ? D188_CROSSING_SEED : D188_SUPPLY_SEED,
      matches: am.length,
      ticksSimulated: am.reduce((acc, m) => acc + m.ticks, 0),
      chainedResumeTicks: arenaChainedTicks.get(arena) ?? 0,
      totalCasualties: totalCas,
      meanCasualtiesPerMatch: am.length > 0 ? round4(totalCas / am.length) : 0,
      casualtyRatePct:
        am.length > 0 ? round4((totalCas / (am.length * soldiersPerArmy * 2)) * 100) : 0,
      firstCasualtyTick: firstCasCandidates.length > 0 ? Math.min(...firstCasCandidates) : null,
      peakRoutingTotal: am.length > 0 ? Math.max(...am.map((m) => m.peakRoutingTotal)) : 0,
      symmetryDigestMatch: sym?.digestsMatch ?? false,
      symmetryDigest: sym?.seatOrderADigest ?? '',
      tickTimeMs: computeD188Stats(arenaTickTimes.get(arena) ?? []),
      quarterLatencyMs: buildQuarters(arenaQuarterBuckets.get(arena)!),
      checkpointMatchesPassed: am.filter(
        (m) => m.checkpointChain.allLegsBitExact && m.checkpointChain.finalChainedDigestMatch,
      ).length,
      checkpointLegsPassed: am.reduce(
        (acc, m) => acc + m.checkpointChain.legs.filter((l) => l.bitExactMatch).length,
        0,
      ),
      checkpointLegsTotal: am.reduce((acc, m) => acc + m.checkpointChain.legs.length, 0),
      conservationViolations: am.reduce((acc, m) => acc + m.conservationViolations, 0),
      trueDeadViolations: am.reduce((acc, m) => acc + m.trueDeadViolations, 0),
      fogLeakViolations: am.reduce((acc, m) => acc + m.fogLeakViolations, 0),
      nanInfinityViolations: am.reduce((acc, m) => acc + m.nanInfinityViolations, 0),
      maxRssDeltaStartToEndMb:
        am.length > 0 ? Math.max(...am.map((m) => m.memory.rssDeltaStartToEndMb)) : 0,
      maxHeapUsedDeltaStartToEndMb:
        am.length > 0 ? Math.max(...am.map((m) => m.memory.heapUsedDeltaStartToEndMb)) : 0,
    };
  });

  const symmetryMatchedCount = seatSwapSymmetry.filter((s) => s.digestsMatch).length;
  const championRouterDigestMatch = D155_ROUTER_V4_DIGEST === D188_EXPECTED_ROUTER_V4_DIGEST;
  const challengerRouterDigestMatch =
    D158_ROUTER_V4_V3_DIGEST === D188_EXPECTED_ROUTER_V4_V3_DIGEST;

  const gates: D188GateCheck[] = [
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
      detail: `actual=${D155_ROUTER_V4_DIGEST}, expected=${D188_EXPECTED_ROUTER_V4_DIGEST}`,
    },
    {
      id: 'router_v4_v3_digest',
      label: 'Challenger router_v4_v3 digest matches 4e694aabcb43368f',
      pass: challengerRouterDigestMatch,
      detail: `actual=${D158_ROUTER_V4_V3_DIGEST}, expected=${D188_EXPECTED_ROUTER_V4_V3_DIGEST}`,
    },
    {
      id: 'sustained_combat_casualties',
      label: 'Sustained combat casualties (totalCasualties > 0 on every match)',
      pass: matchesWithCasualties === matches.length && matches.length > 0,
      detail: `matchesWithCasualties=${matchesWithCasualties}/${matches.length}, total=${totalCasualtiesAcrossMatches}`,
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
      id: 'checkpoint_chain_bit_exact',
      label: 'Multi-stage chained checkpoint resume (1200->2400->3600->4800) bit-exact on all matches',
      pass: checkpointMatchesPassed === matches.length && matches.length > 0,
      detail: `matches=${checkpointMatchesPassed}/${matches.length}, legs=${totalCheckpointLegsPassed}/${totalCheckpointLegs}`,
    },
    {
      id: 'seat_swap_symmetry_2_of_2',
      label: 'Exact 4,800-tick seat-swap symmetry digests on Crossing and Supply (2/2)',
      pass:
        seatSwapSymmetry.length === D188_ARENAS.length &&
        symmetryMatchedCount === D188_ARENAS.length,
      detail: `matched=${symmetryMatchedCount}/${seatSwapSymmetry.length}`,
    },
    {
      id: 'bounded_memory_growth',
      label: `Bounded memory growth (RSS delta <= ${D188_MAX_RSS_GROWTH_MB} MB, heapUsed delta <= ${D188_MAX_HEAP_GROWTH_MB} MB)`,
      pass: allMemoryBounded,
      detail: `maxRssDeltaMb=${maxRssDeltaStartToEndMb}, maxHeapDeltaMb=${maxHeapUsedDeltaStartToEndMb}`,
    },
  ];

  const allGatesPass = gates.every((g) => g.pass);
  const summary: D188MarathonSoakSummary = {
    totalMatches: matches.length,
    totalArenas: D188_ARENAS.length,
    totalSoldiersPerMatch: soldiersPerArmy * 2,
    totalTicksSimulated: matches.reduce((a, m) => a + m.ticks, 0),
    totalChainedResumeTicks,
    matchesWithCasualties,
    totalCasualtiesAcrossMatches,
    meanCasualtiesPerMatch:
      matches.length > 0 ? round4(totalCasualtiesAcrossMatches / matches.length) : 0,
    minCasualtiesInMatch,
    maxCasualtiesInMatch,
    checkpointMatchesPassed,
    checkpointMatchesTotal: matches.length,
    totalCheckpointLegsPassed,
    totalCheckpointLegs,
    seatSwapSymmetryChecked: seatSwapSymmetry.length,
    seatSwapSymmetryMatched: symmetryMatchedCount,
    totalConservationViolations,
    totalTrueDeadViolations,
    totalFogLeakViolations,
    totalNanInfinityViolations,
    record,
    tickTimeMs: computeD188Stats(allTickTimes),
    quarterLatencyMs,
    routerV4InferenceMs: computeD188Stats(routerV4Latencies),
    routerV4V3InferenceMs: computeD188Stats(routerV4V3Latencies),
    maxRssDeltaStartToEndMb,
    maxHeapUsedDeltaStartToEndMb,
    perArena,
    totalElapsedMs: round4(nowMs() - startAll),
  };

  const marathonDigest = hashStringHex(
    JSON.stringify({
      delivery: 188,
      deliveryId: D188_DELIVERY_ID,
      arenas: [...D188_ARENAS],
      seeds: [D188_CROSSING_SEED, D188_SUPPLY_SEED],
      maxTicks,
      soldiersPerArmy,
      championRouterDigest: D155_ROUTER_V4_DIGEST,
      challengerRouterDigest: D158_ROUTER_V4_V3_DIGEST,
      v3ParityDigest: v3Parity.digest,
      matches: matches.map((m) => ({
        arena: m.arena,
        seed: m.seed,
        seat0: m.seat0,
        seat1: m.seat1,
        ticks: m.ticks,
        winnerArmyId: m.winnerArmyId,
        controlTicks: m.controlTicks,
        casualties: m.casualties,
        primaryFinalDigest: m.primaryFinalDigest,
        chainedFinalDigest: m.checkpointChain.chainedFinalDigest,
        legDigests: m.checkpointChain.legs.map((l) => l.resumedDigestAtTarget),
      })),
    }),
  );

  return {
    delivery: 188,
    deliveryId: D188_DELIVERY_ID,
    seedMin: D188_SEED_MIN,
    seedMax: D188_SEED_MAX,
    arenas: [...D188_ARENAS],
    championRouterId: 'theater_meta_router_v4',
    championRouterDigest: D155_ROUTER_V4_DIGEST,
    expectedChampionRouterDigest: D188_EXPECTED_ROUTER_V4_DIGEST,
    championRouterDigestMatch,
    challengerRouterId: 'theater_meta_router_v4_v3',
    challengerRouterDigest: D158_ROUTER_V4_V3_DIGEST,
    expectedChallengerRouterDigest: D188_EXPECTED_ROUTER_V4_V3_DIGEST,
    challengerRouterDigestMatch,
    symmetricExecution: true,
    v3Parity,
    matches,
    seatSwapSymmetry,
    summary,
    gates,
    allGatesPass,
    marathonDigest,
    reportDigest: marathonDigest,
  };
}
