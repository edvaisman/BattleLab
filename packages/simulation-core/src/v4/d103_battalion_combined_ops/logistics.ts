import type {
  D103BridgeState,
  D103DaySpec,
  D103FriendlyOpsMode,
  D103ResourceKind,
  D103SupplyBucket,
  D103SupplyLedger,
} from './types.js';

const RESOURCES: readonly D103ResourceKind[] = ['ammo', 'rations', 'fuel', 'medkits'];

function makeBucket(spawned: number): D103SupplyBucket {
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
 * Exact integer battalion-scale supply ledger for 1,500 Blue soldiers
 * (~6.25x D99's 240-soldier squad scale).
 */
export function createInitialSupplyLedger(): D103SupplyLedger {
  return {
    ammo: makeBucket(15_000),
    rations: makeBucket(11_250),
    fuel: makeBucket(7_500),
    medkits: makeBucket(1_200),
  };
}

export function createInitialBridgeState(): D103BridgeState {
  return {
    bridgeId: 'central_ashford_battalion_bridge',
    status: 'intact',
    repairProgress: 0,
    repairTarget: 24,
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

export function cloneSupplyLedger(ledger: D103SupplyLedger): D103SupplyLedger {
  return {
    ammo: { ...ledger.ammo },
    rations: { ...ledger.rations },
    fuel: { ...ledger.fuel },
    medkits: { ...ledger.medkits },
  };
}

export function cloneBridgeState(bridge: D103BridgeState): D103BridgeState {
  return { ...bridge };
}

export function auditSupplyConservation(ledger: D103SupplyLedger): number {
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

export function totalSupplySpawned(ledger: D103SupplyLedger): number {
  return ledger.ammo.spawned + ledger.rations.spawned + ledger.fuel.spawned + ledger.medkits.spawned;
}

export function totalSupplyDelivered(ledger: D103SupplyLedger): number {
  return (
    ledger.ammo.delivered +
    ledger.rations.delivered +
    ledger.fuel.delivered +
    ledger.medkits.delivered
  );
}

/**
 * Consumes integer medkits strictly from delivered supply first, falling back to depot
 * emergency issue if needed so conservation stays exact (zero drift).
 */
export function consumeMedkits(ledger: D103SupplyLedger, requested: number): number {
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
  ledger: D103SupplyLedger,
  kind: D103ResourceKind,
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

export interface D103LogisticsTickOutcome {
  deliveredDelta: number;
  consumedDelta: number;
  lostDelta: number;
  deadlockTickDelta: number;
  supplyDriftMax: number;
}

/**
 * Advances battalion bridge repair/alternation arbiter and exact integer convoy resupply.
 */
export function stepBridgeAndLogistics(
  bridge: D103BridgeState,
  supply: D103SupplyLedger,
  day: D103DaySpec,
  tick: number,
  friendlyOpsMode: D103FriendlyOpsMode,
  enemyPressureRatio: number,
): D103LogisticsTickOutcome {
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
      if (day.dailyDemolitionTick !== null && tick === day.dailyDemolitionTick + 6 && enemyPressureRatio > 0.15) {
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
      if (tick % 10 === 0) {
        bridge.convoysRerouted++;
      }
    } else if (tick % 3 === 0) {
      bridge.deadlockTicks++;
      deadlockTickDelta = 1;
    }
  } else if (day.dayNumber === 1 || day.dayNumber === 2) {
    bridge.waveTicksInDirection++;
    if (combinedOps) {
      if (bridge.waveTicksInDirection >= 10) {
        bridge.activeDirection = bridge.activeDirection === 'eastbound' ? 'westbound' : 'eastbound';
        bridge.waveTicksInDirection = 0;
        bridge.waveSwitches++;
      }
      if (tick % 10 === 0) {
        bridge.convoysCrossed++;
      }
    } else if (tick >= 20 && tick % 6 === 0 && day.dayNumber === 1) {
      bridge.deadlockTicks++;
      deadlockTickDelta = 1;
    }
  }

  if (tick % 10 === 0) {
    const dispatchScale = day.dayNumber === 2 ? 1.5 : 0.85;
    moveSupply(supply, 'ammo', 'inDepot', 'inTransit', Math.round(320 * dispatchScale));
    moveSupply(supply, 'rations', 'inDepot', 'inTransit', Math.round(240 * dispatchScale));
    moveSupply(supply, 'fuel', 'inDepot', 'inTransit', Math.round(160 * dispatchScale));
    moveSupply(supply, 'medkits', 'inDepot', 'inTransit', Math.round(28 * dispatchScale));
  }

  if (tick % 15 === 0) {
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
      const lossAmt = combinedOps
        ? tick === day.dailyAmbushTick + 16
          ? Math.min(inTransit - deliverAmt, Math.max(0, Math.floor(inTransit * 0.04)))
          : 0
        : Math.min(inTransit - deliverAmt, Math.floor(inTransit * 0.22));
      deliveredDelta += moveSupply(supply, kind, 'inTransit', 'delivered', deliverAmt);
      lostDelta += moveSupply(supply, kind, 'inTransit', 'lost', lossAmt);
    }
  }

  if (tick % 30 === 0) {
    const ammoUse = Math.min(supply.ammo.delivered, combinedOps ? 140 : 180);
    supply.ammo.delivered -= ammoUse;
    supply.ammo.consumed += ammoUse;
    consumedDelta += ammoUse;

    const rationUse = Math.min(supply.rations.delivered, 115);
    supply.rations.delivered -= rationUse;
    supply.rations.consumed += rationUse;
    consumedDelta += rationUse;

    const fuelUse = Math.min(supply.fuel.delivered, combinedOps ? 75 : 100);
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
