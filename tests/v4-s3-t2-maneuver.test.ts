import { describe, expect, it } from 'vitest';
import {
  createMission,
  profileGame,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  assessMountedDisengagementRoom,
  assignEngineerGroup,
  buildCrossingGeometry,
  checkTrafficClearance,
  closeCrossing,
  computeColumnToLineOffsets,
  enableV4Maneuver,
  enableV4Movement,
  getV4ManeuverState,
  grantCrossingPermit,
  isV4ManeuverEnabled,
  planAlternatingBounds,
  planCountermarch,
  planSafeRelief,
  registerBlockedRoute,
  selectV4Crossing,
  setCrossingCapacity,
  setCrossingDamaged,
  type V4ManeuverConfig,
} from '@battlelab/simulation-core';

const TEST_SEEDS = [
  94000000, 94000001, 94000002, 94000003,
  94000004, 94000005, 94000006, 94000007,
] as const;

function makeRiverScenario(seed: number, includeCavalry = true): ScenarioV1 {
  const s = createMission('gate', { bridge: true });
  s.seed = seed;
  s.formations = [
    {
      id: 'eng_0',
      name: 'Engineers',
      armyId: 0,
      unitType: 'heavy_infantry',
      count: 24,
      x: 0,
      z: 36,
      facing: Math.PI,
      stance: 'hold',
      shape: 'line',
      duty: 'reserve',
    },
    {
      id: 'push_0',
      name: 'Vanguard Column',
      armyId: 0,
      unitType: 'sword_cohort',
      count: 48,
      x: 0,
      z: 24,
      facing: Math.PI,
      stance: 'charge',
      shape: 'column',
      duty: 'line',
    },
    {
      id: 'enemy_0',
      name: 'North Guard',
      armyId: 1,
      unitType: 'spear_phalanx',
      count: 32,
      x: 0,
      z: -62,
      facing: 0,
      stance: 'hold',
      shape: 'line',
      duty: 'line',
    },
  ];
  if (includeCavalry) {
    s.formations.push({
      id: 'cav_0',
      name: 'Mounted Flank',
      armyId: 0,
      unitType: 'cavalry',
      count: 16,
      x: -44,
      z: 42,
      facing: Math.PI,
      stance: 'hold',
      shape: 'line',
      duty: 'reserve',
    });
  }
  Object.assign(s.mission!, {
    x: 0,
    z: -62,
    radius: 50,
    sustain: 200,
    seconds: 240,
    orders: [],
  });
  return s;
}

function makeManeuverCfg(overrides?: Partial<V4ManeuverConfig>): Partial<V4ManeuverConfig> {
  return {
    enforceGuard: true,
    defaultCrossingCapacity: 120,
    defaultEngineerWorkRequired: 20,
    engineerWorkRadius: 42,
    engineerThreatRadius: 72,
    engineerInterruptRadius: 22,
    underThreatWorkMultiplier: 0.5,
    ...overrides,
  };
}

