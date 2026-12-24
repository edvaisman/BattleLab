import type {
  D117BridgeState,
  D117DaySpec,
  D117FriendlyOpsMode,
  D117ResourceKind,
  D117SeedSchedule,
  D117SupplyBucket,
  D117SupplyLedger,
} from './types.js';

const RESOURCES: readonly D117ResourceKind[] = ['ammo', 'rations', 'fuel', 'medkits'];

function makeBucket(spawned: number): D117SupplyBucket {
  return {
    spawned,
    inDepot: spawned,
    inTransit: 0,
    delivered: 0,
    consumed: 0,
    lost: 0,
  };
}

/**
 * Exact integer 8-day supply ledger scaled for 5,000 Blue veterans across Ashford Valley.
 */
export function createInitialSupplyLedger(): D117SupplyLedger {
  return {
    ammo: makeBucket(100_000),
    rations: makeBucket(75_000),
    fuel: makeBucket(50_000),
    medkits: makeBucket(8_000),
  };
}

export function createInitialBridgeState(repairTarget = 24): D117BridgeState {
  return {
    bridgeId: 'ashford_valley_8day_bridge',
    status: 'intact',
    repairProgress: 0,
    repairTarget,
    permanentlyCleared: false,
    deadlockTicks: 0,
    waveSwitches: 0,
    engineerWorkTicks: 0,
    engineerInterrupts: 0,
    convoysCrossed: 0,
    convoysRerouted: 0,
    demolitionTick: null,
    repairedTick: null,
    activeDirection: 'eastbound',
    waveTicksInDirection: 0,
  };
}

export function auditSupplyConservation(ledger: D117SupplyLedger): number {
  let maxDrift = 0;
  for (const kind of RESOURCES) {
    const b = ledger[kind];
    const accounted = b.inDepot + b.inTransit + b.delivered + b.consumed + b.lost;
    const drift = Math.abs(b.spawned - accounted);
    if (drift > maxDrift) maxDrift = drift;
    if (
      !Number.isInteger(b.spawned) ||
      !Number.isInteger(b.inDepot) ||
      !Number.isInteger(b.inTransit) ||
      !Number.isInteger(b.delivered) ||
      !Number.isInteger(b.consumed) ||
      !Number.isInteger(b.lost) ||
      b.inDepot < 0 ||
      b.inTransit < 0 ||
      b.delivered < 0 ||
      b.consumed < 0 ||
      b.lost < 0
    ) {
      return Math.max(maxDrift, 1);
    }
  }
  return maxDrift;
}

export function totalSupplySpawned(ledger: D117SupplyLedger): number {
  return ledger.ammo.spawned + ledger.rations.spawned + ledger.fuel.spawned + ledger.medkits.spawned;
}

export function totalSupplyDelivered(ledger: D117SupplyLedger): number {
  return (
    ledger.ammo.delivered +
    ledger.rations.delivered +
    ledger.fuel.delivered +
    ledger.medkits.delivered
  );
}

/**
 * Consumes integer medkits strictly from delivered supply first, falling back to depot
 * emergency issue so exact integer conservation holds with zero drift.
 */
export function consumeMedkits(ledger: D117SupplyLedger, requested: number): number {
  const b = ledger.medkits;
  let remaining = Math.max(0, Math.floor(requested));
  let used = 0;

  if (b.delivered > 0 && remaining > 0) {
    const take = Math.min(b.delivered, remaining);
    b.delivered -= take;
    b.consumed += take;
    used += take;
    remaining -= take;
  }
  if (b.inDepot > 0 && remaining > 0) {
    const take = Math.min(b.inDepot, remaining);
    b.inDepot -= take;
    b.consumed += take;
    used += take;
  }
  return used;
}

function moveSupply(
  ledger: D117SupplyLedger,
  kind: D117ResourceKind,
  from: 'inDepot' | 'inTransit',
  to: 'inTransit' | 'delivered' | 'lost',
  amount: number,
): number {
  const b = ledger[kind];
  const take = Math.max(0, Math.min(b[from], Math.floor(amount)));
  b[from] -= take;
  b[to] += take;
  return take;
}

export interface D117LogisticsTickOutcome {
  deliveredDelta: number;
  consumedDelta: number;
  lostDelta: number;
  deadlockTickDelta: number;
  supplyDriftMax: number;
}

/**
 * Advances the bidirectional bridge arbitration / repair state machine and exact integer
 * convoy resupply using the seed-driven 8-day D117SeedSchedule.
 */
