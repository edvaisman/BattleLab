import {
  DEFAULT_ASSUMPTIONS,
  riverValley,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT } from '../../../types.js';
import { enableV4Movement } from '../../movement/index.js';
import { auditConservation } from '../../s3/reliability/redTeam.js';
import {
  D62_DEV_SEED_MAX,
  assertD62Seed,
  type CombatOutcomeSummary,
  type FrameLatencyStats,
  type MarathonSoakReport,
  type RunMarathonSoakOptions,
  type SlowestTickRecord,
  type TickMemorySample,
} from './types.js';

function maybeGc(): boolean {
  const gcFn = (globalThis as { gc?: () => void }).gc;
  if (typeof gcFn === 'function') {
    gcFn();
    return true;
  }
  return false;
}

function sumAmmo(sim: BattleSimulation): number {
  let total = 0;
  for (let i = 0; i < sim.agentCount; i++) {
    total += sim.ammo[i];
  }
  return total;
}

function inspectSpatialIntegrity(sim: BattleSimulation): {
  allFinite: boolean;
  outOfBoundsAgents: number;
} {
  const halfW = sim.terrain.width * 0.5 + 25;
  const halfD = sim.terrain.depth * 0.5 + 25;
  let allFinite = true;
  let outOfBoundsAgents = 0;

  for (let i = 0; i < sim.agentCount; i++) {
    const i4 = i * 4;
    const x = sim.kinematicsA[i4];
    const y = sim.kinematicsA[i4 + 1];
    const z = sim.kinematicsA[i4 + 2];
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !Number.isFinite(sim.hp[i])
    ) {
      allFinite = false;
    }
    if (Math.abs(x) > halfW || Math.abs(z) > halfD) {
      outOfBoundsAgents++;
    }
  }
  return { allFinite, outOfBoundsAgents };
}

function computeArmyCounts(sim: BattleSimulation): {
  byArmy: Record<number, number>;
  total: number;
} {
  const byArmy: Record<number, number> = {};
  let total = 0;
  for (const f of sim.formations) {
    byArmy[f.armyId] = (byArmy[f.armyId] ?? 0) + f.aliveCount;
    total += f.aliveCount;
  }
  return { byArmy, total };
}

function computeLatencyStats(durations: Float64Array, count: number): FrameLatencyStats {
  if (count <= 0) {
    return { meanMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0, slowestTicks: [] };
  }

  let sum = 0;
  const top: SlowestTickRecord[] = [];
  const sorted = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    const ms = durations[i];
    sum += ms;
    sorted[i] = ms;
    if (top.length < 5 || ms > top[top.length - 1].ms) {
      top.push({ tick: i + 1, ms: Number(ms.toFixed(4)) });
      top.sort((a, b) => b.ms - a.ms);
      if (top.length > 5) top.pop();
    }
  }

  sorted.sort();
  const pick = (p: number) => {
    const idx = Math.min(count - 1, Math.max(0, Math.floor(p * (count - 1))));
    return Number(sorted[idx].toFixed(4));
  };

  return {
    meanMs: Number((sum / count).toFixed(4)),
    p50Ms: pick(0.5),
    p95Ms: pick(0.95),
    p99Ms: pick(0.99),
    maxMs: Number(sorted[count - 1].toFixed(4)),
    slowestTicks: top,
  };
}

/**
 * Build a balanced mixed-force soak scenario with an exact total agent count
 * within the D62 seed partition.
 */