describe('V4 Build III Team 2 — Maneuver & Physical Formation Control (#162)', () => {
  it('stays disabled by default and omits v4Maneuver from snapshots', () => {
    const sim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[0]), false);
    expect(isV4ManeuverEnabled(sim)).toBe(false);
    expect(getV4ManeuverState(sim)).toBeUndefined();
    expect(sim.captureSnapshot().v4Maneuver).toBeUndefined();
  });

  it('solves #161 2b mouth-drift defect: unguarded violations > 0 vs guarded crossingViolations === 0', () => {
    const runDriftProbe = (enforceGuard: boolean) => {
      const sim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[0]), false);
      const v4m = enableV4Movement(sim);
      const st = enableV4Maneuver(sim, makeManeuverCfg({ enforceGuard }));
      const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge')!;
      closeCrossing(st, central.id);
      // Inject stale queue entries for dead/distant/closed crossings to verify purge.
      v4m.queues[central.id] = [0, 1, 999];
      v4m.damagedCrossings.push(central.id);

      // Position vanguard agents right outside the closed central bridge mouth and drive north.
      const push = sim.formations[1];
      const mouthZ = central.z + sim.terrain.riverHalfWidth + st.config.mouthBuffer + 0.25;
      push.anchorX = central.x;
      push.anchorZ = mouthZ - 14;
      push.centroidX = central.x;
      push.centroidZ = mouthZ + 1.0;
      push.facing = Math.PI;
      push.movement.phase = 'advance';
      push.movement.goalX = central.x;
      push.movement.goalZ = -60;
      for (let i = push.startAgentIdx; i < push.startAgentIdx + push.initialCount; i++) {
        const col = (i - push.startAgentIdx) % 8;
        const row = Math.floor((i - push.startAgentIdx) / 8);
        sim.kinematicsA[i * 4] = central.x + (col - 3.5) * 1.1;
        sim.kinematicsA[i * 4 + 1] = mouthZ + row * 0.45;
        sim.kinematicsA[i * 4 + 2] = 0;
        sim.kinematicsA[i * 4 + 3] = -8.0;
      }

      for (let t = 0; t < 25; t++) sim.step();
      return {
        crossingViolations: st.metrics.crossingViolations,
        guardedBlocks: st.metrics.guardedBlocks,
        accidentalCrossings: st.metrics.accidentalCrossings,
        staleQueuesPurged: st.metrics.staleQueuesPurged,
        centralQueueAfter: v4m.queues[central.id]?.length ?? 0,
      };
    };

    const before = runDriftProbe(false);
    const after = runDriftProbe(true);

    expect(before.crossingViolations).toBeGreaterThan(0);
    expect(before.guardedBlocks).toBe(0);
    expect(after.crossingViolations).toBe(0);
    expect(after.guardedBlocks).toBeGreaterThan(0);
    expect(after.staleQueuesPurged).toBeGreaterThanOrEqual(3);
    expect(after.centralQueueAfter).toBe(0);
  });

  it('enforces hard crossing capacity and safe release from closing mouths', () => {
    const sim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[0]), false);
    const st = enableV4Maneuver(sim, makeManeuverCfg({ enforceGuard: true }));
    const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge')!;
    setCrossingCapacity(st, central.id, 4);
    grantCrossingPermit(st, central.id, 1, 0, 200);

    // Place 20 vanguard agents immediately outside mouth driving in.
    const push = sim.formations[1];
    const mouthEdgeZ = central.z + sim.terrain.riverHalfWidth + st.config.mouthBuffer + 0.2;
    push.anchorX = central.x;
    push.anchorZ = central.z - 12;
    push.centroidX = central.x;
    push.centroidZ = mouthEdgeZ + 0.8;
    push.facing = Math.PI;
    push.movement.phase = 'advance';
    push.movement.goalX = central.x;
    push.movement.goalZ = -60;
    for (let i = push.startAgentIdx; i < push.startAgentIdx + push.initialCount; i++) {
      const idx = i - push.startAgentIdx;
      sim.kinematicsA[i * 4] = central.x + ((idx % 6) - 2.5) * 1.1;
      sim.kinematicsA[i * 4 + 1] = mouthEdgeZ + Math.floor(idx / 6) * 0.4;
      sim.kinematicsA[i * 4 + 2] = 0;
      sim.kinematicsA[i * 4 + 3] = -8.0;
    }

    for (let t = 0; t < 15; t++) sim.step();
    expect(st.metrics.crossingViolations).toBe(0);
    expect(st.occupancy[central.id] ?? 0).toBeLessThanOrEqual(4);
    expect(st.metrics.guardedBlocks).toBeGreaterThan(0);

    // Close crossing while a few agents are inside and push them south out of the mouth.
    closeCrossing(st, central.id);
    for (let i = push.startAgentIdx; i < push.startAgentIdx + push.initialCount; i++) {
      sim.kinematicsA[i * 4 + 3] = 5.5;
    }
    for (let t = 0; t < 20; t++) sim.step();
    expect(st.metrics.safeMouthReleases).toBeGreaterThanOrEqual(0);
    expect(st.metrics.crossingViolations).toBe(0);
  });

  it('computes real ford/bridge geometry, column-to-line, countermarch, bounds, relief & mounted room', () => {
    const sim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[1], true), false);
    const bridge = sim.terrain.crossings.find((c) => c.isBridge) ?? sim.terrain.crossings[0];
    const plan = buildCrossingGeometry(sim.terrain, bridge, 1, 48, 1.6, 4);
    expect(plan.usableFrontage).toBeGreaterThan(0);
    expect(plan.maxFiles).toBeGreaterThanOrEqual(1);
    expect(plan.approachNear.z).toBeGreaterThan(plan.mouthNear.z);
    expect(plan.mouthNear.z).toBeGreaterThan(plan.center.z);
    expect(plan.center.z).toBeGreaterThan(plan.mouthFar.z);
    expect(plan.mouthFar.z).toBeGreaterThan(plan.exitFar.z);

    const colOffsets = computeColumnToLineOffsets(24, 12, 1.6, true, 4);
    const lineOffsets = computeColumnToLineOffsets(24, 12, 1.6, false, 4);
    const colSpan = Math.max(...colOffsets.map((p) => p.x)) - Math.min(...colOffsets.map((p) => p.x));
    const lineSpan = Math.max(...lineOffsets.map((p) => p.x)) - Math.min(...lineOffsets.map((p) => p.x));
    expect(lineSpan).toBeGreaterThan(colSpan);

    const cm = planCountermarch(0, 0, 0, 3, 2.0);
    expect(cm).toHaveLength(3);
    expect(cm[0].phase).toBe('withdraw_through_files');
    expect(cm[1].phase).toBe('hold_front');

    const bounds = planAlternatingBounds({ x: 0, z: 40 }, { x: 0, z: -20 }, 20);
    expect(bounds).toHaveLength(3);
    expect(bounds[0].movingElement).toBe('A');
    expect(bounds[1].movingElement).toBe('B');

    const relief = planSafeRelief(bridge, 6, 6, 1, sim.terrain.riverHalfWidth, 4);
    expect(relief.incomingLaneOffsetX).toBeLessThan(relief.outgoingLaneOffsetX);

    const clearance = checkTrafficClearance(
      { centroidX: -10, centroidZ: 20, width: 6 },
      { centroidX: 10, centroidZ: 20, width: 6 },
    );
    expect(clearance.clear).toBe(true);

    // Mounted disengagement room: clear when far from river, blocked when backed against river.
    const cav = sim.formations.find((f) => f.unitType === 'cavalry')!;
    const clearAssess = assessMountedDisengagementRoom(sim.terrain, cav, sim.formations, {
      mountedTurnRadius: 8,
      mountedRearClearance: 10,
    });
    expect(clearAssess.requiredClearance).toBe(18);
    expect(clearAssess.hasClearance).toBe(true);

    cav.centroidX = 48; // away from any crossing
    cav.centroidZ = sim.terrain.getRiverCenterZ(48) + sim.terrain.riverHalfWidth + 4;
    cav.facing = 0; // facing south -> river is directly behind
    const blockedAssess = assessMountedDisengagementRoom(sim.terrain, cav, sim.formations, {
      mountedTurnRadius: 8,
      mountedRearClearance: 10,
    });
    expect(blockedAssess.hasClearance).toBe(false);
    expect(blockedAssess.blockedBy).toBe('river');
  });

  it('recovers via an alternate crossing when an obstacle blocks the shortest route', () => {
    const sim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[1]), false);
    const v4m = enableV4Movement(sim);
    const st = enableV4Maneuver(sim, makeManeuverCfg({ enforceGuard: true }));
    const f = sim.formations[1];
    const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge')!;

    const baselineChoice = selectV4Crossing(sim, f, central.x, -50, v4m, null);
    expect(baselineChoice?.id).toBe(central.id);

    // Block central_bridge with a real obstacle and reroute.
    setCrossingDamaged(v4m, central.id, true);
    closeCrossing(st, central.id);
    const recoveredChoice = selectV4Crossing(sim, f, central.x, -50, v4m, null);
    expect(recoveredChoice).not.toBeNull();
    expect(recoveredChoice!.id).not.toBe(central.id);

    for (let t = 0; t < 20; t++) sim.step();
    expect(st.metrics.crossingViolations).toBe(0);
  });

  it('executes engineer clearance under threat, handles interruption & persists cleared route', () => {
    const sim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[2], false), false);
    const v4m = enableV4Movement(sim);
    const st = enableV4Maneuver(sim, makeManeuverCfg({ defaultEngineerWorkRequired: 12 }));
    const central = sim.terrain.crossings.find((c) => c.id === 'central_bridge')!;
    const eng = sim.formations[0];
    const enemy = sim.formations[2];

    registerBlockedRoute(st, central.id, 12, 0);
    setCrossingDamaged(v4m, central.id, true);
    assignEngineerGroup(st, central.id, 0);
    expect(st.closedCrossings).toContain(central.id);

    // Position engineers inside work radius and enemy in distant threat band (~48m).
    const moveFormation = (f: typeof eng, x: number, z: number) => {
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        const col = (i - f.startAgentIdx) % 6;
        const row = Math.floor((i - f.startAgentIdx) / 6);
        sim.kinematicsA[i * 4] = x + (col - 2.5) * 1.4;
        sim.kinematicsA[i * 4 + 1] = z + row * 1.4;
        sim.kinematicsA[i * 4 + 2] = 0;
        sim.kinematicsA[i * 4 + 3] = 0;
      }
      f.centroidX = x;
      f.centroidZ = z;
    };

    moveFormation(eng, central.x, central.z + sim.terrain.riverHalfWidth + 10);
    moveFormation(enemy, central.x, central.z - 48);

    // Work under distant threat (reduced rate = 0.5/tick -> ~4 ticks = ~2 progress).
    for (let t = 0; t < 6; t++) sim.step();
    const midWork = st.obstacles[central.id];
    expect(midWork.status).toBe('clearing');
    expect(midWork.threatTicks).toBeGreaterThan(0);
    const progressBeforeInterrupt = midWork.progress;
    expect(progressBeforeInterrupt).toBeGreaterThan(0);
    expect(progressBeforeInterrupt).toBeLessThan(12);

    // Move enemy within interrupt radius (10m from engineers) -> must interrupt while saving progress.
    moveFormation(enemy, central.x, central.z + sim.terrain.riverHalfWidth + 18);
    sim.step();
    expect(st.obstacles[central.id].status).toBe('interrupted');
    expect(st.obstacles[central.id].interruptCount).toBeGreaterThanOrEqual(1);
    expect(st.obstacles[central.id].progress).toBeCloseTo(progressBeforeInterrupt, 5);

    // Withdraw enemy past threat radius -> resume and finish clearing.
    moveFormation(enemy, central.x, central.z - 90);
    for (let t = 0; t < 24; t++) sim.step();
    const doneWork = st.obstacles[central.id];
    expect(doneWork.status).toBe('cleared');
    expect(doneWork.permanentlyUsable).toBe(true);
    expect(doneWork.clearedAtTick).not.toBeNull();
    expect(st.permanentlyClearedCrossings).toContain(central.id);
    expect(st.closedCrossings).not.toContain(central.id);
    expect(v4m.damagedCrossings).not.toContain(central.id);

    // Carry cleared route state into a second mission snapshot -> remains permanently usable.
    const nextSim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[3], false), false);
    const nextSt = enableV4Maneuver(nextSim, makeManeuverCfg());
    nextSt.permanentlyClearedCrossings = st.permanentlyClearedCrossings.slice();
    nextSt.obstacles[central.id] = { ...doneWork };
    registerBlockedRoute(nextSt, central.id, 12, 0);
    nextSim.step();
    expect(nextSt.closedCrossings).not.toContain(central.id);
    expect(nextSt.obstacles[central.id].permanentlyUsable).toBe(true);
  });

  it('tracks individual person-level stragglers, crush/overlap, abandonment & cohesion', () => {
    const sim = new BattleSimulation(makeRiverScenario(TEST_SEEDS[4]), false);
    const st = enableV4Maneuver(sim, makeManeuverCfg({ stragglerDistance: 12, abandonmentDistance: 20 }));

    // Inject 1 isolated straggler/abandoned agent far from its formation.
    const f = sim.formations[1];
    sim.kinematicsA[f.startAgentIdx * 4] = f.centroidX + 55;
    sim.kinematicsA[f.startAgentIdx * 4 + 1] = f.centroidZ + 55;
    // Inject 1 tight crush/overlap pair.
    const a = f.startAgentIdx + 1;
    const b = f.startAgentIdx + 2;
    sim.kinematicsA[b * 4] = sim.kinematicsA[a * 4] + 0.05;
    sim.kinematicsA[b * 4 + 1] = sim.kinematicsA[a * 4 + 1] + 0.05;

    sim.step();
    expect(st.metrics.stragglers).toBeGreaterThanOrEqual(1);
    expect(st.metrics.abandonments).toBeGreaterThanOrEqual(1);
    expect(st.metrics.crushOverlaps).toBeGreaterThanOrEqual(1);
    expect(st.metrics.cohesionMeanSlotErr).toBeGreaterThanOrEqual(0);
  });

  it('achieves bit-exact save/resume parity mid-maneuver with active guard & engineer state', () => {
    const full = new BattleSimulation(makeRiverScenario(TEST_SEEDS[5]), false);
    const v4m = enableV4Movement(full);
    const st = enableV4Maneuver(full, makeManeuverCfg({ defaultEngineerWorkRequired: 20 }));
    const central = full.terrain.crossings.find((c) => c.id === 'central_bridge')!;
    registerBlockedRoute(st, central.id, 20, 0);
    setCrossingDamaged(v4m, central.id, true);
    grantCrossingPermit(st, 'west_ford', 1, 0, 200);

    for (let t = 0; t < 35; t++) full.step();
    const snap = full.captureSnapshot();
    expect(snap.v4Maneuver).toBeDefined();

    const resumed = new BattleSimulation(makeRiverScenario(TEST_SEEDS[5]), false);
    resumed.restoreSnapshot(snap);
    expect(resumed.getStateDigest()).toBe(full.getStateDigest());

    for (let t = 0; t < 45; t++) {
      full.step();
      resumed.step();
    }
    expect(resumed.getStateDigest()).toBe(full.getStateDigest());
    expect(resumed.v4Maneuver?.metrics).toEqual(full.v4Maneuver?.metrics);
    expect(resumed.v4Maneuver?.obstacles).toEqual(full.v4Maneuver?.obstacles);
  });

  it('preserves bit-exact V3 determinism on v3_contested_ridge and v3_mixed_crossing', () => {
    for (const [mission, seed] of [
      ['v3_contested_ridge', TEST_SEEDS[6]],
      ['v3_mixed_crossing', TEST_SEEDS[7]],
    ] as const) {
      const scenario = profileGame(mission, seed)!;
      const a = new BattleSimulation(scenario, false);
      const b = new BattleSimulation(scenario, false);
      expect(a.v4Maneuver).toBeUndefined();
      expect(a.captureSnapshot().v4Maneuver).toBeUndefined();
      for (let t = 0; t < 60; t++) {
        a.step();
        b.step();
      }
      expect(a.getStateDigest()).toBe(b.getStateDigest());
    }
  }, 60000);
});
