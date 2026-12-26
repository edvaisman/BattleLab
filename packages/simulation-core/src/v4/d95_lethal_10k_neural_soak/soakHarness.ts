import {
  DEFAULT_ASSUMPTIONS,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { FIXED_DT, LifecycleState, unpackLifecycle } from '../../types.js';
import { auditConservation } from '../s3/reliability/redTeam.js';
import {
  D95NeuralRefusalStack,
  assertD95Seed,
  computeLatencyStats,
} from './neuralStack.js';
import {
  D95_DEFAULT_LETHAL_PROFILE,
  type D95LethalStartProfile,
  type D95MemorySample,
  type D95SoakOptions,
  type D95SoakResult,
  type D95Theater,
} from './types.js';

function splitCounts(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  let rem = total - base * parts;
  const out: number[] = [];
  for (let i = 0; i < parts; i++) {
    out.push(base + (rem > 0 ? 1 : 0));
    if (rem > 0) rem--;
  }
  return out;
}

export function makeD95LethalScenario(
  theater: D95Theater,
  totalAgents: number,
  seed: number,
  lethalProfile?: D95LethalStartProfile,
): ScenarioV1 {
  assertD95Seed(seed);
  if (totalAgents < 20 || totalAgents % 2 !== 0) {
    throw new Error(`D95 totalAgents must be even and >= 20, got ${totalAgents}`);
  }
  const profile = lethalProfile ?? D95_DEFAULT_LETHAL_PROFILE[theater];

  const half = totalAgents / 2;
  const infTotal = Math.floor(half * 0.56);
  const archTotal = Math.floor(half * 0.28);
  const cavTotal = half - infTotal - archTotal;

  const infGroups = totalAgents >= 8000 ? 6 : totalAgents >= 2000 ? 4 : 2;
  const archGroups = totalAgents >= 8000 ? 4 : totalAgents >= 2000 ? 2 : 1;
  const cavGroups = totalAgents >= 8000 ? 2 : 1;

  const infCounts = splitCounts(infTotal, infGroups);
  const archCounts = splitCounts(archTotal, archGroups);
  const cavCounts = splitCounts(cavTotal, cavGroups);

  const formations: ScenarioV1['formations'] = [];
  const xOffset = profile.xOffsetMeters;
  const spreadZ = totalAgents >= 8000 ? 220 : totalAgents >= 2000 ? 140 : 60;

  const addSide = (armyId: 0 | 1) => {
    const dir = armyId === 0 ? -1 : 1;
    const facing = armyId === 0 ? Math.PI / 2 : -Math.PI / 2;
    const prefix = armyId === 0 ? 'b' : 'r';

    for (let i = 0; i < infGroups; i++) {
      const z = -spreadZ / 2 + (spreadZ * i) / (infGroups - 1);
      formations.push({
        id: `${prefix}_inf_${i}`,
        name: `${armyId === 0 ? 'Blue' : 'Red'} Infantry ${i + 1}`,
        armyId,
        unitType: 'sword_cohort',
        count: infCounts[i],
        x: dir * xOffset,
        z,
        facing,
        shape: 'line',
        stance: 'charge',
      });
    }

    for (let i = 0; i < archGroups; i++) {
      const z = archGroups === 1 ? 0 : -spreadZ * 0.4 + (spreadZ * 0.8 * i) / (archGroups - 1);
      formations.push({
        id: `${prefix}_arch_${i}`,
        name: `${armyId === 0 ? 'Blue' : 'Red'} Archers ${i + 1}`,
        armyId,
        unitType: 'archers',
        count: archCounts[i],
        x: dir * (xOffset + 18),
        z,
        facing,
        shape: 'line',
        stance: 'skirmish',
      });
    }

    for (let i = 0; i < cavGroups; i++) {
      const z = cavGroups === 1 ? spreadZ * 0.6 : (i === 0 ? -1 : 1) * spreadZ * 0.65;
      formations.push({
        id: `${prefix}_cav_${i}`,
        name: `${armyId === 0 ? 'Blue' : 'Red'} Cavalry ${i + 1}`,
        armyId,
        unitType: 'cavalry',
        count: cavCounts[i],
        x: dir * (xOffset + 8),
        z,
        facing,
        shape: 'wedge',
        stance: 'charge',
      });
    }
  };

  addSide(0);
  addSide(1);

  return {
    schemaVersion: 1,
    id: `d95_lethal_${theater}_${totalAgents}_${seed}`,
    name: `D95 Lethal ${theater} (${totalAgents})`,
    description: `BattleLab Delivery 95 lethal-start full-stack neural+refusal soak (${theater}, ${totalAgents} agents)`,
    era: 'medieval',
    seed,
    terrain: {
      preset: theater,
      size: 'large',
      seed: seed % 99_999,
      hillHeight: theater === 'hilltop_fortress' ? 0.45 : 0.2,
      forestDensity: theater === 'open_plains' ? 0.08 : 0.14,
      riverWidth: theater === 'river_crossing' ? 0.5 : 0,
      fortificationStrength: theater === 'hilltop_fortress' ? 0.65 : 0,
    },
    armies: [
      {
        id: 0,
        name: 'Blue Army',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#bfdbfe',
      },
      {
        id: 1,
        name: 'Red Army',
        factionId: 'steppe_nomads',
        primaryColor: '#dc2626',
        secondaryColor: '#fecaca',
      },
    ],
    formations,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

/**
 * Deterministically initializes exhausted-force, high-strain conditions on a fresh BattleSimulation
 * so MlpRefusalGateV4 evaluates genuine refusal boundaries under fire at every army scale.
 */
export function applyLethalStartConditioning(
  sim: BattleSimulation,
  theater: D95Theater,
  seed: number,
  lethalProfile?: D95LethalStartProfile,
): void {
  const profile = lethalProfile ?? D95_DEFAULT_LETHAL_PROFILE[theater];
  const span = Math.max(0.01, profile.staminaMax - profile.staminaMin);
  let state = (seed ^ 0x5f3759df) >>> 0;
  for (let i = 0; i < sim.agentCount; i++) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    sim.stamina[i] = profile.staminaMin + u * span;
  }

  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    f.avgStamina = (profile.staminaMin + profile.staminaMax) * 0.5;
    f.cohesion = profile.cohesion;
    f.morale = profile.morale;
    f.recentDeathsEma = Math.max(2, f.initialCount * profile.recentDeathsEmaFactor);
  }
}

function linearSlopeMbPer100Ticks(points: Array<{ tick: number; bytes: number }>): number {
  if (points.length < 2) return 0;
  const n = points.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const pt of points) {
    const x = pt.tick / 100;
    const y = pt.bytes / (1024 * 1024);
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return Number(((n * sumXY - sumX * sumY) / denom).toFixed(4));
}

function checkSpatialAndDead(sim: BattleSimulation): {
  nonFinite: number;
  outOfBounds: number;
  trueDead: number;
} {
  const kin = sim.kinematicsA;
  const halfW = sim.terrain.halfW + 0.05;
  const halfD = sim.terrain.halfD + 0.05;
  let nonFinite = 0;
  let outOfBounds = 0;
  let trueDead = 0;

  for (let i = 0; i < sim.agentCount; i++) {
    const i4 = i * 4;
    const x = kin[i4];
    const z = kin[i4 + 1];
    const vx = kin[i4 + 2];
    const vz = kin[i4 + 3];
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(vx) || !Number.isFinite(vz)) {
      nonFinite++;
    } else if (Math.abs(x) > halfW || Math.abs(z) > halfD) {
      outOfBounds++;
    }
    const life = unpackLifecycle(sim.identityPacked[i]);
    if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) {
      trueDead++;
    }
  }
  return { nonFinite, outOfBounds, trueDead };
}

