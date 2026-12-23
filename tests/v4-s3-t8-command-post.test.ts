import { describe, it, expect } from 'vitest';
import {
  contestedRidge,
  convoyLive150,
  supplyLines,
  type ArmyId,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  COMMAND_POST_LAYOUT_CONTRACTS,
  digestState,
  HELIUM_REAL_DEVICE_CHECKLIST,
  MAX_ROUTE_WAYPOINTS,
  type Report,
} from '@battlelab/simulation-core';
import { S3CommandPostAdapter } from '../apps/web/src/command/s3CommandPostAdapter.js';

// STRICT seed partition for Team 8: 100,000,000 - 100,999,999 ONLY
const DEV_SEED_150 = 100_000_101;
const DEV_SEED_300 = 100_000_202;
const DEV_SEED_V3 = 100_000_303;
const SEALED_SEED_150 = 100_850_101;

function createScenarioAtTick(seed: number, side: ArmyId, large = false, targetTick = 25) {
  const scenario = large ? supplyLines(seed) : convoyLive150(seed);
  const sim = new BattleSimulation(scenario, false);
  while (sim.tick < targetTick) sim.step();
  const s = sim.mission!.current;
  const friendly =
    sim.formations.find((f) => f.armyId === side && !!s.groups[f.index].field?.order.issuer) ??
    sim.formations.find((f) => f.armyId === side)!;
  const enemy = sim.formations.find((f) => f.armyId !== side)!;
  const sampleReport: Report = {
    tick: 5,
    received: 23,
    source: friendly.index,
    post: 0,
    army: side,
    x: 12,
    z: 6,
    front: { facing: 1, span: 6, x: 4, z: 9, engaged: true },
  };
  s.reports[side] = sampleReport;
  return { sim, s, friendly, enemy, sampleReport };
}

