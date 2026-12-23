import { pathToFileURL } from 'node:url';
import { createMission, validateScenario } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  enableV4Movement,
  isV4MovementEnabled,
  type V4MovementConfig,
} from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';

const SEEDS = [70500000, 70500001, 70500002, 70500003];
const TICKS = 600;

/**
 * Explicit opt-in V4 movement tuning for heavy 1,500 vs 1,500 multi-crossing stress.
 * ZERO ambient process.env flags.
 */
export const STRESS_V4_CONFIG: Partial<V4MovementConfig> = {
  congestionWeight: 1.35,
  occupiedLaneWeight: 1.25,
  contestedThreatWeight: 1.5,
  shallowWaterWeight: 0.4,
  crossingCommitTicks: 120,
  maxYieldTicks: 120,
  silentStallTicks: 75,
  bridgeTrafficEnabled: true,
};

/**
 * Build a valid 1,500 vs 1,500 opposed mixed-army river-crossing scenario.
 * Army 0 (south, 1,500 total across 12 mixed formations) advances north.
 * Army 1 (north, 1,500 total across 12 mixed formations) defends & counter-presses south.
 */
export function make1500v1500Scenario(seed: number) {
  const s = createMission('gate', { bridge: true });
  s.seed = seed;

  const army0Layout: Array<{ x: number; z: number; duty: 'line' | 'relief' | 'reserve' }> = [
    // Front echelon near central_bridge (x=0) with slight lateral offset
    { x: -34, z: 58, duty: 'line' },
    { x: 0, z: 52, duty: 'line' },
    { x: 34, z: 58, duty: 'line' },
    { x: -68, z: 66, duty: 'line' },
    { x: 68, z: 66, duty: 'line' },
    { x: -20, z: 86, duty: 'reserve' },
    // Second echelon queued directly behind central_bridge
    { x: 18, z: 86, duty: 'relief' },
    { x: -52, z: 98, duty: 'relief' },
    { x: 52, z: 98, duty: 'relief' },
    { x: 0, z: 112, duty: 'reserve' },
    { x: -92, z: 108, duty: 'relief' },
    { x: 92, z: 108, duty: 'relief' },
  ];

  const army1Layout: Array<{ x: number; z: number; duty: 'line' | 'relief' | 'reserve' }> = [
    { x: -32, z: -68, duty: 'line' },
    { x: 0, z: -62, duty: 'line' },
    { x: 32, z: -68, duty: 'line' },
    { x: -72, z: -76, duty: 'line' },
    { x: 72, z: -76, duty: 'line' },
    { x: -22, z: -96, duty: 'reserve' },
    { x: 22, z: -96, duty: 'relief' },
    { x: -56, z: -108, duty: 'relief' },
    { x: 56, z: -108, duty: 'relief' },
    { x: 0, z: -120, duty: 'reserve' },
    { x: -96, z: -116, duty: 'relief' },
    { x: 96, z: -116, duty: 'relief' },
  ];

  const a0 = s.formations.filter((f) => f.armyId === 0);
  const a1 = s.formations.filter((f) => f.armyId === 1);
  for (let i = 0; i < 12; i++) {
    Object.assign(a0[i], {
      count: 125,
      x: army0Layout[i].x,
      z: army0Layout[i].z,
      duty: army0Layout[i].duty,
      shape: a0[i].unitType === 'archers' ? 'line' : 'column',
    });
    Object.assign(a1[i], {
      count: 125,
      x: army1Layout[i].x,
      z: army1Layout[i].z,
      duty: army1Layout[i].duty,
      shape: a1[i].unitType === 'archers' ? 'line' : 'column',
    });
  }

  Object.assign(s.mission!, {
    x: 0,
    z: -112,
    radius: 66,
    sustain: 400,
    seconds: 480,
    orders: [],
  });

  const check = validateScenario(s);
  if (!check.ok) {
    throw new Error('Invalid 1500v1500 scenario: ' + check.errors.join('; '));
  }
  return s;
}

export interface RouteChangeEvent {
  tick: number;
  formationIdx: number;
  formationId: string;
  armyId: number;
  unitType: string;
  oldCrossing: string;
  newCrossing: string;
  oldCrossingQueueDepth: number;
  newCrossingQueueDepth: number;
}

