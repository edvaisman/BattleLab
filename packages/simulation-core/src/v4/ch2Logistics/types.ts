/**
 * Neon #164 Delivery 50 — Ch2 Logistics with Consequences
 * Strictly additive module under packages/simulation-core/src/v4/ch2Logistics/.
 * Zero process.env flags. All resource/personnel accounting uses exact integers.
 */

export const NEON_SEED_MIN = 118_000_000;
export const NEON_SEED_DEV_MAX = 118_849_999;
export const NEON_SEED_SEALED_MIN = 118_850_000;
export const NEON_SEED_MAX = 118_999_999;

export type SideId = 0 | 1;

export type Ch2ActiveOrder =
  | 'HOLD_DEPOT'
  | 'ADVANCE'
  | 'RESUPPLY_WAIT'
  | 'WITHDRAW_SAVE_PEOPLE'
  | 'ESCORT_CONVOY'
  | 'RALLY';

export type Ch2ConvoyStatus =
  | 'EN_ROUTE'
  | 'DELAYED'
  | 'ARRIVED'
  | 'CAPTURED'
  | 'DIVERTED';

export type Ch2ChoiceOption =
  | 'ABANDON_SUPPLIES_SAVE_PEOPLE'
  | 'SPEND_RESERVE_HOLD_DEPOT';

export type Ch2OrderChangeReason =
  | 'LATE_CONVOY'
  | 'CONVOY_ARRIVED_ON_TIME'
  | 'DEPOT_ABANDONED'
  | 'RESERVE_COMMITTED'
  | 'OWNERSHIP_CHANGE'
  | 'EXHAUSTION'
  | 'RECOVERY_COMPLETE'
  | 'CONTROL_NOOP';

export interface Ch2ResourcePool {
  ammunition: number;
  mounts: number;
  stock: number;
}

export interface Ch2PersonnelPool {
  effectives: number;
  engineers: number;
  wounded: number;
  casualties: number;
  /** Stretcher/wagon slots for evacuating wounded or saving personnel (capacity, not headcount). */
  rescueCapacity: number;
}

export interface Ch2RecoveryJob {
  woundedCount: number;
  totalDurationTicks: number;
  remainingTicks: number;
}

export interface Ch2RepairJob {
  targetIntegrity: number;
  totalDurationTicks: number;
  remainingTicks: number;
  engineersAssigned: number;
}

export interface Ch2FormationState {
  id: string;
  name: string;
  owner: SideId;
  isReserve: boolean;
  x: number;
  z: number;
  activeOrder: Ch2ActiveOrder;
  /** Integer permille [0, 1000]. 0 = fresh, 1000 = completely exhausted. */
  exhaustion: number;
  personnel: Ch2PersonnelPool;
  resources: Ch2ResourcePool;
  recoveryJob: Ch2RecoveryJob | null;
}

export interface Ch2DepotState {
  id: string;
  name: string;
  owner: SideId;
  x: number;
  z: number;
  /** Integer permille [0, 1000]. */
  integrity: number;
  resources: Ch2ResourcePool;
  engineersAssigned: number;
  woundedHeld: number;
  rescueCapacity: number;
  repairJob: Ch2RepairJob | null;
}

export interface Ch2ConvoyState {
  id: string;
  name: string;
  owner: SideId;
  targetFormationId: string;
  targetDepotId: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  x: number;
  z: number;
  /** Distance progressed per simulation tick (meters/tick, positive). */
  speedPerTick: number;
  totalDistance: number;
  distanceTraveled: number;
  dispatchedAtTick: number;
  scheduledArrivalTick: number;
  delayTicks: number;
  actualArrivalTick: number | null;
  status: Ch2ConvoyStatus;
  resources: Ch2ResourcePool;
  personnel: Ch2PersonnelPool;
}

export interface Ch2Sinks {
  spentAmmo: number;
  abandonedAmmo: number;
  destroyedAmmo: number;
  lostMounts: number;
  abandonedMounts: number;
  consumedStock: number;
  abandonedStock: number;
  destroyedStock: number;
  evacuatedEffectives: number;
  evacuatedEngineers: number;
  evacuatedWounded: number;
  /** Non-active casualties from captured/destroyed units. */
  sinkCasualties: number;
}

