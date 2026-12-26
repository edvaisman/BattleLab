import type {
  D128BridgeState,
  D128DaySpec,
  D128ResourceKind,
  D128SeedSchedule,
  D128SupplyBucket,
  D128SupplyLedger,
} from './types.js';

const RESOURCES: readonly D128ResourceKind[] = ['ammo', 'rations', 'fuel', 'medkits'];

function makeBucket(spawned: number): D128SupplyBucket {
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
 * Exact integer 4-day long-horizon (3,200 ticks) supply ledger scaled for 600 Blue veterans.
 */
export function createInitialSupplyLedger(): D128SupplyLedger {
  return {
    ammo: makeBucket(36_000),
    rations: makeBucket(27_000),
    fuel: makeBucket(18_000),
    medkits: makeBucket(3_600),
  };
}

export function createInitialBridgeState(repairTarget = 180): D128BridgeState {
  return {
    bridgeId: 'ashford_valley_d128_bridge',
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

export function auditSupplyConservation(ledger: D128SupplyLedger): number {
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

export function totalSupplySpawned(ledger: D128SupplyLedger): number {
  return ledger.ammo.spawned + ledger.rations.spawned + ledger.fuel.spawned + ledger.medkits.spawned;
}

export function totalSupplyDelivered(ledger: D128SupplyLedger): number {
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
export function consumeMedkits(ledger: D128SupplyLedger, requested: number): number {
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
  ledger: D128SupplyLedger,
  kind: D128ResourceKind,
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

export interface D128LogisticsTickOutcome {
  deliveredDelta: number;
  consumedDelta: number;
  lostDelta: number;
  deadlockTickDelta: number;
  supplyDriftMax: number;
}

/**
 * Advances the bidirectional bridge arbitration / repair state machine and exact integer
 * convoy resupply scaled for 800-tick Ashford Valley days.
 * Independently toggled by `enableBridgeArbitration`.
 */
export function stepBridgeAndLogistics(
  bridge: D128BridgeState,
  supply: D128SupplyLedger,
  day: D128DaySpec,
  schedule: D128SeedSchedule,
  tick: number,
  enableBridgeArbitration: boolean,
  enemyPressureRatio: number,
): D128LogisticsTickOutcome {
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
    if (enableBridgeArbitration) {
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
    if (enableBridgeArbitration) {
      if (bridge.waveTicksInDirection >= schedule.waveSwitchInterval) {
        bridge.activeDirection = bridge.activeDirection === 'eastbound' ? 'westbound' : 'eastbound';
        bridge.waveTicksInDirection = 0;
        bridge.waveSwitches++;
      }
      if (tick % schedule.convoyDispatchInterval === 0) {
        bridge.convoysCrossed++;
      }
    } else if (
      tick >= 160 &&
      tick % schedule.baselineDeadlockCadenceIntact === 0 &&
      day.dayNumber === 1
    ) {
      bridge.deadlockTicks++;
      deadlockTickDelta = 1;
    }
  }

  if (tick % schedule.convoyDispatchInterval === 0) {
    const isSupplyCorridorDay = day.terrainPreset === 'open_plains';
    const dispatchScale = (isSupplyCorridorDay ? 1.4 : 0.85) * schedule.dispatchScaleMultiplier;
    moveSupply(supply, 'ammo', 'inDepot', 'inTransit', Math.round(780 * dispatchScale));
    moveSupply(supply, 'rations', 'inDepot', 'inTransit', Math.round(585 * dispatchScale));
    moveSupply(supply, 'fuel', 'inDepot', 'inTransit', Math.round(390 * dispatchScale));
    moveSupply(supply, 'medkits', 'inDepot', 'inTransit', Math.round(78 * dispatchScale));
  }

  if (tick % schedule.convoyArrivalInterval === 0) {
    const deliveryFrac = enableBridgeArbitration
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
      const lossAmt = enableBridgeArbitration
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

  if (tick % 100 === 0) {
    const ammoUse = Math.min(supply.ammo.delivered, enableBridgeArbitration ? 280 : 380);
    supply.ammo.delivered -= ammoUse;
    supply.ammo.consumed += ammoUse;
    consumedDelta += ammoUse;

    const rationUse = Math.min(supply.rations.delivered, 220);
    supply.rations.delivered -= rationUse;
    supply.rations.consumed += rationUse;
    consumedDelta += rationUse;

    const fuelUse = Math.min(supply.fuel.delivered, enableBridgeArbitration ? 150 : 210);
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
