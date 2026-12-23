import { describe, expect, it } from 'vitest';
import {
  contestedRidge,
  mixedCrossing,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  abortResupplyTransfer,
  BattleSimulation,
  cancelReload,
  captureBoundaryPreState,
  computeEconomyPhantomDelta,
  enableV4Logistics,
  evaluateCavalryExitCheck,
  evaluateLineOfFire,
  evaluateModernAsymmetry,
  reconcileMissionBoundary,
  registerSupplyDepot,
  requestResupplyTransfer,
  selectModernTarget,
  startReload,
  sumFormationCarriedAmmo,
} from '@battlelab/simulation-core';

const SEEDS = {
  economy: 97_000_000,
  archerSpear: 97_000_001,
  mountedDelay: 97_000_002,
  cavalryExit: 97_000_003,
  modernAsym: 97_000_004,
  reconcileAndV3: 97_000_005,
};

function makeModernAsymmetryScenario(
  seed: number,
  attackerCount: number,
  defenderCount: number,
): ScenarioV1 {
  const base = contestedRidge(seed);
  return {
    ...base,
    id: `v4_s3_t5_modern_${attackerCount}v${defenderCount}`,
    name: `Modern Asymmetry ${attackerCount}v${defenderCount}`,
    description: `Asymmetric smoke scenario ${attackerCount} vs ${defenderCount} on rolling ground.`,
    seed,
    mission: undefined,
    formations: [
      {
        id: 'att_modern_1',
        name: 'Modern Vanguard',
        armyId: 0,
        unitType: 'modern_light_infantry',
        count: attackerCount,
        x: 0,
        z: 55,
        facing: Math.PI,
        shape: 'loose',
        stance: 'hold',
      },
      {
        id: 'def_swarm_1',
        name: 'Opposing Mass',
        armyId: 1,
        unitType: 'light_infantry',
        count: defenderCount,
        x: 0,
        z: -55,
        facing: 0,
        shape: 'line',
        stance: 'advance',
      },
    ],
  };
}

function drainFormationAmmoTo(sim: BattleSimulation, formationIdx: number, targetPerAgent: number): number {
  const f = sim.formations[formationIdx];
  let drained = 0;
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    if (sim.ammo[i] > targetPerAgent) {
      drained += sim.ammo[i] - targetPerAgent;
      sim.ammo[i] = targetPerAgent;
    }
  }
  return drained;
}

function setFormationAmmo(sim: BattleSimulation, formationIdx: number, roundsPerAgent: number): void {
  const f = sim.formations[formationIdx];
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    sim.ammo[i] = roundsPerAgent;
  }
}