export interface Ch2LedgerTotals {
  people: number;
  ammunition: number;
  mounts: number;
  stock: number;
}

export interface Ch2OrderChangeRecord {
  tick: number;
  formationId: string;
  fromOrder: Ch2ActiveOrder;
  toOrder: Ch2ActiveOrder;
  reason: Ch2OrderChangeReason;
  detail: string;
}

export interface Ch2OwnershipChangeRecord {
  tick: number;
  depotId: string;
  fromOwner: SideId;
  toOwner: SideId;
  carriedAmmunition: number;
  carriedMounts: number;
  carriedStock: number;
  carriedEngineers: number;
  carriedWounded: number;
  carriedRescueCapacity: number;
}

export interface Ch2ChoiceRecord {
  tick: number;
  choice: Ch2ChoiceOption;
  depotId: string;
  reserveFormationId: string;
  savedPeople: number;
  abandonedStock: number;
  abandonedAmmo: number;
  abandonedMounts: number;
  reserveExhaustionDelta: number;
  depotOwnerAfter: SideId;
}

export interface Ch2EventLogEntry {
  tick: number;
  kind:
    | 'SPLIT'
    | 'TRANSFER'
    | 'OWNERSHIP_CHANGE'
    | 'DEFEAT'
    | 'CONVOY_DELAYED'
    | 'CONVOY_ARRIVED'
    | 'ORDER_CHANGED'
    | 'REPAIR_STARTED'
    | 'REPAIR_COMPLETE'
    | 'RECOVERY_STARTED'
    | 'RECOVERY_COMPLETE'
    | 'CHOICE_APPLIED'
    | 'INSTANT_REFILL_REJECTED';
  detail: string;
}

export interface Ch2ConservationReport {
  ok: boolean;
  errors: string[];
  baselineTotals: Ch2LedgerTotals;
  currentTotals: Ch2LedgerTotals;
  deltas: Ch2LedgerTotals;
}

export interface Ch2NextBattleState {
  seed: number;
  capturedAtTick: number;
  formations: Array<{
    id: string;
    owner: SideId;
    isReserve: boolean;
    activeOrder: Ch2ActiveOrder;
    exhaustion: number;
    effectives: number;
    engineers: number;
    wounded: number;
    casualties: number;
    rescueCapacity: number;
    ammunition: number;
    mounts: number;
    stock: number;
  }>;
  depots: Array<{
    id: string;
    owner: SideId;
    integrity: number;
    ammunition: number;
    mounts: number;
    stock: number;
    engineersAssigned: number;
    woundedHeld: number;
    rescueCapacity: number;
  }>;
  evacuatedPeople: number;
  abandonedTotalResources: Ch2ResourcePool;
  spentAmmo: number;
  consumedStock: number;
  lostMounts: number;
  lateConvoyImpacted: boolean;
  choiceApplied: Ch2ChoiceOption | null;
  conservationOk: boolean;
  totals: Ch2LedgerTotals;
}

export interface Ch2LogisticsState {
  version: 'neon-d50-ch2-logistics-v1';
  seed: number;
  tick: number;
  formations: Ch2FormationState[];
  depots: Ch2DepotState[];
  convoys: Ch2ConvoyState[];
  sinks: Ch2Sinks;
  baselineTotals: Ch2LedgerTotals;
  orderChanges: Ch2OrderChangeRecord[];
  ownershipChanges: Ch2OwnershipChangeRecord[];
  choices: Ch2ChoiceRecord[];
  events: Ch2EventLogEntry[];
  lateConvoyImpacted: boolean;
  controlMode: boolean;
}

export function assertDevSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < NEON_SEED_MIN || seed > NEON_SEED_DEV_MAX) {
    throw new Error(
      `Seed ${seed} outside Neon dev range [${NEON_SEED_MIN}, ${NEON_SEED_DEV_MAX}]`,
    );
  }
}

/** Deterministic Mulberry32 PRNG strictly seeded by integer seed. */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