export function buildScaledSoakScenario(seed: number, totalAgents: number): ScenarioV1 {
  assertD62Seed(seed);
  if (!Number.isInteger(totalAgents) || totalAgents < 40 || totalAgents > 10_000) {
    throw new RangeError(`totalAgents=${totalAgents} out of [40, 10000]`);
  }

  const perSideA = Math.floor(totalAgents / 2);
  const perSideB = totalAgents - perSideA;
  const sideCounts: [number, number] = [perSideA, perSideB];

  const formations: FormationPlacement[] = [];
  for (const side of [0, 1] as const) {
    const armySize = sideCounts[side];
    const dir = side === 0 ? 1 : -1;
    const facing = side === 0 ? Math.PI / 2 : -Math.PI / 2;
    const prefix = side === 0 ? 's0' : 's1';

    const infEach = Math.max(1, Math.floor(armySize * 0.2));
    const archEach = Math.max(1, Math.floor(armySize * 0.15));
    const cavCount = Math.max(1, armySize - (infEach * 3 + archEach * 2));

    for (let i = 0; i < 3; i++) {
      formations.push({
        id: `${prefix}_inf_${i}`,
        name: `${prefix.toUpperCase()} Inf ${i + 1}`,
        armyId: side,
        unitType: i === 1 ? 'spear_phalanx' : 'sword_cohort',
        count: infEach,
        x: -dir * 38,
        z: (i - 1) * 34,
        facing,
        shape: 'line',
        stance: 'advance',
      });
    }
    for (let i = 0; i < 2; i++) {
      formations.push({
        id: `${prefix}_arch_${i}`,
        name: `${prefix.toUpperCase()} Arch ${i + 1}`,
        armyId: side,
        unitType: 'archers',
        count: archEach,
        x: -dir * 68,
        z: (i === 0 ? -1 : 1) * 28,
        facing,
        shape: 'line',
        stance: 'skirmish',
      });
    }
    formations.push({
      id: `${prefix}_cav_0`,
      name: `${prefix.toUpperCase()} Cav`,
      armyId: side,
      unitType: 'cavalry',
      count: cavCount,
      x: -dir * 48,
      z: side === 0 ? -74 : 74,
      facing,
      shape: 'wedge',
      stance: side === 0 ? 'flank_left' : 'flank_right',
    });
  }

  return {
    schemaVersion: 1,
    id: `d62_soak_${totalAgents}_${seed}`,
    name: `D62 Marathon Soak (${totalAgents} agents)`,
    description: `Balanced ${totalAgents}-agent long-horizon soak scenario for Neon Delivery 62`,
    era: 'medieval',
    seed,
    terrain: {
      preset: 'open_plains',
      size: totalAgents >= 1200 ? 'large' : 'medium',
      seed: seed % 99_999,
      hillHeight: 0.18,
      forestDensity: 0.1,
      riverWidth: 0,
      fortificationStrength: 0,
    },
    armies: [
      {
        id: 0,
        name: 'Force Alpha',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#bfdbfe',
      },
      {
        id: 1,
        name: 'Force Bravo',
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
 * Build a withdrawal/evacuation scenario derived from the real `riverValley`
 * theater with a southern rear-guard withdrawal posture and pursuing enemy.
 */
export function buildWithdrawEvacScenario(seed: number): ScenarioV1 {
  assertD62Seed(seed);
  const sc = structuredClone(riverValley(seed));
  sc.id = `d62_withdraw_evac_${seed}`;
  sc.name = 'D62 Withdraw / Evacuation Soak';
  sc.description =
    'Long-horizon withdrawal and rear-guard evacuation soak derived from riverValley';

  for (const f of sc.formations) {
    if (f.armyId === 0) {
      f.stance = f.unitType === 'archers' ? 'skirmish' : 'hold';
      f.z += 28;
    } else {
      f.stance = 'advance';
    }
  }
  return sc;
}

/**
 * Build the `river_valley` campaign probe scenario used as a proxy for the
 * absent `ashford_valley` theater in base commit `4597e50`.
 */
export function buildRiverValleyCampaignProbeScenario(seed: number): ScenarioV1 {
  assertD62Seed(seed);
  const sc = structuredClone(riverValley(seed));
  sc.id = `d62_river_valley_campaign_probe_${seed}`;
  sc.name = 'D62 River Valley Campaign Probe (ashford_valley proxy)';
  return sc;
}

function createSim(scenario: ScenarioV1, enableV4: boolean): BattleSimulation {
  const sim = BattleSimulation.forV4(scenario, false);
  if (enableV4) {
    enableV4Movement(sim);
  }
  return sim;
}

export function runMarathonSoak(opts: RunMarathonSoakOptions): MarathonSoakReport {
  assertD62Seed(opts.seed);
  if (!Number.isInteger(opts.ticks) || opts.ticks < 1) {
    throw new RangeError(`ticks=${opts.ticks} must be a positive integer`);
  }

  const sampleInterval = Math.max(1, opts.sampleInterval ?? 600);
  const enableV4 = opts.enableV4MovementLayer ?? false;
  const stopOnWinner = opts.stopOnWinner ?? false;

  const gcExposed = maybeGc();
  const startMem = process.memoryUsage();
  let rssPeakBytes = startMem.rss;
  let heapUsedMidBytes = startMem.heapUsed;

  const sim = createSim(opts.scenario, enableV4);
  const initialCounts = computeArmyCounts(sim);
  const ammoInitial = sumAmmo(sim);

  const tickDurations = new Float64Array(opts.ticks);
  const periodicSamples: TickMemorySample[] = [];
  const sampleTicks: number[] = [];

  let allFiniteEver = true;
  let maxOobEver = 0;
  let allConservationOkEver = true;
  let maxConservationViolationCount = 0;
  let firstConservationViolations: string[] = [];
  let completionTick: number | null = null;
  let completedTicks = 0;
  const midTick = Math.max(1, Math.floor(opts.ticks / 2));

  const wallStart = performance.now();

  for (let t = 0; t < opts.ticks; t++) {
    const t0 = performance.now();
    sim.step(FIXED_DT, false);
    const dtMs = performance.now() - t0;
    tickDurations[completedTicks] = dtMs;
    completedTicks++;

    if (completionTick === null && sim.winnerArmyId >= 0) {
      completionTick = completedTicks;
    }

    if (completedTicks === midTick) {
      const midMem = process.memoryUsage();
      heapUsedMidBytes = midMem.heapUsed;
      if (midMem.rss > rssPeakBytes) rssPeakBytes = midMem.rss;
    }

    const isSamplePoint =
      completedTicks % sampleInterval === 0 ||
      completedTicks === opts.ticks ||
      (stopOnWinner && sim.winnerArmyId >= 0);

    if (isSamplePoint) {
      const mem = process.memoryUsage();
      if (mem.rss > rssPeakBytes) rssPeakBytes = mem.rss;
      const spatial = inspectSpatialIntegrity(sim);
      const conservation = auditConservation(sim);
      const counts = computeArmyCounts(sim);
      if (!spatial.allFinite) allFiniteEver = false;
      if (spatial.outOfBoundsAgents > maxOobEver) maxOobEver = spatial.outOfBoundsAgents;
      if (!conservation.ok) {
        allConservationOkEver = false;
        if (conservation.violations.length > maxConservationViolationCount) {
          maxConservationViolationCount = conservation.violations.length;
        }
        if (firstConservationViolations.length === 0) {
          firstConservationViolations = conservation.violations.slice(0, 8);
        }
      }

      sampleTicks.push(completedTicks);
      periodicSamples.push({
        tick: completedTicks,
        heapUsedBytes: mem.heapUsed,
        rssBytes: mem.rss,
        aliveTotal: counts.total,
        casualtiesTotal: initialCounts.total - counts.total,
        ammoRemaining: sumAmmo(sim),
        allFinite: spatial.allFinite,
        outOfBoundsAgents: spatial.outOfBoundsAgents,
        conservationOk: conservation.ok,
        conservationViolationCount: conservation.violations.length,
        conservationViolations: conservation.violations.slice(0, 5),
        digest: sim.getStateDigest(),
      });
    }

    if (stopOnWinner && sim.winnerArmyId >= 0) {
      break;
    }
  }

  const wallMs = performance.now() - wallStart;
  const endMem = process.memoryUsage();
  if (endMem.rss > rssPeakBytes) rssPeakBytes = endMem.rss;

  const finalDigest = sim.getStateDigest();
  const finalStateHash = sim.getStateHash();
  const finalCounts = computeArmyCounts(sim);
  const ammoRemaining = sumAmmo(sim);
  const ammoSpent = Math.max(0, ammoInitial - ammoRemaining);

  const casualtiesByArmy: Record<number, number> = {};
  for (const [armyIdStr, initCount] of Object.entries(initialCounts.byArmy)) {
    const armyId = Number(armyIdStr);
    casualtiesByArmy[armyId] = initCount - (finalCounts.byArmy[armyId] ?? 0);
  }

  const combat: CombatOutcomeSummary = {
    initialByArmy: initialCounts.byArmy,
    aliveByArmy: finalCounts.byArmy,
    casualtiesByArmy,
    totalInitial: initialCounts.total,
    totalAlive: finalCounts.total,
    totalCasualties: initialCounts.total - finalCounts.total,
    ammoInitial,
    ammoRemaining,
    ammoSpent,
    ammoDrainRatio: ammoInitial > 0 ? Number((ammoSpent / ammoInitial).toFixed(4)) : 0,
    winnerArmyId: sim.winnerArmyId,
    completedBeforeCap: completionTick !== null,
    completionTick,
  };

  let restoreRoundtripMatch: boolean | null = null;
  if (opts.verifyRestoreRoundtrip) {
    const snap = sim.captureSnapshot();
    const beforeDigest = sim.getStateDigest();
    sim.step(FIXED_DT, false);
    sim.restoreSnapshot(snap);
    const afterDigest = sim.getStateDigest();
    restoreRoundtripMatch = beforeDigest === afterDigest;
  }

  let heapUsedAfterGcBytes: number | null = null;
  if (maybeGc()) {
    heapUsedAfterGcBytes = process.memoryUsage().heapUsed;
  }

  let determinismMatch: boolean | null = null;
  if (opts.verifyDeterminism) {
    const sim2 = createSim(opts.scenario, enableV4);
    const targetSampleSet = new Set(sampleTicks);
    let sampleIdx = 0;
    let ok = true;
    for (let t = 1; t <= completedTicks; t++) {
      sim2.step(FIXED_DT, false);
      if (targetSampleSet.has(t)) {
        const expected = periodicSamples[sampleIdx]?.digest;
        if (sim2.getStateDigest() !== expected) {
          ok = false;
        }
        sampleIdx++;
      }
    }
    if (sim2.getStateDigest() !== finalDigest || sim2.getStateHash() !== finalStateHash) {
      ok = false;
    }
    determinismMatch = ok;
  }

  return {
    label: opts.label,
    seed: opts.seed,
    seedTier: opts.seed <= D62_DEV_SEED_MAX ? 'dev' : 'sealed',
    scenarioId: opts.scenario.id,
    agentCount: sim.agentCount,
    formationCount: sim.formations.length,
    requestedTicks: opts.ticks,
    completedTicks,
    wallMs: Number(wallMs.toFixed(2)),
    msPerTick: Number((wallMs / Math.max(1, completedTicks)).toFixed(4)),
    v4MovementEnabled: enableV4,
    allFinite: allFiniteEver,
    outOfBoundsAgents: maxOobEver,
    conservationOk: allConservationOkEver,
    conservationViolationCount: maxConservationViolationCount,
    firstConservationViolations,
    finalDigest,
    finalStateHash,
    determinismChecked: Boolean(opts.verifyDeterminism),
    determinismMatch,
    restoreRoundtripChecked: Boolean(opts.verifyRestoreRoundtrip),
    restoreRoundtripMatch,
    latency: computeLatencyStats(tickDurations, completedTicks),
    memory: {
      gcExposed,
      heapUsedBeforeBytes: startMem.heapUsed,
      heapUsedMidBytes,
      heapUsedAfterBytes: endMem.heapUsed,
      heapUsedAfterGcBytes,
      heapDeltaBytes: endMem.heapUsed - startMem.heapUsed,
      heapDeltaAfterGcBytes:
        heapUsedAfterGcBytes !== null ? heapUsedAfterGcBytes - startMem.heapUsed : null,
      rssBeforeBytes: startMem.rss,
      rssAfterBytes: endMem.rss,
      rssPeakBytes,
      periodicSamples,
    },
    combat,
  };
}
