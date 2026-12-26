import { describe, it, expect } from 'vitest';
import {
  assertDevSeed,
  buildNextBattleState,
  changeDepotOwnership,
  checkConservationInvariant,
  createCh2LogisticsScenario,
  deserializeCh2State,
  enforceNoInstantRefill,
  NEON_SEED_DEV_MAX,
  NEON_SEED_MIN,
  NEON_SEED_SEALED_MIN,
  recordDefeat,
  runBeforeAfterComparison,
  runChoiceComparison,
  runControlCase,
  runFailureCase,
  scheduleRecovery,
  scheduleRepair,
  serializeCh2State,
  splitFormation,
  stepCh2Logistics,
  transferDepotToFormation,
  transferFormationToFormation,
} from '../packages/simulation-core/src/v4/ch2Logistics/index.js';

const DEV_SEEDS = [118_000_001, 118_100_042, 118_420_519, 118_849_999];

describe('Neon #164 Delivery 50 — Ch2 Logistics with Consequences', () => {
  it('enforces Neon dev seed range and rejects sealed/foreign seeds', () => {
    expect(() => assertDevSeed(NEON_SEED_MIN)).not.toThrow();
    expect(() => assertDevSeed(NEON_SEED_DEV_MAX)).not.toThrow();
    expect(() => assertDevSeed(NEON_SEED_SEALED_MIN)).toThrow();
    expect(() => assertDevSeed(67_500_000)).toThrow();
    expect(() => assertDevSeed(117_999_999)).toThrow();
    expect(() => assertDevSeed(119_000_000)).toThrow();
  });

  it('carries ammo, mounts, engineers, casualties, wounded, rescue capacity, stock, and exhaustion through ownership change and resupply', () => {
    const state = createCh2LogisticsScenario(DEV_SEEDS[0]);
    const depotBefore = { ...state.depots[0], resources: { ...state.depots[0].resources } };

    // Record defeat so casualties & wounded & exhaustion are active
    recordDefeat(state, 'vanguard-0', {
      effectivesKilled: 5,
      effectivesWounded: 7,
      engineersKilled: 1,
      engineersWounded: 2,
      ammoSpent: 40,
      ammoDestroyed: 10,
      mountsLost: 2,
      stockDestroyed: 4,
      exhaustionIncrease: 150,
    });

    // Resupply vanguard from depot before ownership flip
    transferDepotToFormation(state, 'depot-north', 'vanguard-0', {
      ammunition: 60,
      mounts: 3,
      stock: 15,
      engineers: 2,
      wounded: 3,
      rescueCapacity: 4,
    });

    // Flip depot ownership from side 0 to side 1
    changeDepotOwnership(state, 'depot-north', 1, 'enemy_capture');
    expect(state.ownershipChanges).toHaveLength(1);
    const oc = state.ownershipChanges[0];
    expect(oc.fromOwner).toBe(0);
    expect(oc.toOwner).toBe(1);
    expect(oc.carriedAmmunition).toBe(depotBefore.resources.ammunition - 60);
    expect(oc.carriedMounts).toBe(depotBefore.resources.mounts - 3);
    expect(oc.carriedStock).toBe(depotBefore.resources.stock - 15);
    expect(oc.carriedEngineers).toBe(depotBefore.engineersAssigned - 2);
    expect(oc.carriedWounded).toBe(depotBefore.woundedHeld - 3);
    expect(oc.carriedRescueCapacity).toBe(depotBefore.rescueCapacity - 4);

    // Exhaustion and casualties persist on vanguard into next battle state
    const nb = buildNextBattleState(state);
    expect(nb.conservationOk).toBe(true);
    expect(nb.formations[0].casualties).toBeGreaterThanOrEqual(6);
    expect(nb.formations[0].exhaustion).toBeGreaterThanOrEqual(290);
    expect(nb.depots[0].owner).toBe(1);
    expect(checkConservationInvariant(state).ok).toBe(true);
  });

  it('demonstrates a late convoy changing active order AND next battle starting state (before/after pair)', () => {
    const cmp = runBeforeAfterComparison(DEV_SEEDS[1]);
    expect(cmp.beforeOnTime.conservation.ok).toBe(true);
    expect(cmp.afterLate.conservation.ok).toBe(true);
    expect(cmp.beforeOnTime.actualArrivalTick).toBe(20);
    expect(cmp.afterLate.actualArrivalTick).toBe(32);
    expect(cmp.beforeOnTime.activeOrderAfter).toBe('ADVANCE');
    expect(cmp.afterLate.activeOrderAfter).toBe('RALLY');
    expect(cmp.orderChangedByLateConvoy).toBe(true);
    expect(cmp.nextBattleStateChanged).toBe(true);
    expect(cmp.afterLate.exhaustion).toBeGreaterThan(cmp.beforeOnTime.exhaustion);
    expect(cmp.afterLate.stockRemaining).toBeLessThan(cmp.beforeOnTime.stockRemaining);
  });

  it('models player choice: abandon supplies to save people vs. spend reserve to hold depot', () => {
    const choice = runChoiceComparison(DEV_SEEDS[2]);
    expect(choice.abandonToSavePeople.conservationOk).toBe(true);
    expect(choice.spendReserveToHoldDepot.conservationOk).toBe(true);

    // Abandon path saves people, loses depot & supplies, withdraws
    expect(choice.abandonToSavePeople.savedPeople).toBeGreaterThan(0);
    expect(choice.abandonToSavePeople.abandonedStock).toBe(110);
    expect(choice.abandonToSavePeople.depotOwnerAfter).toBe(1);
    expect(choice.abandonToSavePeople.vanguardOrder).toBe('WITHDRAW_SAVE_PEOPLE');

    // Hold path retains depot, spends reserve ammo/stock/casualties & raises exhaustion
    expect(choice.spendReserveToHoldDepot.depotOwnerAfter).toBe(0);
    expect(choice.spendReserveToHoldDepot.abandonedStock).toBe(0);
    expect(choice.spendReserveToHoldDepot.spentAmmo).toBe(120);
    expect(choice.spendReserveToHoldDepot.consumedStock).toBe(40);
    expect(choice.spendReserveToHoldDepot.reserveCasualties).toBe(3);
    expect(choice.spendReserveToHoldDepot.reserveExhaustion).toBeGreaterThan(
      choice.abandonToSavePeople.reserveExhaustion,
    );
  });

  it('preserves exact integer conservation across split, transfer, defeat, recovery, and save/load', () => {
    const state = createCh2LogisticsScenario(DEV_SEEDS[0]);

    // Split
    splitFormation(state, 'vanguard-0', 'detachment-a', 'Detachment A', {
      effectives: 30,
      engineers: 4,
      wounded: 5,
      rescueCapacity: 6,
      ammunition: 100,
      mounts: 4,
      stock: 8,
    });
    expect(checkConservationInvariant(state).ok).toBe(true);

    // Transfer back partially
    transferFormationToFormation(state, 'detachment-a', 'reserve-0', {
      effectives: 10,
      engineers: 1,
      wounded: 2,
      rescueCapacity: 2,
      ammunition: 25,
      mounts: 1,
      stock: 3,
    });
    expect(checkConservationInvariant(state).ok).toBe(true);

    // Defeat
    recordDefeat(state, 'detachment-a', {
      effectivesKilled: 3,
      effectivesWounded: 4,
      engineersKilled: 0,
      engineersWounded: 1,
      ammoSpent: 20,
      ammoDestroyed: 5,
      mountsLost: 1,
      stockDestroyed: 2,
      exhaustionIncrease: 100,
    });
    expect(checkConservationInvariant(state).ok).toBe(true);

    // Recovery over real time
    scheduleRecovery(state, 'detachment-a', 4, 5);
    stepCh2Logistics(state, 5);
    expect(checkConservationInvariant(state).ok).toBe(true);

    // Save/load lossless round-trip
    const saved = serializeCh2State(state);
    const loaded = deserializeCh2State(saved);
    const report = checkConservationInvariant(loaded);
    expect(report.ok).toBe(true);
    expect(report.deltas).toEqual({ people: 0, ammunition: 0, mounts: 0, stock: 0 });
    expect(loaded).toEqual(state);
  });

  it('requires real simulation time for travel, repair, and recovery (no instant teleports/refills)', () => {
    const state = createCh2LogisticsScenario(DEV_SEEDS[0]);
    const initialIntegrity = state.depots[0].integrity;
    const initialWounded = state.formations[0].personnel.wounded;

    // Instant repair / recovery must be rejected
    expect(() => scheduleRepair(state, 'depot-north', 0, 900)).toThrow();
    expect(() => scheduleRecovery(state, 'vanguard-0', 2, 0)).toThrow();
    expect(() => enforceNoInstantRefill(state, 'vanguard-0', 50)).toThrow();

    // Real repair over 10 ticks is NOT complete at tick 1
    scheduleRepair(state, 'depot-north', 10, 900);
    scheduleRecovery(state, 'vanguard-0', 5, 6);
    stepCh2Logistics(state, 1);

    expect(state.convoys[0].status).toBe('EN_ROUTE');
    expect(state.convoys[0].distanceTraveled).toBe(10);
    expect(state.depots[0].integrity).toBeLessThan(900);
    expect(state.depots[0].integrity).toBeGreaterThanOrEqual(initialIntegrity);
    expect(state.formations[0].personnel.wounded).toBe(initialWounded);

    // At tick 6 recovery finishes; repair still in progress
    stepCh2Logistics(state, 5);
    expect(state.formations[0].personnel.wounded).toBe(initialWounded - 5);
    expect(state.depots[0].repairJob).not.toBeNull();

    // At tick 10 repair finishes; convoy still en route until tick 20
    stepCh2Logistics(state, 4);
    expect(state.depots[0].integrity).toBe(900);
    expect(state.depots[0].repairJob).toBeNull();
    expect(state.convoys[0].status).toBe('EN_ROUTE');
    expect(checkConservationInvariant(state).ok).toBe(true);
  });

  it('catches broken conservation and instant refill in the failure case', () => {
    const fail = runFailureCase(DEV_SEEDS[0]);
    expect(fail.brokenConservationCaught).toBe(true);
    expect(fail.conservationErrors.length).toBeGreaterThanOrEqual(2);
    expect(fail.instantRefillCaught).toBe(true);
    expect(fail.instantRefillError).toContain('Instant refill rejected');
  });

  it('verifies control case changes nothing and preserves conservation', () => {
    const ctrl = runControlCase(DEV_SEEDS[0]);
    expect(ctrl.orderChanged).toBe(false);
    expect(ctrl.exhaustionDelta).toBe(0);
    expect(ctrl.lateConvoyImpacted).toBe(false);
    expect(ctrl.conservationOk).toBe(true);
    expect(ctrl.deltas).toEqual({ people: 0, ammunition: 0, mounts: 0, stock: 0 });
  });

  it('is 100% deterministic across repeated dev-seed runs', () => {
    for (const seed of DEV_SEEDS) {
      const a = runBeforeAfterComparison(seed);
      const b = runBeforeAfterComparison(seed);
      expect(a).toEqual(b);
    }
  });
});
