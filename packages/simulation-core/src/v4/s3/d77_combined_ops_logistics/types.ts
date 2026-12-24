/**
 * Delivery 77: Combined-Ops Multi-Bridge Logistics & Engineer Alternation Stress Theater
 * Integrates D50 (exact integer supply conservation), D63 (choke-point multi-file waves
 * & interruptible engineer convoy recovery), and D67 (bidirectional bridge alternation).
 *
 * ZERO ambient env flags. Pure deterministic seeded simulation.
 */

export type TheaterMode = 'naive_baseline' | 'combined_ops_v4';

export type Commodity = 'ammo' | 'rations' | 'fuel' | 'medkits';

export const COMMODITIES: readonly Commodity[] = Object.freeze([
  'ammo',
  'rations',
  'fuel',
  'medkits',
]);

export interface SupplyBundle {
  ammo: number;
  rations: number;
  fuel: number;
  medkits: number;
}

export interface CommodityConservation {
  spawned: number;
  inDepot: number;
  inTransit: number;
  delivered: number;
  consumed: number;
  lost: number;
  drift: number;
  ok: boolean;
}

export interface ConservationLedger {
  byCommodity: Record<Commodity, CommodityConservation>;
  totalSpawned: number;
  totalInDepot: number;
  totalInTransit: number;
  totalDelivered: number;
  totalConsumed: number;
  totalLost: number;
  totalDrift: number;
  ok: boolean;
}

export type Direction = 'eastbound' | 'westbound';

export type TrafficPriorityClass =
  | 'retreating_wounded'
  | 'convoy'
  | 'relief_column'
  | 'standard';

export const PRIORITY_RANK: Record<TrafficPriorityClass, number> = {
  retreating_wounded: 0,
  convoy: 1,
  relief_column: 2,
  standard: 3,
};

export type CrossingKind = 'bridge' | 'ford';

export type CrossingStatus = 'open' | 'demolished' | 'repairing' | 'interrupted' | 'cleared';

export interface CrossingState {
  id: string;
  kind: CrossingKind;
  capacity: number;
  traversalTicks: number;
  status: CrossingStatus;
  /** Current active crossing wave direction, if any. */
  activeDirection: Direction | null;
  /** Tick when the current wave direction started. */
  waveStartTick: number;
  /** Tick when the last unit entered the crossing (headway spacing). */
  lastEntryTick: number;
  /** Units permitted into the current same-direction wave. */
  waveEntriesCount: number;
  /** Consecutive ticks both mouths had waiting opposing units without progress. */
  deadlockTicks: number;
  /** Whether this crossing is currently in an active head-on deadlock. */
  inDeadlock: boolean;
  /** Total engineer work units applied toward clearing/repair. */
  repairProgress: number;
  /** Total engineer work units required to reopen the crossing. */
  repairRequiredWork: number;
  /** Tick when demolition occurred (null if never demolished). */
  demolishedAtTick: number | null;
  /** Tick when repair completed (null if not yet repaired). */
  repairedAtTick: number | null;
  /** Whether permanently cleared after repair (D63/maneuver contract). */
  permanentlyCleared: boolean;
  /** Count of times engineer repair was interrupted under fire. */
  interruptCount: number;
  /** Reason for the last interruption, if any. */
  lastInterruptReason: string | null;
  /** Cumulative ticks spent repairing under hostile threat (0.5x rate). */
  threatTicks: number;
  /** Cumulative ticks engineers actively applied work. */
  workTicks: number;
  /** Total times this crossing was crossed. */
  crossingsCompleted: number;
  /** Current IDs of units actively inside the crossing lane. */
  occupantIds: string[];
}

export interface DepotState {
  id: string;
  side: 'west' | 'east';
  stock: SupplyBundle;
}

export type UnitKind = 'convoy' | 'combat_column' | 'wounded_evac' | 'engineer_team';

export type UnitStatus =
  | 'approaching'
  | 'waiting_mouth'
  | 'crossing'
  | 'halted_demolition'
  | 'rerouting'
  | 'arrived'
  | 'repairing'
  | 'lost';