describe('V4 Build III · Team 8 — Playable Command Post Adapter (Helium)', () => {
  it('enforces strict army-only fog-of-war by default with zero hidden-enemy leakage', () => {
    const { sim, s, enemy, sampleReport } = createScenarioAtTick(DEV_SEED_150, 0, true, 25);
    const adapter = new S3CommandPostAdapter({ side: 0 });

    expect(adapter.viewMode).toBe('army-fog');
    expect(adapter.isObserverOptIn).toBe(false);

    const fogBefore = adapter.getSnapshot(sim);
    expect(fogBefore.summary.fogSafe).toBe(true);
    expect(fogBefore.observerEnemies).toBeNull();
    expect(fogBefore.friendlyUnits.every((u) => u.armyId === 0)).toBe(true);
    const fogDigestBefore = digestState(fogBefore);

    // Mutate hidden enemy state, rival report, pending future dispatch, and enemy zone count
    enemy.centroidX += 42;
    enemy.centroidZ -= 31;
    enemy.aliveCount = Math.max(1, enemy.aliveCount - 3);
    enemy.movement.goalX = -250;
    s.groups[enemy.index].goalX = -310;
    s.reports[enemy.armyId] = { ...sampleReport, source: enemy.index, army: enemy.armyId, x: -77, z: 88 };
    s.pendingReports[0] = { ...sampleReport, received: sim.tick + 5, x: 199, z: -155 };
    s.score.zones[0].inside[enemy.armyId] += 5;

    const fogAfter = adapter.getSnapshot(sim);
    expect(digestState(fogAfter)).toBe(fogDigestBefore);
    expect(fogAfter.observerEnemies).toBeNull();

    // Observer view requires explicit opt-in switch
    expect(adapter.setObserverOptIn(true)).toBe('observer');
    const observerSnap = adapter.getSnapshot(sim);
    expect(observerSnap.summary.fogSafe).toBe(false);
    expect(observerSnap.observerOptIn).toBe(true);
    expect(observerSnap.observerEnemies).not.toBeNull();
    expect(observerSnap.observerEnemies!.some((e) => e.index === enemy.index)).toBe(true);

    // Returning to fog mode restores strict null observerEnemies
    expect(adapter.setObserverOptIn(false)).toBe('army-fog');
    expect(adapter.getSnapshot(sim).observerEnemies).toBeNull();
  });

  it('attaches source, uncertainty, and age metadata to every reported contact', () => {
    const { sim, friendly } = createScenarioAtTick(DEV_SEED_150, 0, false, 25);
    const adapter = new S3CommandPostAdapter({ side: 0 });
    const snap = adapter.getSnapshot(sim);

    expect(snap.contacts.length).toBe(1);
    const c = snap.contacts[0];
    expect(c.sourceFormationIndex).toBe(friendly.index);
    expect(c.sourceName).toBe(friendly.name);
    expect(c.sourceChannel).toBe('army_report');
    expect(c.observedTick).toBe(5);
    expect(c.receivedTick).toBe(23);
    expect(c.ageTicks).toBe(20);
    expect(c.staleness).toBe('fresh');
    expect(c.uncertaintyRadiusM).toBeGreaterThan(0);
    expect(c.label).toContain(friendly.name);

    // Advance so contact ages
    for (let i = 0; i < 45; i++) sim.step();
    const aged = adapter.getSnapshot(sim);
    if (aged.contacts.length > 0) {
      expect(aged.contacts[0].ageTicks).toBeGreaterThan(c.ageTicks);
      expect(aged.contacts[0].uncertaintyRadiusM).toBeGreaterThan(c.uncertaintyRadiusM);
    }
  });

  it('supports phone-first route waypoints, delegation, safe focus, and concise receipts', () => {
    const { sim, friendly, enemy } = createScenarioAtTick(DEV_SEED_150, 0, false, 25);
    const adapter = new S3CommandPostAdapter({ side: 0 });

    // Focus refuses enemy group, accepts friendly group
    expect(adapter.focusGroup(sim, enemy.index)).toBeNull();
    expect(adapter.focusGroup(sim, friendly.index)).toBe(friendly.index);

    // Waypoint sanitization clamps out-of-bounds, drops NaN, caps at MAX_ROUTE_WAYPOINTS
    const rawPts = [
      { x: 99999, z: -99999 },
      { x: Number.NaN, z: 5 },
      ...Array.from({ length: MAX_ROUTE_WAYPOINTS + 3 }, (_, i) => ({ x: i * 2, z: i })),
    ];
    expect(adapter.drawWaypoints(sim, enemy.index, rawPts)).toBeNull();
    const route = adapter.drawWaypoints(sim, friendly.index, rawPts)!;
    expect(route.waypoints.length).toBe(MAX_ROUTE_WAYPOINTS);
    expect(route.clampedCount).toBeGreaterThanOrEqual(1);
    expect(route.droppedCount).toBeGreaterThanOrEqual(1);
    expect(route.totalDistanceM).toBeGreaterThan(0);

    // Delegation controls refuse enemy and persist for friendly
    expect(adapter.setDelegation(sim, enemy.index, 'delegated-flank')).toBe(false);
    expect(adapter.setDelegation(sim, friendly.index, 'delegated-flank')).toBe(true);
    expect(adapter.getDelegation(friendly.index)).toBe('delegated-flank');

    // Ordinary legal orders generate concise receipts
    const enemyReceipt = adapter.issueOrder(sim, enemy.index, 'hold');
    expect(enemyReceipt.status).toBe('rejected');
    const ownReceipt = adapter.issueOrder(sim, friendly.index, 'hold');
    expect(ownReceipt.status).toBe('queued');
    const lines = adapter.getConciseReceiptLines(5);
    expect(lines.length).toBe(2);
    expect(lines[1]).toContain(friendly.id);
    expect(lines[1]).toContain('hold');
  });

  it('provides Why timeline jump, ordinary legal override (no council injection), and branch comparison', () => {
    const { sim: baselineSim, friendly, enemy } = createScenarioAtTick(SEALED_SEED_150, 0, false, 25);
    const overrideSim = new BattleSimulation(convoyLive150(SEALED_SEED_150), false);
    const adapter = new S3CommandPostAdapter({ side: 0 });

    // Refuses enemy inspection
    expect(adapter.inspectWhy(baselineSim, enemy.index)).toBeNull();

    const why = adapter.inspectWhy(baselineSim, friendly.index)!;
    expect(why.lastAcceptedOrder.orderOrTask).toBeTruthy();
    expect(why.changedCircumstance.summary.length).toBeGreaterThan(0);
    expect(why.subordinateResponse.groupId).toBe(friendly.id);
    expect(why.checkpoint.fogSnapshot.summary.fogSafe).toBe(true);
    expect(why.checkpoint.fogSnapshot.observerEnemies).toBeNull();

    const cpDigest = why.checkpoint.snapshotDigest;

    // Advance baseline simulation
    for (let i = 0; i < 40; i++) baselineSim.step();

    // Verify jump-back restores bit-exact checkpoint state
    const jumpSim = new BattleSimulation(convoyLive150(SEALED_SEED_150), false);
    expect(adapter.jumpToWhyCheckpoint(jumpSim, why.checkpoint.id)).toBe(true);
    expect(digestState(jumpSim.captureSnapshot())).toBe(cpDigest);

    // Apply ordinary legal player override at checkpoint (no private council injection)
    const overrideResult = adapter.applyOverrideAtCheckpoint(
      overrideSim,
      why.checkpoint.id,
      friendly.index,
      'hold',
    )!;
    expect(overrideResult.accepted).toBe(true);
    expect(overrideResult.legalOrderOnly).toBe(true);
    expect(overrideResult.privateCouncilInjected).toBe(false);

    for (let i = 0; i < 40; i++) overrideSim.step();

    const comparison = adapter.compareBranches(
      baselineSim,
      overrideSim,
      why.checkpoint.id,
      'hold',
      overrideResult.accepted,
    )!;
    expect(comparison.ticksAfterCheckpoint).toBe(40);
    expect(comparison.legalOrderOnly).toBe(true);
    expect(comparison.overrideAccepted).toBe(true);
    expect(comparison.stateDiverged).toBe(true);
  });

  it('meets Worker/Resume JSON & structuredClone round-trip parity on 300-person supplyLines', () => {
    const { sim } = createScenarioAtTick(DEV_SEED_300, 0, true, 30);
    const totalAlive = sim.formations.reduce((sum, f) => sum + f.aliveCount, 0);
    expect(totalAlive).toBeGreaterThanOrEqual(250);

    const adapter = new S3CommandPostAdapter({ side: 0 });
    const { message, metrics } = adapter.exportWorkerPayload(sim);

    expect(metrics.roundTripDigestMatch).toBe(true);
    expect(metrics.jsonBytes).toBeGreaterThan(0);
    expect(metrics.jsonBytes).toBeLessThan(256 * 1024); // < 256 KB budget
    expect(metrics.structuredCloneMs).toBeLessThan(25);

    const resumed = adapter.importWorkerPayload(message);
    expect(resumed.summary.fogSafe).toBe(true);
    expect(resumed.observerEnemies).toBeNull();
    expect(digestState(resumed)).toBe(metrics.digest);
  });

  it('exposes 390px/1280px layout contracts and separates headless vs physical Helium checklist items', () => {
    const adapter = new S3CommandPostAdapter({ side: 0 });

    const phone = adapter.getLayoutContract(390);
    expect(phone).toEqual(COMMAND_POST_LAYOUT_CONTRACTS['phone-390']);
    expect(phone.minTapTargetPx).toBeGreaterThanOrEqual(44);
    expect(phone.panelMode).toBe('bottom-sheet');
    expect(phone.horizontalOverflowAllowed).toBe(false);
    expect(phone.observerSwitchDefault).toBe(false);

    const desktop = adapter.getLayoutContract(1280);
    expect(desktop).toEqual(COMMAND_POST_LAYOUT_CONTRACTS['desktop-1280']);
    expect(desktop.panelMode).toBe('side-dock');
    expect(desktop.observerSwitchExplicitOptIn).toBe(true);

    const checklist = adapter.getDeviceChecklist();
    expect(checklist).toBe(HELIUM_REAL_DEVICE_CHECKLIST);
    const headless = checklist.filter((i) => i.verificationMode === 'headless_verified');
    const physical = checklist.filter((i) => i.verificationMode === 'requires_physical_device');
    expect(headless.length).toBeGreaterThanOrEqual(5);
    expect(physical.length).toBeGreaterThanOrEqual(4);
  });

  it('preserves bit-exact save/resume and bit-exact V3 v3_contested_ridge determinism', () => {
    // 1. V4 save/resume parity
    const simA = new BattleSimulation(convoyLive150(DEV_SEED_150), false);
    for (let i = 0; i < 30; i++) simA.step();
    const snap = simA.captureSnapshot();
    for (let i = 0; i < 30; i++) simA.step();
    const digestA = digestState(simA.captureSnapshot());

    const simB = new BattleSimulation(convoyLive150(DEV_SEED_150), false);
    simB.restoreSnapshot(snap);
    for (let i = 0; i < 30; i++) simB.step();
    const digestB = digestState(simB.captureSnapshot());
    expect(digestB).toBe(digestA);

    // 2. V3 v3_contested_ridge bit-exact determinism
    const v3A = new BattleSimulation(contestedRidge(DEV_SEED_V3), false);
    const v3B = new BattleSimulation(contestedRidge(DEV_SEED_V3), false);
    for (let i = 0; i < 40; i++) {
      v3A.step();
      v3B.step();
    }
    expect(digestState(v3A.captureSnapshot())).toBe(digestState(v3B.captureSnapshot()));
  });
});
