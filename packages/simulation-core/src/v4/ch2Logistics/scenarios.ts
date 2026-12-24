/**
 * Deterministic scenario factories & comparison runners for Neon #164 Delivery 50.
 * Strictly uses Neon dev seeds: 118,000,000 - 118,849,999.
 */

import {
  checkConservationInvariant,
  computeCurrentTotals,
  createEmptySinks,
} from './conservation.js';
import {
  applyPlayerChoice,
  buildNextBattleState,
  enforceNoInstantRefill,
  stepCh2Logistics,
} from './operations.js';
import {
  assertDevSeed,
  createSeededRng,
  type Ch2ConservationReport,
  type Ch2LogisticsState,
  type Ch2NextBattleState,
} from './types.js';

export interface Ch2ScenarioOptions {
  convoyDelayTicks?: number;
  controlMode?: boolean;
}

export function createCh2LogisticsScenario(
  seed: number,
  options: Ch2ScenarioOptions = {},
): Ch2LogisticsState {
  assertDevSeed(seed);
  const rng = createSeededRng(seed);
  const jitter = (max: number) => Math.floor(rng() * (max + 1));

  const convoyDistance = 200; // meters
  const speedPerTick = 10; // meters/tick => 20 ticks real travel time
  const scheduledArrivalTick = convoyDistance / speedPerTick; // 20
  const delayTicks = options.convoyDelayTicks ?? 0;

  const state: Ch2LogisticsState = {
    version: 'neon-d50-ch2-logistics-v1',
    seed,
    tick: 0,
    formations: [
      {
        id: 'vanguard-0',
        name: '1st Vanguard Column',
        owner: 0,
        isReserve: false,
        x: 100,
        z: 0,
        activeOrder: 'HOLD_DEPOT',
        exhaustion: 140 + jitter(20),
        personnel: {
          effectives: 120 + jitter(10),
          engineers: 12,
          wounded: 14,
          casualties: 4,
          rescueCapacity: 18,
        },
        resources: {
          ammunition: 360 + jitter(40),
          mounts: 18,
          stock: 30,
        },
        recoveryJob: null,
      },
      {
        id: 'reserve-0',
        name: '2nd Reserve Brigade',
        owner: 0,
        isReserve: true,
        x: -40,
        z: -60,
        activeOrder: 'ESCORT_CONVOY',
        exhaustion: 40,
        personnel: {
          effectives: 80,
          engineers: 6,
          wounded: 2,
          casualties: 0,
          rescueCapacity: 12,
        },
        resources: {
          ammunition: 240,
          mounts: 16,
          stock: 20,
        },
        recoveryJob: null,
      },
    ],
    depots: [
      {
        id: 'depot-north',
        name: 'North Supply Depot',
        owner: 0,
        x: 200,
        z: 0,
        integrity: 680,
        resources: {
          ammunition: 200,
          mounts: 10,
          stock: 110,
        },
        engineersAssigned: 8,
        woundedHeld: 10,
        rescueCapacity: 12,
        repairJob: null,
      },
    ],
    convoys: [
      {
        id: 'convoy-alpha',
        name: 'Alpha Relief Convoy',
        owner: 0,
        targetFormationId: 'vanguard-0',
        targetDepotId: 'depot-north',
        fromX: 0,
        fromZ: 0,
        toX: 200,
        toZ: 0,
        x: 0,
        z: 0,
        speedPerTick,
        totalDistance: convoyDistance,
        distanceTraveled: 0,
        dispatchedAtTick: 0,
        scheduledArrivalTick,
        delayTicks,
        actualArrivalTick: null,
        status: 'EN_ROUTE',
        resources: {
          ammunition: 180,
          mounts: 8,
          stock: 60,
        },
        personnel: {
          effectives: 10,
          engineers: 4,
          wounded: 0,
          casualties: 0,
          rescueCapacity: 6,
        },
      },
    ],
    sinks: createEmptySinks(),
    baselineTotals: { people: 0, ammunition: 0, mounts: 0, stock: 0 },
    orderChanges: [],
    ownershipChanges: [],
    choices: [],
    events: [],
    lateConvoyImpacted: false,
    controlMode: options.controlMode ?? false,
  };

  state.baselineTotals = computeCurrentTotals(state);
  return state;
}

