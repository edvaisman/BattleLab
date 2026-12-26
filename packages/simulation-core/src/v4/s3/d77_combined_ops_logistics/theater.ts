import {
  createArbiterCounters,
  pickAlternateCrossing,
  stepCoordinatedCrossing,
  stepNaiveCrossing,
} from './arbiter.js';
import {
  addBundleInto,
  assertConservationLedger,
  computeConservationLedger,
  consumeCommodity,
  loseCommodity,
  sumBundle,
  transferBundle,
  zeroBundle,
} from './conservation.js';
import {
  stepEngineerBridgeRepair,
  triggerBridgeDemolition,
  type DemolitionSchedule,
} from './engineerRecovery.js';
import {
  DEFAULT_COMBINED_OPS_CONFIG,
  type ArbiterConfig,
  type CrossingState,
  type DepotState,
  type SupplyBundle,
  type TheaterEvent,
  type TheaterMetrics,
  type TheaterMode,
  type TheaterRunResult,
  type UnitState,
} from './types.js';

/** Deterministic Mulberry32 PRNG (no Math.random, no ambient env flags). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic FNV-1a 64-bit digest encoded as 16 lowercase hex chars. */
function fnv1a64Hex(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

function buildCrossings(): CrossingState[] {
  return [
    {
      id: 'central_bridge',
      kind: 'bridge',
      capacity: 2,
      traversalTicks: 8,
      status: 'open',
      activeDirection: null,
      waveStartTick: 0,
      lastEntryTick: -999,
      waveEntriesCount: 0,
      deadlockTicks: 0,
      inDeadlock: false,
      repairProgress: 0,
      repairRequiredWork: 36,
      demolishedAtTick: null,
      repairedAtTick: null,
      permanentlyCleared: false,
      interruptCount: 0,
      lastInterruptReason: null,
      threatTicks: 0,
      workTicks: 0,
      crossingsCompleted: 0,
      occupantIds: [],
    },
    {
      id: 'north_bridge',
      kind: 'bridge',
      capacity: 2,
      traversalTicks: 10,
      status: 'open',
      activeDirection: null,
      waveStartTick: 0,
      lastEntryTick: -999,
      waveEntriesCount: 0,
      deadlockTicks: 0,
      inDeadlock: false,
      repairProgress: 0,
      repairRequiredWork: 36,
      demolishedAtTick: null,
      repairedAtTick: null,
      permanentlyCleared: false,
      interruptCount: 0,
      lastInterruptReason: null,
      threatTicks: 0,
      workTicks: 0,
      crossingsCompleted: 0,
      occupantIds: [],
    },
    {
      id: 'west_ford',
      kind: 'ford',
      capacity: 1,
      traversalTicks: 14,
      status: 'open',
      activeDirection: null,
      waveStartTick: 0,
      lastEntryTick: -999,
      waveEntriesCount: 0,
      deadlockTicks: 0,
      inDeadlock: false,
      repairProgress: 0,
      repairRequiredWork: 28,
      demolishedAtTick: null,
      repairedAtTick: null,
      permanentlyCleared: false,
      interruptCount: 0,
      lastInterruptReason: null,
      threatTicks: 0,
      workTicks: 0,
      crossingsCompleted: 0,
      occupantIds: [],
    },
  ];
}

function makeUnit(
  id: string,
  kind: UnitState['kind'],
  priorityClass: UnitState['priorityClass'],
  direction: UnitState['direction'],
  assignedCrossingId: string,
  departureTick: number,
  internalSupplies: SupplyBundle,
): UnitState {
  return {
    id,
    kind,
    priorityClass,
    direction,
    status: 'approaching',
    assignedCrossingId,
    originalCrossingId: assignedCrossingId,
    departureTick,
    waitingSinceTick: null,
    totalWaitTicks: 0,
    crossingStartTick: null,
    crossingTicksRemaining: 0,
    rerouteTransitRemaining: 0,
    arrivedAtTick: null,
    cargo: zeroBundle(),
    internalSupplies,
    wasDisrupted: false,
    recoveredAfterDisruption: false,
    wasDiverted: false,
    starvationTicks: 0,
    activeTicks: 0,
    inDeadlock: false,
  };
}

/**
 * Runs the combined-operations `river_logistics_corridor` theater for one seed and mode.
 * Tests all three mechanics simultaneously under fire:
 *   1. Exact integer supply conservation (ammo/rations/fuel/medkits)
 *   2. Bidirectional bridge alternation under head-on convoy + combat column traffic
 *   3. Mid-crossing bridge demolition + interruptible live engineer repair + convoy recovery
 */
export function runCombinedOpsTheater(
  seed: number,
  mode: TheaterMode,
  configOverrides: Partial<ArbiterConfig> = {},
): TheaterRunResult {
  const config: ArbiterConfig = { ...DEFAULT_COMBINED_OPS_CONFIG, ...configOverrides };
  const rng = mulberry32(seed);
  const isCoordinated = mode === 'combined_ops_v4';

  const crossings = buildCrossings();
  const crossingMap = new Map<string, CrossingState>(crossings.map((c) => [c.id, c]));

  const depots: DepotState[] = [
    {
      id: 'west_depot',
      side: 'west',
      stock: {
        ammo: 1200 + Math.floor(rng() * 200),
        rations: 900 + Math.floor(rng() * 150),
        fuel: 600 + Math.floor(rng() * 120),
        medkits: 360 + Math.floor(rng() * 60),
      },
    },
    {
      id: 'east_depot',
      side: 'east',
      stock: {
        ammo: 800 + Math.floor(rng() * 150),
        rations: 600 + Math.floor(rng() * 120),
        fuel: 400 + Math.floor(rng() * 80),
        medkits: 240 + Math.floor(rng() * 40),
      },
    },
  ];

  // Track exact integer conservation totals
  const spawned: SupplyBundle = zeroBundle();
  const delivered: SupplyBundle = zeroBundle();
  const consumed: SupplyBundle = zeroBundle();
  const lost: SupplyBundle = zeroBundle();
  addBundleInto(spawned, depots[0].stock);
  addBundleInto(spawned, depots[1].stock);

  // Build opposing columns that converge on central_bridge simultaneously
  const units: UnitState[] = [
    makeUnit('wounded_evac_0', 'wounded_evac', 'retreating_wounded', 'westbound', 'central_bridge', 4, {
      ammo: 40,
      rations: 50,
      fuel: 30,
      medkits: 40,
    }),
    makeUnit('convoy_east_1', 'convoy', 'convoy', 'eastbound', 'central_bridge', 4, {
      ammo: 30,
      rations: 40,
      fuel: 40,
      medkits: 10,
    }),
    makeUnit('convoy_east_2', 'convoy', 'convoy', 'eastbound', 'central_bridge', 12, {
      ammo: 30,
      rations: 40,
      fuel: 40,
      medkits: 10,
    }),
    makeUnit('relief_col_west_1', 'combat_column', 'relief_column', 'westbound', 'central_bridge', 10, {
      ammo: 90,
      rations: 70,
      fuel: 50,
      medkits: 20,
    }),
    makeUnit('convoy_east_3', 'convoy', 'convoy', 'eastbound', 'central_bridge', 22, {
      ammo: 30,
      rations: 40,
      fuel: 40,
      medkits: 10,
    }),
    makeUnit('convoy_west_1', 'convoy', 'convoy', 'westbound', 'central_bridge', 26, {
      ammo: 30,
      rations: 40,
      fuel: 40,
      medkits: 10,
    }),
    makeUnit('combat_col_east_1', 'combat_column', 'standard', 'eastbound', 'north_bridge', 8, {
      ammo: 100,
      rations: 80,
      fuel: 55,
      medkits: 20,
    }),
    makeUnit('combat_col_west_2', 'combat_column', 'standard', 'westbound', 'north_bridge', 10, {
      ammo: 100,
      rations: 80,
      fuel: 55,
      medkits: 20,
    }),
    makeUnit('convoy_east_4', 'convoy', 'convoy', 'eastbound', 'central_bridge', 42, {
      ammo: 30,
      rations: 40,
      fuel: 40,
      medkits: 10,
    }),
    makeUnit('convoy_east_5', 'convoy', 'convoy', 'eastbound', 'north_bridge', 30, {
      ammo: 30,
      rations: 40,
      fuel: 40,
      medkits: 10,
    }),
  ];

  // Record spawned internal supplies into exact baseline
  for (const u of units) {
    addBundleInto(spawned, u.internalSupplies);
  }

  // Load convoys from their origin depots using exact integer transfers
  for (const u of units) {
    if (u.kind !== 'convoy') continue;
    const originDepot = u.direction === 'eastbound' ? depots[0] : depots[1];
    const load: SupplyBundle = {
      ammo: Math.min(180, originDepot.stock.ammo),
      rations: Math.min(140, originDepot.stock.rations),
      fuel: Math.min(90, originDepot.stock.fuel),
      medkits: Math.min(50, originDepot.stock.medkits),
    };
    transferBundle(originDepot.stock, u.cargo, load, `load_${u.id}`);
  }

  // Seed-driven demolition schedule targeting central_bridge mid-crossing
  const demolitionTick = 32 + Math.floor(rng() * 10);
  const demolitionSchedule: DemolitionSchedule = {
    crossingId: 'central_bridge',
    demolitionTick,
    threatWindowStart: demolitionTick + 10,
    threatWindowEnd: demolitionTick + 20,
    interruptStart: demolitionTick + 24,
    interruptEnd: demolitionTick + 32,
  };

  const counters = createArbiterCounters();
  const events: TheaterEvent[] = [];
  let engineerWorkTicks = 0;
  let engineerThreatTicks = 0;
  let engineerInterrupts = 0;
  let bridgesDemolished = 0;
  let bridgesRepaired = 0;

  // Main deterministic simulation loop
  for (let tick = 0; tick < config.maxTicks; tick++) {
    // 1. Scheduled bridge demolition mid-crossing
    if (tick === demolitionSchedule.demolitionTick) {
      const target = crossingMap.get(demolitionSchedule.crossingId)!;
      const halted = triggerBridgeDemolition(target, units, tick, config, events, isCoordinated);
      bridgesDemolished++;

      // Apply exact integer loss under artillery fire to halted convoys
      for (const h of halted) {
        if (h.kind === 'convoy') {
          const lossAmmo = Math.min(12, h.cargo.ammo);
          const lossFuel = Math.min(8, h.cargo.fuel);
          if (lossAmmo > 0 || lossFuel > 0) {
            loseCommodity(h.cargo, lost, 'ammo', lossAmmo);
            loseCommodity(h.cargo, lost, 'fuel', lossFuel);
            events.push({
              tick,
              type: 'supply_loss_under_fire',
              crossingId: target.id,
              unitId: h.id,
              detail: `Lost ${lossAmmo} ammo, ${lossFuel} fuel during demolition strike`,
            });
          }
        }
        // Coordinated mode reroutes halted convoys/columns immediately to open alternate crossing
        if (isCoordinated) {
          const alt = pickAlternateCrossing(target.id, crossings, h.kind);
          if (alt) {
            h.assignedCrossingId = alt.id;
            h.status = 'rerouting';
            h.wasDiverted = true;
            h.rerouteTransitRemaining = alt.kind === 'ford' ? 6 : 5;
            counters.fordDiversions++;
            events.push({
              tick,
              type: 'convoy_rerouted',
              crossingId: target.id,
              unitId: h.id,
              detail: `Halted unit rerouted to ${alt.id}`,
            });
          }
        }
      }
    }

    // 2. Live interruptible engineer repair (coordinated mode only)
    if (isCoordinated && tick > demolitionSchedule.demolitionTick) {
      const target = crossingMap.get(demolitionSchedule.crossingId)!;
      if (!target.permanentlyCleared && target.demolishedAtTick !== null) {
        const res = stepEngineerBridgeRepair(target, demolitionSchedule, tick, config, events);
        engineerWorkTicks += res.workTick;
        engineerThreatTicks += res.threatTick;
        if (res.interrupted) {
          engineerInterrupts = target.interruptCount;
        }
        if (res.repaired) {
          bridgesRepaired++;
          engineerInterrupts = target.interruptCount;
        }
      }
    }

    // 3. Advance unit movement, rerouting, crossings, and consumption
    for (const u of units) {
      if (u.status === 'arrived' || u.status === 'lost') continue;
      if (tick < u.departureTick) continue;

      u.activeTicks++;

      // Periodic consumption under fire (exact integers)
      if (tick % 10 === 0) {
        consumeCommodity(u.internalSupplies, consumed, 'ammo', u.kind === 'combat_column' ? 3 : 1);
        consumeCommodity(u.internalSupplies, consumed, 'rations', 2);
        consumeCommodity(u.internalSupplies, consumed, 'fuel', 1);
      }

      // Starvation check: zero ammo or zero rations while active
      if (u.internalSupplies.ammo === 0 || u.internalSupplies.rations === 0) {
        u.starvationTicks++;
      }

      if (u.status === 'approaching') {
        if (tick >= u.departureTick + 8) {
          u.status = 'waiting_mouth';
          u.waitingSinceTick = tick;
        }
      } else if (u.status === 'rerouting') {
        u.rerouteTransitRemaining--;
        if (u.rerouteTransitRemaining <= 0) {
          u.status = 'waiting_mouth';
          u.waitingSinceTick = tick;
        }
      } else if (u.status === 'waiting_mouth') {
        u.totalWaitTicks++;
      } else if (u.status === 'crossing') {
        u.crossingTicksRemaining--;
        if (u.crossingTicksRemaining <= 0) {
          const c = crossingMap.get(u.assignedCrossingId)!;
          c.occupantIds = c.occupantIds.filter((id) => id !== u.id);
          c.crossingsCompleted++;
          u.status = 'arrived';
          u.arrivedAtTick = tick;
          u.inDeadlock = false;
          if (u.wasDisrupted) {
            u.recoveredAfterDisruption = true;
          }
          // Deliver exact integer cargo to delivered sink
          if (u.kind === 'convoy' && sumBundle(u.cargo) > 0) {
            const qty = sumBundle(u.cargo);
            transferBundle(u.cargo, delivered, { ...u.cargo }, `deliver_${u.id}`);
            events.push({
              tick,
              type: 'convoy_delivered',
              crossingId: c.id,
              unitId: u.id,
              detail: `Delivered ${qty} supply units via ${c.id}`,
            });
          }
        }
      }
    }

    // 4. Crossing arbitration
    for (const c of crossings) {
      const waitingEast = units.filter(
        (u) => u.assignedCrossingId === c.id && u.status === 'waiting_mouth' && u.direction === 'eastbound',
      );
      const waitingWest = units.filter(
        (u) => u.assignedCrossingId === c.id && u.status === 'waiting_mouth' && u.direction === 'westbound',
      );
      if (isCoordinated) {
        stepCoordinatedCrossing(c, crossings, waitingEast, waitingWest, tick, config, counters, events);
      } else {
        stepNaiveCrossing(c, waitingEast, waitingWest, tick, counters, events);
      }
    }
  }

  // Exact integer conservation check (throws on any non-zero drift)
  const ledger = computeConservationLedger(spawned, depots, units, delivered, consumed, lost);
  assertConservationLedger(ledger);

  // Aggregate metrics
  const convoys = units.filter((u) => u.kind === 'convoy');
  const disruptedConvoys = convoys.filter((u) => u.wasDisrupted).length;
  const recoveredConvoys = convoys.filter((u) => u.wasDisrupted && u.recoveredAfterDisruption).length;
  const totalActiveUnitTicks = units.reduce((acc, u) => acc + u.activeTicks, 0);
  const starvationTicks = units.reduce((acc, u) => acc + u.starvationTicks, 0);
  const unitsArrived = units.filter((u) => u.status === 'arrived').length;
  const meanWaitTicks =
    units.length > 0
      ? Number((units.reduce((acc, u) => acc + u.totalWaitTicks, 0) / units.length).toFixed(2))
      : 0;

  const headOnDeadlockOccurred = counters.deadlocksDetected > 0;
  const supplyDeliveryRatio =
    ledger.totalSpawned > 0
      ? Number((ledger.totalDelivered / ledger.totalSpawned).toFixed(4))
      : 0;
  const bridgeRepairCompletion =
    bridgesDemolished > 0 ? Number((bridgesRepaired / bridgesDemolished).toFixed(4)) : 1;
  const convoyRecoveryCompletion =
    disruptedConvoys > 0 ? Number((recoveredConvoys / disruptedConvoys).toFixed(4)) : 1;

  // Compute canonical deterministic digest
  const digestPayload = JSON.stringify({
    seed,
    mode,
    delivered: ledger.byCommodity,
    drift: ledger.totalDrift,
    deadlockTicks: counters.headOnDeadlockTicks,
    bridgesRepaired,
    recoveredConvoys,
    units: units.map((u) => [u.id, u.status, u.arrivedAtTick, u.totalWaitTicks, u.assignedCrossingId]),
    crossings: crossings.map((c) => [c.id, c.status, c.repairedAtTick, c.crossingsCompleted, c.workTicks]),
  });
  const digest = fnv1a64Hex(digestPayload);

  const metrics: TheaterMetrics = {
    seed,
    mode,
    ticksExecuted: config.maxTicks,
    supplySpawnedTotal: ledger.totalSpawned,
    supplyDeliveredTotal: ledger.totalDelivered,
    supplyThroughput: ledger.totalDelivered,
    supplyDeliveryRatio,
    supplyInDepotTotal: ledger.totalInDepot,
    supplyInTransitTotal: ledger.totalInTransit,
    supplyConsumedTotal: ledger.totalConsumed,
    supplyLostTotal: ledger.totalLost,
    conservationDrift: ledger.totalDrift,
    conservationOk: ledger.ok,
    starvationRate:
      totalActiveUnitTicks > 0 ? Number((starvationTicks / totalActiveUnitTicks).toFixed(4)) : 0,
    starvationTicks,
    totalActiveUnitTicks,
    headOnDeadlockOccurred,
    headOnDeadlockRate: headOnDeadlockOccurred ? 1 : 0,
    headOnDeadlockTicks: counters.headOnDeadlockTicks,
    deadlocksDetected: counters.deadlocksDetected,
    deadlocksResolved: counters.deadlocksResolved,
    opposingMouthConflicts: counters.opposingMouthConflicts,
    waveSwitches: counters.waveSwitches,
    starvationSwitches: counters.starvationSwitches,
    fordDiversions: counters.fordDiversions,
    bridgesDemolished,
    bridgesRepaired,
    bridgeRepairCompletion,
    disruptedConvoys,
    recoveredConvoys,
    convoyRecoveryCompletion,
    engineerWorkTicks,
    engineerThreatTicks,
    engineerInterrupts,
    convoysDelivered: convoys.filter((u) => u.status === 'arrived').length,
    convoysTotal: convoys.length,
    unitsArrived,
    unitsTotal: units.length,
    meanWaitTicks,
    digest,
  };

  return { metrics, ledger, crossings, depots, units, events };
}