export interface StressRunResult {
  seed: number;
  mode: 'baseline' | 'v4';
  ticksRun: number;
  army0Total: number;
  army1Total: number;
  bridgeJamTicks: number;
  maxCentralBridgeQueue: number;
  maxAnyCrossingQueue: number;
  timeToClearTicks: number | null;
  arrivalsNorth: number;
  individualsNorth: number;
  initialRoutes: number;
  waitingOrBlockedTicks: number;
  invalidSteps: number;
  deepWaterSteps: number;
  teleportSteps: number;
  routeChanges: RouteChangeEvent[];
  digest: string;
  elapsedMs: number;
  v4Metrics?: Record<string, number>;
}

function nearestCrossingId(sim: BattleSimulation, x: number): string {
  let best = sim.terrain.crossings[0];
  let bestD = Math.abs(x - best.x);
  for (const c of sim.terrain.crossings) {
    const d = Math.abs(x - c.x);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best.id;
}

function crossingQueueDepth(sim: BattleSimulation, crossingId: string): number {
  const c = sim.terrain.crossings.find((x) => x.id === crossingId);
  if (!c) return 0;
  let count = 0;
  const rZ = sim.terrain.riverHalfWidth + 28;
  const rX = Math.max(c.width * 0.85, 16);
  for (const f of sim.formations) {
    if (!f.aliveCount) continue;
    if (Math.abs(f.centroidX - c.x) <= rX && Math.abs(f.centroidZ - c.z) <= rZ) count++;
  }
  return count;
}

export function runStressOne(seed: number, enableV4: boolean, ticks = TICKS): StressRunResult {
  const t0 = Date.now();
  const s = make1500v1500Scenario(seed);
  const sim = new BattleSimulation(s, false);
  if (enableV4) enableV4Movement(sim, STRESS_V4_CONFIG);

  const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge') ?? sim.terrain.crossings[0];
  const lastCrossing = new Map<number, string>();
  const routeChanges: RouteChangeEvent[] = [];
  const arrived = new Set<number>();
  const crossed = new Set<number>();

  let bridgeJamTicks = 0;
  let maxCentralBridgeQueue = 0;
  let maxAnyCrossingQueue = 0;
  let waitingOrBlockedTicks = 0;
  let invalidSteps = 0;
  let deepWaterSteps = 0;
  let teleportSteps = 0;
  let sawJam = false;
  let timeToClearTicks: number | null = null;

  const a = sim.kinematicsA;
  const t = sim.terrain;

  for (let tick = 0; tick < ticks && sim.winnerArmyId < 0; tick++) {
    sim.step();

    // Measure objective crossing queue depths (identical formula for baseline & V4).
    const cDepth = crossingQueueDepth(sim, central.id);
    if (cDepth > maxCentralBridgeQueue) maxCentralBridgeQueue = cDepth;
    if (cDepth >= 2) {
      bridgeJamTicks++;
      sawJam = true;
    } else if (sawJam && timeToClearTicks === null && cDepth <= 1) {
      timeToClearTicks = sim.tick;
    }

    for (const c of t.crossings) {
      const q = crossingQueueDepth(sim, c.id);
      if (q > maxAnyCrossingQueue) maxAnyCrossingQueue = q;
    }

    // Track per-formation route changes, arrivals, waits, and invalid steps.
    for (const f of sim.formations) {
      if (!f.aliveCount) continue;

      if (f.armyId === 0 && f.centroidZ < -45) arrived.add(f.index);
      if (f.movement.phase === 'waiting' || f.movement.phase === 'blocked') {
        waitingOrBlockedTicks++;
      }

      const curCrossing = enableV4
        ? sim.v4Movement?.crossings[f.index]?.crossingId
        : f.movement.gateSide
          ? nearestCrossingId(sim, f.movement.gateX)
          : undefined;

      const prevCrossing = lastCrossing.get(f.index);
      if (prevCrossing && curCrossing && prevCrossing !== curCrossing && f.armyId === 0) {
        const oldQ = crossingQueueDepth(sim, prevCrossing);
        const newQ = crossingQueueDepth(sim, curCrossing);
        routeChanges.push({
          tick: sim.tick,
          formationIdx: f.index,
          formationId: f.id,
          armyId: f.armyId,
          unitType: f.unitType ?? 'unknown',
          oldCrossing: prevCrossing,
          newCrossing: curCrossing,
          oldCrossingQueueDepth: oldQ,
          newCrossingQueueDepth: newQ,
        });
      }
      if (curCrossing && f.armyId === 0) lastCrossing.set(f.index, curCrossing);

      for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j++) {
        const x = a[4 * j];
        const z = a[4 * j + 1];
        if (f.armyId === 0 && z < -45 && unpackLifecycle(sim.identityPacked[j]) <= LifecycleState.ROUTING)
          crossed.add(j);
        if (t.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER) {
          deepWaterSteps++;
          invalidSteps++;
        }
        const stepDist = Math.hypot(x - sim.prevPose[4 * j], z - sim.prevPose[4 * j + 1]);
        if (stepDist > 1.0) {
          teleportSteps++;
          invalidSteps++;
        }
      }
    }
  }

  return {
    seed,
    mode: enableV4 ? 'v4' : 'baseline',
    ticksRun: sim.tick,
    army0Total: s.formations.filter((f) => f.armyId === 0).reduce((acc, f) => acc + f.count, 0),
    army1Total: s.formations.filter((f) => f.armyId === 1).reduce((acc, f) => acc + f.count, 0),
    bridgeJamTicks,
    maxCentralBridgeQueue,
    maxAnyCrossingQueue,
    timeToClearTicks,
    arrivalsNorth: arrived.size,
    individualsNorth: crossed.size,
    initialRoutes: lastCrossing.size,
    waitingOrBlockedTicks,
    invalidSteps,
    deepWaterSteps,
    teleportSteps,
    routeChanges,
    digest: sim.getStateDigest(),
    elapsedMs: Date.now() - t0,
    ...(enableV4 && sim.v4Movement ? { v4Metrics: { ...sim.v4Movement.metrics } } : {}),
  };
}