export interface BeforeAfterComparisonResult {
  seed: number;
  beforeOnTime: {
    activeOrderAfter: string;
    actualArrivalTick: number | null;
    exhaustion: number;
    stockRemaining: number;
    nextBattle: Ch2NextBattleState;
    conservation: Ch2ConservationReport;
  };
  afterLate: {
    activeOrderAfter: string;
    actualArrivalTick: number | null;
    exhaustion: number;
    stockRemaining: number;
    nextBattle: Ch2NextBattleState;
    conservation: Ch2ConservationReport;
  };
  orderChangedByLateConvoy: boolean;
  nextBattleStateChanged: boolean;
}

export function runBeforeAfterComparison(seed: number): BeforeAfterComparisonResult {
  const before = createCh2LogisticsScenario(seed, { convoyDelayTicks: 0 });
  const after = createCh2LogisticsScenario(seed, { convoyDelayTicks: 12 });

  // Run both to tick 35 so both convoys have arrived
  stepCh2Logistics(before, 35);
  stepCh2Logistics(after, 35);

  const beforeVan = before.formations[0];
  const afterVan = after.formations[0];
  const beforeNB = buildNextBattleState(before);
  const afterNB = buildNextBattleState(after);

  return {
    seed,
    beforeOnTime: {
      activeOrderAfter: beforeVan.activeOrder,
      actualArrivalTick: before.convoys[0].actualArrivalTick,
      exhaustion: beforeVan.exhaustion,
      stockRemaining: beforeVan.resources.stock + before.depots[0].resources.stock,
      nextBattle: beforeNB,
      conservation: checkConservationInvariant(before),
    },
    afterLate: {
      activeOrderAfter: afterVan.activeOrder,
      actualArrivalTick: after.convoys[0].actualArrivalTick,
      exhaustion: afterVan.exhaustion,
      stockRemaining: afterVan.resources.stock + after.depots[0].resources.stock,
      nextBattle: afterNB,
      conservation: checkConservationInvariant(after),
    },
    orderChangedByLateConvoy: beforeVan.activeOrder !== afterVan.activeOrder,
    nextBattleStateChanged:
      beforeNB.formations[0].activeOrder !== afterNB.formations[0].activeOrder ||
      beforeNB.formations[0].exhaustion !== afterNB.formations[0].exhaustion ||
      beforeNB.consumedStock !== afterNB.consumedStock,
  };
}

export interface ChoiceComparisonResult {
  seed: number;
  abandonToSavePeople: {
    savedPeople: number;
    abandonedStock: number;
    abandonedAmmo: number;
    abandonedMounts: number;
    depotOwnerAfter: number;
    reserveExhaustion: number;
    vanguardOrder: string;
    conservationOk: boolean;
  };
  spendReserveToHoldDepot: {
    savedPeople: number;
    abandonedStock: number;
    spentAmmo: number;
    consumedStock: number;
    reserveCasualties: number;
    reserveWounded: number;
    depotOwnerAfter: number;
    reserveExhaustion: number;
    vanguardOrder: string;
    conservationOk: boolean;
  };
}