export function stepBridgeAndLogistics(
  bridge: D117BridgeState,
  supply: D117SupplyLedger,
  day: D117DaySpec,
  schedule: D117SeedSchedule,
  tick: number,
  friendlyOpsMode: D117FriendlyOpsMode,
  enemyPressureRatio: number,
): D117LogisticsTickOutcome {
  const combinedOps = friendlyOpsMode === 'mlp_v4_plus_rescue_logistics';
  let deliveredDelta = 0;
  let consumedDelta = 0;
  let lostDelta = 0;
  let deadlockTickDelta = 0;

  if (day.dailyDemolitionTick !== null && tick === day.dailyDemolitionTick && !bridge.permanentlyCleared) {
    bridge.status = 'demolished';
    bridge.demolitionTick = tick;
    bridge.repairProgress = 0;
  }

  if (bridge.status === 'demolished' || bridge.status === 'repairing') {
    if (combinedOps) {
      bridge.status = 'repairing';
      if (
        day.dailyDemolitionTick !== null &&
        tick === day.dailyDemolitionTick + schedule.engineerInterruptOffset &&
        enemyPressureRatio > 0.15
      ) {
        bridge.engineerInterrupts++;
      } else {
        const rate = enemyPressureRatio > 0.45 ? 1 : 2;
        bridge.repairProgress = Math.min(bridge.repairTarget, bridge.repairProgress + rate);
        bridge.engineerWorkTicks++;
      }
      if (bridge.repairProgress >= bridge.repairTarget) {
        bridge.status = 'repaired';
        bridge.permanentlyCleared = true;
        bridge.repairedTick = tick;
      }
      if (tick % schedule.convoyDispatchInterval === 0) {
        bridge.convoysRerouted++;
      }
    } else if (tick % schedule.baselineDeadlockCadenceDemolished === 0) {
      bridge.deadlockTicks++;
      deadlockTickDelta = 1;
    }
  } else if (day.isBridgeWaveDay) {
    bridge.waveTicksInDirection++;
    if (combinedOps) {
      if (bridge.waveTicksInDirection >= schedule.waveSwitchInterval) {
        bridge.activeDirection = bridge.activeDirection === 'eastbound' ? 'westbound' : 'eastbound';
        bridge.waveTicksInDirection = 0;
        bridge.waveSwitches++;
      }
      if (tick % schedule.convoyDispatchInterval === 0) {
        bridge.convoysCrossed++;
      }
    } else if (
      tick >= 20 &&
      tick % schedule.baselineDeadlockCadenceIntact === 0 &&
      (day.dayNumber === 1 || day.dayNumber === 5)
    ) {
      bridge.deadlockTicks++;
      deadlockTickDelta = 1;
    }
  }

  if (tick % schedule.convoyDispatchInterval === 0) {
    const isSupplyCorridorDay = day.terrainPreset === 'open_plains';
    const dispatchScale = (isSupplyCorridorDay ? 1.5 : 0.85) * schedule.dispatchScaleMultiplier;
    moveSupply(supply, 'ammo', 'inDepot', 'inTransit', Math.round(1_060 * dispatchScale));
    moveSupply(supply, 'rations', 'inDepot', 'inTransit', Math.round(800 * dispatchScale));
    moveSupply(supply, 'fuel', 'inDepot', 'inTransit', Math.round(530 * dispatchScale));
    moveSupply(supply, 'medkits', 'inDepot', 'inTransit', Math.round(95 * dispatchScale));
  }

  if (tick % schedule.convoyArrivalInterval === 0) {
    const deliveryFrac = combinedOps
      ? bridge.status === 'demolished' || bridge.status === 'repairing'
        ? 0.74
        : 0.96
      : bridge.status === 'demolished'
        ? 0.25
        : 0.55;
    for (const kind of RESOURCES) {
      const inTransit = supply[kind].inTransit;
      if (inTransit <= 0) continue;
      const deliverAmt = Math.floor(inTransit * deliveryFrac);
      const isAmbushWindow =
        tick >= day.dailyAmbushTick && tick <= day.dailyAmbushTick + schedule.convoyArrivalInterval;
      const lossAmt = combinedOps
        ? isAmbushWindow
          ? Math.min(
              inTransit - deliverAmt,
              Math.max(0, Math.floor(inTransit * day.ambushSupplyLossFrac)),
            )
          : 0
        : Math.min(
            inTransit - deliverAmt,
            Math.floor(inTransit * (0.18 + day.ambushSupplyLossFrac)),
          );
      deliveredDelta += moveSupply(supply, kind, 'inTransit', 'delivered', deliverAmt);
      lostDelta += moveSupply(supply, kind, 'inTransit', 'lost', lossAmt);
    }
  }

  if (tick % 30 === 0) {
    const ammoUse = Math.min(supply.ammo.delivered, combinedOps ? 460 : 600);
    supply.ammo.delivered -= ammoUse;
    supply.ammo.consumed += ammoUse;
    consumedDelta += ammoUse;

    const rationUse = Math.min(supply.rations.delivered, 380);
    supply.rations.delivered -= rationUse;
    supply.rations.consumed += rationUse;
    consumedDelta += rationUse;

    const fuelUse = Math.min(supply.fuel.delivered, combinedOps ? 250 : 330);
    supply.fuel.delivered -= fuelUse;
    supply.fuel.consumed += fuelUse;
    consumedDelta += fuelUse;
  }

  const supplyDriftMax = auditSupplyConservation(supply);
  return {
    deliveredDelta,
    consumedDelta,
    lostDelta,
    deadlockTickDelta,
    supplyDriftMax,
  };
}