export function runLockImmunityCheck(seed: number) {
  const s = make1500v1500Scenario(seed);
  const sim = new BattleSimulation(s, false);
  const v4 = enableV4Movement(sim, STRESS_V4_CONFIG);
  const ms = sim.mission!.current;
  const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge')!;

  // Pick Army 0 front formation right at central_bridge
  const target = sim.formations.find((f) => f.armyId === 0 && Math.abs(f.centroidX) < 10)!;
  const g = ms.groups[target.index];
  target.centroidX = central.x;
  target.centroidZ = central.z + 32;
  target.movement.gateX = central.x;
  v4.crossings[String(target.index)] = {
    crossingId: central.id,
    committedUntil: sim.tick + 120,
    lastPhase: target.movement.phase,
    oscillations: 0,
    lastTransitionTick: sim.tick,
  };

  // LOCK the formation on the central bridge using real MissionGroup string lock.
  g.lock = 'hold';
  g.intent = 'hold';
  // Stage 5 real Army 0 formations in the central_bridge approach zone so stepBridgeTraffic
  // sees genuine persistent queue congestion (not just a synthetic queue overwritten on tick 1).
  const blockers = sim.formations.filter((f) => f.index !== target.index && f.armyId === 0).slice(0, 5);
  blockers.forEach((b, idx) => {
    b.centroidX = central.x + (idx % 2 === 0 ? -4 : 4);
    b.centroidZ = central.z + 18 + idx * 5;
    b.movement.gateX = central.x;
    b.movement.gateSide = 1;
  });

  const lockedCrossingBefore = v4.crossings[String(target.index)].crossingId;
  for (let i = 0; i < 40; i++) sim.step();
  const lockedCrossingAfter = v4.crossings[String(target.index)]?.crossingId;
  const stayedLocked = lockedCrossingBefore === lockedCrossingAfter && g.lock === 'hold';

  // RELEASE the lock & expire commitment window so next congestion check re-evaluates.
  g.lock = null;
  g.intent = 'join';
  v4.crossings[String(target.index)].committedUntil = sim.tick;
  // Keep blockers positioned on the central bridge approach to model an active jam at release time.
  blockers.forEach((b, idx) => {
    b.centroidX = central.x + (idx % 2 === 0 ? -4 : 4);
    b.centroidZ = central.z + 18 + idx * 5;
  });
  for (let i = 0; i < 20; i++) sim.step();
  const releasedCrossingAfter = v4.crossings[String(target.index)]?.crossingId;
  const reroutedAfterRelease = Boolean(releasedCrossingAfter && releasedCrossingAfter !== central.id);

  return {
    seed,
    formationId: target.id,
    formationIdx: target.index,
    lockedCrossingBefore,
    lockedCrossingAfter,
    stayedLocked,
    releasedCrossingAfter,
    reroutedAfterRelease,
  };
}