export function runChoiceComparison(seed: number): ChoiceComparisonResult {
  const sAbandon = createCh2LogisticsScenario(seed, { convoyDelayTicks: 0 });
  const sHold = createCh2LogisticsScenario(seed, { convoyDelayTicks: 0 });

  applyPlayerChoice(sAbandon, 'ABANDON_SUPPLIES_SAVE_PEOPLE', 'depot-north', 'reserve-0', 'vanguard-0');
  applyPlayerChoice(sHold, 'SPEND_RESERVE_HOLD_DEPOT', 'depot-north', 'reserve-0', 'vanguard-0');

  const cA = sAbandon.choices[0];
  const cH = sHold.choices[0];
  const resH = sHold.formations.find((f) => f.id === 'reserve-0')!;

  return {
    seed,
    abandonToSavePeople: {
      savedPeople: cA.savedPeople,
      abandonedStock: cA.abandonedStock,
      abandonedAmmo: cA.abandonedAmmo,
      abandonedMounts: cA.abandonedMounts,
      depotOwnerAfter: cA.depotOwnerAfter,
      reserveExhaustion: sAbandon.formations.find((f) => f.id === 'reserve-0')!.exhaustion,
      vanguardOrder: sAbandon.formations.find((f) => f.id === 'vanguard-0')!.activeOrder,
      conservationOk: checkConservationInvariant(sAbandon).ok,
    },
    spendReserveToHoldDepot: {
      savedPeople: cH.savedPeople,
      abandonedStock: cH.abandonedStock,
      spentAmmo: sHold.sinks.spentAmmo,
      consumedStock: sHold.sinks.consumedStock,
      reserveCasualties: resH.personnel.casualties,
      reserveWounded: resH.personnel.wounded,
      depotOwnerAfter: cH.depotOwnerAfter,
      reserveExhaustion: resH.exhaustion,
      vanguardOrder: sHold.formations.find((f) => f.id === 'vanguard-0')!.activeOrder,
      conservationOk: checkConservationInvariant(sHold).ok,
    },
  };
}

export interface FailureCaseResult {
  seed: number;
  brokenConservationCaught: boolean;
  conservationErrors: string[];
  instantRefillCaught: boolean;
  instantRefillError: string;
}

export function runFailureCase(seed: number): FailureCaseResult {
  const broken = createCh2LogisticsScenario(seed, { convoyDelayTicks: 0 });
  // Intentionally inject phantom ammunition (+50) and drop 1 wounded person (-1)
  broken.formations[0].resources.ammunition += 50;
  broken.formations[0].personnel.wounded -= 1;
  const report = checkConservationInvariant(broken);

  const refillTest = createCh2LogisticsScenario(seed, { convoyDelayTicks: 0 });
  let instantRefillCaught = false;
  let instantRefillError = '';
  try {
    enforceNoInstantRefill(refillTest, 'vanguard-0', 100);
  } catch (err) {
    instantRefillCaught = true;
    instantRefillError = err instanceof Error ? err.message : String(err);
  }

  return {
    seed,
    brokenConservationCaught: !report.ok && report.deltas.ammunition === 50 && report.deltas.people === -1,
    conservationErrors: report.errors,
    instantRefillCaught,
    instantRefillError,
  };
}

export interface ControlCaseResult {
  seed: number;
  orderChanged: boolean;
  exhaustionDelta: number;
  lateConvoyImpacted: boolean;
  conservationOk: boolean;
  deltas: { people: number; ammunition: number; mounts: number; stock: number };
}

export function runControlCase(seed: number): ControlCaseResult {
  const ctrl = createCh2LogisticsScenario(seed, { convoyDelayTicks: 0, controlMode: true });
  const initialOrder = ctrl.formations[0].activeOrder;
  const initialExhaustion = ctrl.formations[0].exhaustion;

  stepCh2Logistics(ctrl, 30);
  const report = checkConservationInvariant(ctrl);

  return {
    seed,
    orderChanged: ctrl.formations[0].activeOrder !== initialOrder || ctrl.orderChanges.length > 0,
    exhaustionDelta: ctrl.formations[0].exhaustion - initialExhaustion,
    lateConvoyImpacted: ctrl.lateConvoyImpacted,
    conservationOk: report.ok,
    deltas: report.deltas,
  };
}