function maybeGc(): boolean {
  const g = globalThis as { gc?: () => void };
  if (typeof g.gc === 'function') {
    g.gc();
    return true;
  }
  return false;
}

export function runD95LethalSoak(options: D95SoakOptions): D95SoakResult {
  const seedSplit = assertD95Seed(options.seed);
  const dt = options.dt ?? FIXED_DT;
  const profile = options.lethalProfile ?? D95_DEFAULT_LETHAL_PROFILE[options.theater];
  const decisionIntervalTicks = options.decisionIntervalTicks ?? 15;
  const sampleInterval = Math.max(
    1,
    options.sampleInterval ?? Math.max(10, Math.floor(options.ticks / 5)),
  );
  const scenario = makeD95LethalScenario(options.theater, options.agents, options.seed, profile);
  const stack = new D95NeuralRefusalStack({
    seed: options.seed,
    theater: options.theater,
    maxTicks: options.ticks,
    decisionIntervalTicks,
    gateEnabled: true,
    refusalPullbackMeters: profile.refusalPullbackMeters,
    crossingPressureBonus: profile.crossingPressureBonus,
  });

  const gcExposed = typeof (globalThis as { gc?: () => void }).gc === 'function';
  if (gcExposed) maybeGc();
  const memBefore = process.memoryUsage();
  let rssPeak = memBefore.rss;

  const sim = BattleSimulation.forV4(scenario, Boolean(options.recordHistory));
  applyLethalStartConditioning(sim, options.theater, options.seed, profile);

  const tickMs: number[] = [];
  const samples: D95MemorySample[] = [];
  const sampleViolations: string[] = [];

  let totalViolationTicks = 0;
  let totalViolations = 0;
  let trueDeadMismatchTicks = 0;
  let nonFiniteTotal = 0;
  let outOfBoundsTotal = 0;

  const wallStart = performance.now();

  for (let t = 1; t <= options.ticks; t++) {
    const t0 = performance.now();
    sim.step(dt, false);
    stack.maybeDecideAndApply(sim);
    tickMs.push(performance.now() - t0);

    const audit = auditConservation(sim);
    if (!audit.ok) {
      totalViolationTicks++;
      totalViolations += audit.violations.length;
      if (sampleViolations.length < 5) {
        sampleViolations.push(`tick=${sim.tick}: ${audit.violations.slice(0, 2).join('; ')}`);
      }
    }

    const doSpatialSample = t % sampleInterval === 0 || t === options.ticks || t === 1;
    if (doSpatialSample) {
      const sp = checkSpatialAndDead(sim);
      nonFiniteTotal += sp.nonFinite;
      outOfBoundsTotal += sp.outOfBounds;
      const sumDeaths = sim.formations.reduce((acc, f) => acc + f.deaths, 0);
      if (sumDeaths !== sp.trueDead) trueDeadMismatchTicks++;

      const mem = process.memoryUsage();
      if (mem.rss > rssPeak) rssPeak = mem.rss;
      const aliveTotal = sim.formations.reduce((acc, f) => acc + f.aliveCount, 0);
      samples.push({
        tick: sim.tick,
        heapUsedBytes: mem.heapUsed,
        rssBytes: mem.rss,
        aliveTotal,
        deathsTotal: sumDeaths,
        conservationViolations: audit.violations.length,
        nonFiniteCount: sp.nonFinite,
        outOfBoundsCount: sp.outOfBounds,
        fogLeakViolations: stack.getFogLeakViolationsTotal(),
      });
    }
  }

  const wallMs = Number((performance.now() - wallStart).toFixed(2));
  const memAfter = process.memoryUsage();
  if (memAfter.rss > rssPeak) rssPeak = memAfter.rss;

  let heapUsedAfterGcBytes: number | null = null;
  let heapDeltaAfterGcBytes: number | null = null;
  if (gcExposed) {
    maybeGc();
    heapUsedAfterGcBytes = process.memoryUsage().heapUsed;
    heapDeltaAfterGcBytes = heapUsedAfterGcBytes - memBefore.heapUsed;
  }

  const finalInitial = sim.formations.reduce((acc, f) => acc + f.initialCount, 0);
  const finalAlive = sim.formations.reduce((acc, f) => acc + f.aliveCount, 0);
  const finalDeaths = sim.formations.reduce((acc, f) => acc + f.deaths, 0);

  // Matched un-gated control simulation (same lethal-start state, same neural commander, gateEnabled=false)
  let control = {
    executed: false,
    finalAlive: 0,
    finalDeaths: 0,
    finalDigest: '',
    soldiersSavedByRefusal: 0,
    casualtyReductionPct: 0,
  };
  if (options.runControl ?? true) {
    const ctrlSim = BattleSimulation.forV4(scenario, false);
    applyLethalStartConditioning(ctrlSim, options.theater, options.seed, profile);
    const ctrlStack = new D95NeuralRefusalStack({
      seed: options.seed,
      theater: options.theater,
      maxTicks: options.ticks,
      decisionIntervalTicks,
      gateEnabled: false,
      refusalPullbackMeters: profile.refusalPullbackMeters,
      crossingPressureBonus: profile.crossingPressureBonus,
    });
    for (let t = 1; t <= options.ticks; t++) {
      ctrlSim.step(dt, false);
      ctrlStack.maybeDecideAndApply(ctrlSim);
    }
    const ctrlAlive = ctrlSim.formations.reduce((acc, f) => acc + f.aliveCount, 0);
    const ctrlDeaths = ctrlSim.formations.reduce((acc, f) => acc + f.deaths, 0);
    const saved = ctrlDeaths - finalDeaths;
    control = {
      executed: true,
      finalAlive: ctrlAlive,
      finalDeaths: ctrlDeaths,
      finalDigest: ctrlSim.getStateDigest(),
      soldiersSavedByRefusal: saved,
      casualtyReductionPct: ctrlDeaths > 0 ? Number(((saved / ctrlDeaths) * 100).toFixed(2)) : 0,
    };
  }

  return {
    theater: options.theater,
    agents: options.agents,
    seed: options.seed,
    seedSplit,
    formationCount: sim.formations.length,
    ticksRequested: options.ticks,
    ticksCompleted: sim.tick,
    wallMs,
    msPerTick: Number((wallMs / Math.max(1, options.ticks)).toFixed(4)),
    latency: computeLatencyStats(tickMs),
    memory: {
      gcExposed,
      heapUsedBeforeBytes: memBefore.heapUsed,
      heapUsedAfterBytes: memAfter.heapUsed,
      heapUsedAfterGcBytes,
      heapDeltaBytes: memAfter.heapUsed - memBefore.heapUsed,
      heapDeltaAfterGcBytes,
      heapGrowthSlopeMbPer100Ticks: linearSlopeMbPer100Ticks(
        samples.map((s) => ({ tick: s.tick, bytes: s.heapUsedBytes })),
      ),
      rssBeforeBytes: memBefore.rss,
      rssAfterBytes: memAfter.rss,
      rssPeakBytes: rssPeak,
      rssGrowthSlopeMbPer100Ticks: linearSlopeMbPer100Ticks(
        samples.map((s) => ({ tick: s.tick, bytes: s.rssBytes })),
      ),
      samples,
    },
    neural: stack.getStats(),
    control,
    conservation: {
      ok:
        totalViolations === 0 &&
        trueDeadMismatchTicks === 0 &&
        finalAlive + finalDeaths === finalInitial,
      totalViolationTicks,
      totalViolations,
      trueDeadMismatchTicks,
      finalAlive,
      finalDeaths,
      finalInitial,
      sampleViolations,
    },
    spatial: {
      nonFiniteTotal,
      outOfBoundsTotal,
      halfW: sim.terrain.halfW,
      halfD: sim.terrain.halfD,
    },
    finalDigest: sim.getStateDigest(),
    finalStateHash: sim.getStateHash(),
  };
}