export interface UnitState {
  id: string;
  kind: UnitKind;
  priorityClass: TrafficPriorityClass;
  direction: Direction;
  status: UnitStatus;
  /** Target crossing currently assigned to this unit. */
  assignedCrossingId: string;
  /** Original planned crossing before any diversion/reroute. */
  originalCrossingId: string;
  /** Tick when unit departed its origin depot/assembly area. */
  departureTick: number;
  /** Tick when unit arrived at its destination mouth and began waiting. */
  waitingSinceTick: number | null;
  /** Total ticks spent waiting at mouths. */
  totalWaitTicks: number;
  /** Tick when unit started crossing the active span. */
  crossingStartTick: number | null;
  /** Remaining ticks to finish traversing the crossing. */
  crossingTicksRemaining: number;
  /** Remaining ticks to travel after diversion/reroute to alternate mouth. */
  rerouteTransitRemaining: number;
  /** Tick when unit arrived at destination (null if not yet arrived). */
  arrivedAtTick: number | null;
  /** Exact integer cargo carried (for convoys). */
  cargo: SupplyBundle;
  /** Exact integer internal reserve used for consumption (for combat/evac/engineer). */
  internalSupplies: SupplyBundle;
  /** Whether this unit was ever disrupted by bridge demolition. */
  wasDisrupted: boolean;
  /** Whether this unit successfully recovered after disruption. */
  recoveredAfterDisruption: boolean;
  /** Whether this unit was diverted to an alternate crossing/ford. */
  wasDiverted: boolean;
  /** Number of ticks this unit experienced starvation (zero ammo or rations). */
  starvationTicks: number;
  /** Number of ticks this unit was alive & active (denominator for starvation rate). */
  activeTicks: number;
  /** Whether a combat/convoy unit is currently halted in head-on deadlock. */
  inDeadlock: boolean;
}

export interface ArbiterConfig {
  multiFileMaxWave: number;
  multiFileHeadwayTicks: number;
  minWaveTicks: number;
  maxHoldTicks: number;
  deadlockThresholdTicks: number;
  fordDispatchWaitThreshold: number;
  underThreatWorkMultiplier: number;
  engineerRequiredWork: number;
  /** Ticks between scheduled convoy dispatches. */
  maxTicks: number;
}

export const DEFAULT_COMBINED_OPS_CONFIG: Readonly<ArbiterConfig> = Object.freeze({
  multiFileMaxWave: 3,
  multiFileHeadwayTicks: 2,
  minWaveTicks: 6,
  maxHoldTicks: 16,
  deadlockThresholdTicks: 6,
  fordDispatchWaitThreshold: 10,
  underThreatWorkMultiplier: 0.5,
  engineerRequiredWork: 36,
  maxTicks: 280,
});

export interface TheaterEvent {
  tick: number;
  type:
    | 'demolition'
    | 'engineer_assigned'
    | 'engineer_threat'
    | 'engineer_interrupted'
    | 'engineer_resumed'
    | 'bridge_repaired'
    | 'wave_switch'
    | 'starvation_switch'
    | 'deadlock_detected'
    | 'deadlock_resolved'
    | 'ford_diversion'
    | 'convoy_rerouted'
    | 'convoy_delivered'
    | 'supply_loss_under_fire';
  crossingId: string;
  unitId?: string;
  detail: string;
}

export interface TheaterMetrics {
  seed: number;
  mode: TheaterMode;
  ticksExecuted: number;
  supplySpawnedTotal: number;
  supplyDeliveredTotal: number;
  supplyThroughput: number;
  supplyDeliveryRatio: number;
  supplyInDepotTotal: number;
  supplyInTransitTotal: number;
  supplyConsumedTotal: number;
  supplyLostTotal: number;
  conservationDrift: number;
  conservationOk: boolean;
  starvationRate: number;
  starvationTicks: number;
  totalActiveUnitTicks: number;
  headOnDeadlockOccurred: boolean;
  headOnDeadlockRate: number;
  headOnDeadlockTicks: number;
  deadlocksDetected: number;
  deadlocksResolved: number;
  opposingMouthConflicts: number;
  waveSwitches: number;
  starvationSwitches: number;
  fordDiversions: number;
  bridgesDemolished: number;
  bridgesRepaired: number;
  bridgeRepairCompletion: number;
  disruptedConvoys: number;
  recoveredConvoys: number;
  convoyRecoveryCompletion: number;
  engineerWorkTicks: number;
  engineerThreatTicks: number;
  engineerInterrupts: number;
  convoysDelivered: number;
  convoysTotal: number;
  unitsArrived: number;
  unitsTotal: number;
  meanWaitTicks: number;
  digest: string;
}

export interface TheaterRunResult {
  metrics: TheaterMetrics;
  ledger: ConservationLedger;
  crossings: CrossingState[];
  depots: DepotState[];
  units: UnitState[];
  events: TheaterEvent[];
}