export function runSaveResumeCheck(seed: number) {
  const s = make1500v1500Scenario(seed);
  const full = new BattleSimulation(s, false);
  enableV4Movement(full, STRESS_V4_CONFIG);
  for (let i = 0; i < 120; i++) full.step();
  const midTick = full.tick;
  const snap = full.captureSnapshot();

  const resumed = new BattleSimulation(s, false);
  resumed.restoreSnapshot(snap);
  const midMatch = full.getStateDigest() === resumed.getStateDigest();

  for (let i = 0; i < 80; i++) {
    full.step();
    resumed.step();
  }
  const endTick = full.tick;
  const fullDigest = full.getStateDigest();
  const resumedDigest = resumed.getStateDigest();

  return {
    seed,
    midTick,
    endTick,
    midMatch,
    fullDigest,
    resumedDigest,
    bitExactMatch: fullDigest === resumedDigest,
  };
}

export function runV3PreservationCheck(seed: number) {
  const s = make1500v1500Scenario(seed);
  const a = new BattleSimulation(s, false);
  const b = new BattleSimulation(s, false);
  const disabled = !isV4MovementEnabled(a) && a.v4Movement === undefined;
  for (let i = 0; i < 80; i++) {
    a.step();
    b.step();
  }
  return {
    seed,
    disabledByDefault: disabled,
    digestA: a.getStateDigest(),
    digestB: b.getStateDigest(),
    bitExactMatch: a.getStateDigest() === b.getStateDigest(),
    snapshotHasV4: a.captureSnapshot().v4Movement !== undefined,
  };
}

// Run when invoked directly via tsx
const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  const baseline: StressRunResult[] = [];
  const v4: StressRunResult[] = [];

  for (const seed of SEEDS) {
    console.error(`Running seed ${seed} (baseline)...`);
    baseline.push(runStressOne(seed, false));
    console.error(`Running seed ${seed} (v4)...`);
    v4.push(runStressOne(seed, true));
  }

  console.error('Running lock/release immunity check...');
  const lockImmunity = runLockImmunityCheck(70500000);

  console.error('Running save/resume parity check mid-jam...');
  const saveResume = runSaveResumeCheck(70500001);

  console.error('Running V3 preservation check...');
  const v3Preservation = runV3PreservationCheck(70500000);

  const summary = {
    seedPartition: '70500000-70999999',
    seedsTested: SEEDS,
    ticksPerRun: TICKS,
    config: STRESS_V4_CONFIG,
    baseline,
    v4,
    lockImmunity,
    saveResume,
    v3Preservation,
  };

  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  console.error('\n=== SUMMARY ===');
  for (let i = 0; i < SEEDS.length; i++) {
    const b = baseline[i];
    const v = v4[i];
    console.error(
      `Seed ${b.seed}: jamTicks ${b.bridgeJamTicks}->${v.bridgeJamTicks}, ` +
        `maxQ ${b.maxCentralBridgeQueue}->${v.maxCentralBridgeQueue}, ` +
        `clearTick ${b.timeToClearTicks ?? 'never'}->${v.timeToClearTicks ?? 'never'}, ` +
        `arrivals ${b.arrivalsNorth}->${v.arrivalsNorth}, ` +
        `invalid ${b.invalidSteps}->${v.invalidSteps}, ` +
        `routeChanges ${b.routeChanges.length}->${v.routeChanges.length}`,
    );
  }
  console.error('Lock immunity:', lockImmunity);
  console.error('Save/resume:', saveResume);
  console.error('V3 preservation:', v3Preservation);
}
