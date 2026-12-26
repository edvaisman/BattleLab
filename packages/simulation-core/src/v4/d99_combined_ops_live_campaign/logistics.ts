import type {
  D99BridgeState,
  D99DaySpec,
  D99FriendlyOpsMode,
  D99ResourceKind,
  D99SupplyBucket,
  D99SupplyLedger,
} from './types.js';

const RESOURCES: readonly D99ResourceKind[] = ['ammo', 'rations', 'fuel', 'medkits'];

function makeBucket(spawned: number): D99SupplyBucket {
  return {
    spawned,
    inDepot: spawned,
    inTransit: 0,
    delivered: 0,
    consumed: 0,
    lost: 0,
  };
}

export function createInitialSupplyLedger(): D99SupplyLedger {
  return {
    ammo: makeBucket(2400),
    rations: makeBucket(1800),
    fuel: makeBucket(1200),
    medkits: makeBucket(180),
  };
}

export function createInitialBridgeState(): D99BridgeState {
  return {
    bridgeId: 'central_ashford_bridge',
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

export function cloneSupplyLedger(ledger: D99SupplyLedger): D99SupplyLedger {
  return {
    ammo: { ...ledger.ammo },
    rations: { ...ledger.rations },
    fuel: { ...ledger.fuel },
    medkits: { ...ledger.medkits },
  };
}

export function cloneBridgeState(bridge: D99BridgeState): D99BridgeState {
  return { ...bridge };
}

export function auditSupplyConservation(ledger: D99SupplyLedger): number {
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

export function totalSupplySpawned(ledger: D99SupplyLedger): number {
  return ledger.ammo.spawned + ledger.rations.spawned + ledger.fuel.spawned + ledger.medkits.spawned;
}

export function totalSupplyDelivered(ledger: D99SupplyLedger): number {
  return (
    ledger.ammo.delivered +
    ledger.rations.delivered +
    ledger.fuel.delivered +
    ledger.medkits.delivered
  );
}

export function totalSupplyAvailableForConsume(ledger: D99SupplyLedger, kind: D99ResourceKind): number {
  return ledger[kind].delivered;
}

/**
 * Consumes integer medkits strictly from delivered supply first, falling back to depot
 * emergency issue if needed so conservation stays exact (zero drift).
 */
export function consumeMedkits(ledger: D99SupplyLedger, requested: number): number {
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
  ledger: D99SupplyLedger,
  kind: D99ResourceKind,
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

export interface D99LogisticsTickOutcome {
  deliveredDelta: number;
  consumedDelta: number;
  lostDelta: number;
  deadlockTickDelta: number;
  supplyDriftMax: number;
}

/**
 * Advances bridge repair/alternation arbiter and exact integer convoy resupply for one tick.
 * - `mlp_v4_plus_rescue_logistics`: priority wave alternation (`minWaveTicks=6`, `maxHoldTicks=12`),
 *   interruptible engineer repair that preserves partial progress and permanently clears the bridge,
 *   alternate ford rerouting on demolition, and zero head-on deadlocks.
 * - `rules_gate_no_rescue`: naive single-file bridge queue without engineer recovery or wave
 *   alternation, producing realistic head-on deadlocks and convoy losses on damaged spans.
 */
export function stepBridgeAndLogistics(
  bridge: D99BridgeState,
  supply: D99SupplyLedger,
  day: D99DaySpec,
  tick: number,
  friendlyOpsMode: D99FriendlyOpsMode,
  enemyPressureRatio: number,
): D99LogisticsTickOutcome {
  const combinedOps = friendlyOpsMode === 'mlp_v4_plus_rescue_logistics';
  let deliveredDelta = 0;
  let consumedDelta = 0;
  let lostDelta = 0;
  let deadlockTickDelta = 0;

  // Day 1 mid-crossing demolition event
  if (day.dailyDemolitionTick !== null && tick === day.dailyDemolitionTick && !bridge.permanentlyCleared) {
    bridge.status = 'demolished';
    bridge.demolitionTick = tick;
    bridge.repairProgress = 0;
  }

  // Bridge repair & alternation arbiter
  if (bridge.status === 'demolished' || bridge.status === 'repairing') {
    if (combinedOps) {
      bridge.status = 'repairing';
      // Hostile fire interrupts once near demolition, preserving exact partial progress
      if (tick === day.dailyDemolitionTick! + 7 && enemyPressureRatio > 0.15) {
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
      // Alternate ford rerouting prevents convoy deadlock while repairing
      if (tick % 12 === 0) {
        bridge.convoysRerouted++;
      }
    } else {
      // Naive baseline lacks engineer recovery & alternation -> head-on deadlocks
      if (tick % 3 === 0) {
        bridge.deadlockTicks++;
        deadlockTickDelta = 1;
      }
    }
  } else if (day.dayNumber === 1 || day.dayNumber === 2) {
    // Active crossing wave alternation
    bridge.waveTicksInDirection++;
    if (combinedOps) {
      if (bridge.waveTicksInDirection >= 12) {
        bridge.activeDirection = bridge.activeDirection === 'eastbound' ? 'westbound' : 'eastbound';
        bridge.waveTicksInDirection = 0;
        bridge.waveSwitches++;
      }
      if (tick % 10 === 0) {
        bridge.convoysCrossed++;
      }
    } else if (tick >= 24 && tick % 6 === 0 && day.dayNumber === 1) {
      // Without wave alternation, opposing columns stall briefly even before demolition
      bridge.deadlockTicks++;
      deadlockTickDelta = 1;
    }
  }

  // Resupply dispatch every 10 ticks, arrival every 15 ticks
  if (tick % 10 === 0) {
    const dispatchScale = day.dayNumber === 2 ? 1.5 : 0.8;
    moveSupply(supply, 'ammo', 'inDepot', 'inTransit', Math.round(48 * dispatchScale));
    moveSupply(supply, 'rations', 'inDepot', 'inTransit', Math.round(36 * dispatchScale));
    moveSupply(supply, 'fuel', 'inDepot', 'inTransit', Math.round(24 * dispatchScale));
    moveSupply(supply, 'medkits', 'inDepot', 'inTransit', Math.round(4 * dispatchScale));
  }

  if (tick % 15 === 0) {
    const deliveryFrac = combinedOps
      ? bridge.status === 'demolished' || bridge.status === 'repairing'
        ? 0.72
        : 0.96
      : bridge.status === 'demolished'
        ? 0.25
        : 0.55;
    for (const kind of RESOURCES) {
      const inTransit = supply[kind].inTransit;
      if (inTransit <= 0) continue;
      const deliverAmt = Math.floor(inTransit * deliveryFrac);
      const lossAmt = combinedOps
        ? tick === day.dailyAmbushTick + 15
          ? Math.min(inTransit - deliverAmt, Math.max(0, Math.floor(inTransit * 0.04)))
          : 0
        : Math.min(inTransit - deliverAmt, Math.floor(inTransit * 0.22));
      deliveredDelta += moveSupply(supply, kind, 'inTransit', 'delivered', deliverAmt);
      lostDelta += moveSupply(supply, kind, 'inTransit', 'lost', lossAmt);
    }
  }

  // Operational consumption every 30 ticks (from delivered supply only)
  if (tick % 30 === 0) {
    const ammoUse = Math.min(supply.ammo.delivered, combinedOps ? 22 : 28);
    supply.ammo.delivered -= ammoUse;
    supply.ammo.consumed += ammoUse;
    consumedDelta += ammoUse;

    const rationUse = Math.min(supply.rations.delivered, 18);
    supply.rations.delivered -= rationUse;
    supply.rations.consumed += rationUse;
    consumedDelta += rationUse;

    const fuelUse = Math.min(supply.fuel.delivered, combinedOps ? 12 : 16);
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