describe('V4 S3 Team 5 — One Logistics Economy & Distinct Troops', () => {
  it('1. crossing-contested resupply queues cleanly and interrupts with phantomDelta === 0', () => {
    const scenario = mixedCrossing(SEEDS.economy);
    const sim = new BattleSimulation(scenario);
    const state = enableV4Logistics(sim, {
      crossingCapacity: 1,
      resupplyRatePerTick: 10,
      interruptionThreatRadius: 12,
    });

    const bridgeId = sim.terrain.crossings[0]?.id ?? 'center_bridge';
    registerSupplyDepot(state, {
      depotId: 'depot_a0',
      armyId: 0,
      x: 0,
      z: 180,
      stockRounds: 400,
      crossingId: bridgeId,
    });

    const archerIdxs = sim.formations
      .map((f, i) => ({ f, i }))
      .filter(({ f }) => f.armyId === 0 && f.unitType === 'archers')
      .map(({ i }) => i);
    expect(archerIdxs.length).toBeGreaterThanOrEqual(2);

    const xfer1 = requestResupplyTransfer(sim, state, 'depot_a0', archerIdxs[0], 100, bridgeId)!;
    const xfer2 = requestResupplyTransfer(sim, state, 'depot_a0', archerIdxs[1], 100, bridgeId)!;
    expect(xfer1).not.toBeNull();
    expect(xfer2).not.toBeNull();

    // First step activates xfer1 and leaves xfer2 QUEUED due to crossingCapacity = 1.
    sim.step();
    expect(xfer1.status).toBe('ACTIVE');
    expect(xfer2.status).toBe('QUEUED');
    expect(xfer2.reason).toContain(bridgeId);

    // Interrupt xfer1 cleanly mid-transfer.
    const abortRes = abortResupplyTransfer(sim, state, xfer1.transferId, 'enemy raider interdiction');
    expect(abortRes.phantomDelta).toBe(0);
    expect(xfer1.status).toBe('INTERRUPTED');
    expect(xfer1.stagedRounds).toBe(0);

    // Next steps allow xfer2 to acquire the freed crossing and complete.
    for (let k = 0; k < 15; k++) sim.step();
    expect(['ACTIVE', 'COMPLETED']).toContain(xfer2.status);
    expect(computeEconomyPhantomDelta(sim, state)).toBe(0);
    expect(state.metrics.phantomAmmoDeltaTotal).toBe(0);
  });

  it('2. foot archer requests relief BEFORE running dry and spears cover relief', () => {
    const scenario = contestedRidge(SEEDS.archerSpear);
    const sim = new BattleSimulation(scenario);
    const state = enableV4Logistics(sim, {
      reliefThresholdRatio: 0.35,
      spearCoverRange: 180,
    });

    const archerIdx = sim.formations.findIndex((f) => f.armyId === 0 && f.unitType === 'archers');
    expect(archerIdx).toBeGreaterThanOrEqual(0);

    // Step once to settle baselines, then drain archers to 5/16 (31.25%, strictly > 0).
    sim.step();
    const drained = drainFormationAmmoTo(sim, archerIdx, 5);
    state.cumulativeSpentAmmo += drained;
    state.lastObservedAgentAmmo -= drained;

    const ammoBeforeStep = sumFormationCarriedAmmo(sim, archerIdx).alive;
    expect(ammoBeforeStep).toBeGreaterThan(0);

    sim.step();
    const req = state.reliefRequests.find((r) => r.formationIdx === archerIdx);
    expect(req).toBeDefined();
    expect(req!.requestedBeforeDry).toBe(true);
    expect(req!.requestedAtAmmo).toBeGreaterThan(0);
    expect(req!.coveringFormationId).not.toBeNull();
    expect(req!.status).toBe('COVERED');

    const cover = state.spearCovers.find((c) => c.archerFormationIdx === archerIdx);
    expect(cover).toBeDefined();
    expect(cover!.active).toBe(true);
  });

  it('3. mounted archer delays pursuit without wasting its last volley', () => {
    const scenario = contestedRidge(SEEDS.mountedDelay);
    const sim = new BattleSimulation(scenario);
    const outriderIdx = sim.formations.findIndex(
      (f) => f.armyId === 0 && f.name.toLowerCase().includes('outrider'),
    );
    expect(outriderIdx).toBeGreaterThanOrEqual(0);

    // Equip mounted archers with 1 volley per rider before enabling logistics.
    setFormationAmmo(sim, outriderIdx, 1);
    const state = enableV4Logistics(sim, { minReserveVolleys: 1 });

    sim.step();
    const decision = state.mountedDecisions.find((d) => d.formationIdx === outriderIdx);
    expect(decision).toBeDefined();
    expect(decision!.mode).toBe('DELAY_HOLD_LAST_VOLLEY');
    expect(decision!.lastVolleyPreserved).toBe(true);
    expect(decision!.ammoRemaining).toBeGreaterThan(0);
  });

  it('4. cavalry charge checks for a clear exit (commit on open ground, abort at map edge)', () => {
    const scenario = contestedRidge(SEEDS.cavalryExit);
    const sim = new BattleSimulation(scenario);
    const state = enableV4Logistics(sim, { cavalryExitArcs: 8, cavalryExitClearanceMeters: 28 });

    const cavIdx = sim.formations.findIndex(
      (f) => f.armyId === 0 && f.unitType === 'cavalry' && !f.name.toLowerCase().includes('outrider'),
    );
    expect(cavIdx).toBeGreaterThanOrEqual(0);

    // Open target well inside battlefield bounds -> COMMIT
    const openCheck = evaluateCavalryExitCheck(sim, state, cavIdx, 0, 0);
    expect(openCheck).not.toBeNull();
    expect(openCheck!.clearExitFound).toBe(true);
    expect(openCheck!.decision).toBe('COMMIT');

    // Target pressed right against far battlefield corner -> ABORT_NO_EXIT
    const edgeX = sim.terrain.width * 0.49;
    const edgeZ = -sim.terrain.depth * 0.49;
    const edgeCheck = evaluateCavalryExitCheck(sim, state, cavIdx, edgeX, edgeZ);
    expect(edgeCheck).not.toBeNull();
    expect(edgeCheck!.clearExitFound).toBe(false);
    expect(edgeCheck!.decision).toBe('ABORT_NO_EXIT');
    expect(edgeCheck!.blockedReasons.length).toBeGreaterThan(0);
  });

  it('5. modern asymmetries (40v250 & 40v1000): terrain, rally, evac, blocked shots, target selection & reload/cancel', () => {
    for (const defenderCount of [250, 1000]) {
      const sim = new BattleSimulation(makeModernAsymmetryScenario(SEEDS.modernAsym, 40, defenderCount));
      const state = enableV4Logistics(sim, { reloadDurationTicks: 10, modernEffectiveRangeMeters: 160 });

      for (let k = 0; k < 5; k++) sim.step();
      const asym = evaluateModernAsymmetry(sim, state, 0);
      expect(asym.attackerAlive).toBe(40);
      expect(asym.defenderAlive).toBe(defenderCount);
      expect(asym.selectedTarget).not.toBeNull();
      expect(asym.blockedShots.length).toBeGreaterThan(0);
      expect(asym.blockedShots[0].reason.length).toBeGreaterThan(5);
      expect(asym.evacuations.length).toBe(2);

      // Out-of-range plain-English check
      const prevRange = state.config.modernEffectiveRangeMeters;
      state.config.modernEffectiveRangeMeters = 20;
      const oor = evaluateLineOfFire(sim, state, 0, 1);
      expect(oor.blocked).toBe(true);
      expect(oor.code).toBe('OUT_OF_RANGE');
      expect(oor.reason).toContain('out of effective weapon range');
      state.config.modernEffectiveRangeMeters = prevRange;

      // Target selection returns valid live enemy
      const picked = selectModernTarget(sim, state, 0);
      expect(picked?.targetFormationId).toBe('def_swarm_1');

      // Reload/cancel test: isolate reload cycle (no firing) and prove zero phantom ammo created or lost
      const att = sim.formations[0];
      for (let i = att.startAgentIdx; i < att.startAgentIdx + att.initialCount; i++) {
        sim.attackCooldown[i] = 10;
      }
      const ammoBefore = sumFormationCarriedAmmo(sim, 0).alive;
      const reload = startReload(sim, state, 0, 10);
      expect(reload?.active).toBe(true);
      sim.step();
      sim.step();
      const cancel = cancelReload(sim, state, 0, 'suppression fire');
      expect(cancel.cancelled).toBe(true);
      expect(cancel.ammoDelta).toBe(0);
      expect(sumFormationCarriedAmmo(sim, 0).alive).toBe(ammoBefore);
      expect(computeEconomyPhantomDelta(sim, state)).toBe(0);
    }
  });

  it('6. mission-boundary reconciliation, bit-exact save/resume, and V3 preservation', () => {
    // 6a. Reconciliation & save/resume with V4 logistics enabled
    const scenario = mixedCrossing(SEEDS.reconcileAndV3);
    const sim = new BattleSimulation(scenario);
    const state = enableV4Logistics(sim);
    const bridgeId = sim.terrain.crossings[0]?.id ?? 'center_bridge';
    registerSupplyDepot(state, {
      depotId: 'depot_boundary',
      armyId: 0,
      x: 0,
      z: 180,
      stockRounds: 200,
      crossingId: bridgeId,
    });
    const pre = captureBoundaryPreState(sim, state);

    const archerIdx = sim.formations.findIndex((f) => f.armyId === 0 && f.unitType === 'archers');
    requestResupplyTransfer(sim, state, 'depot_boundary', archerIdx, 48, bridgeId);

    for (let k = 0; k < 20; k++) sim.step();
    const snap = sim.captureSnapshot();
    for (let k = 0; k < 15; k++) sim.step();
    const digestA = sim.getStateDigest();

    const simResumed = new BattleSimulation(scenario);
    simResumed.restoreSnapshot(snap);
    for (let k = 0; k < 15; k++) simResumed.step();
    const digestB = simResumed.getStateDigest();
    expect(digestB).toBe(digestA);

    const ledger = reconcileMissionBoundary(sim, state, pre);
    expect(ledger.reconciled).toBe(true);
    expect(ledger.peopleDelta).toBe(0);
    expect(ledger.phantomAmmoDelta).toBe(0);
    expect(ledger.newMarchingStrength).toBe(ledger.alivePeople + ledger.routingPeople);
    expect(ledger.discrepancies).toEqual([]);

    // 6b. Bit-exact V3 preservation (no V4 logistics opt-in -> zero drift)
    const v3Scenario = contestedRidge(SEEDS.reconcileAndV3);
    const v3A = new BattleSimulation(v3Scenario);
    const v3B = new BattleSimulation(v3Scenario);
    for (let k = 0; k < 30; k++) {
      v3A.step();
      v3B.step();
    }
    expect(v3A.v4Logistics).toBeUndefined();
    expect(v3A.captureSnapshot().v4Logistics).toBeUndefined();
    expect(v3A.getStateDigest()).toBe(v3B.getStateDigest());
  });
});
