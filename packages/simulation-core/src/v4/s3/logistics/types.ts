/**
 * Explicit, typed configuration and serializable state for V4 Build III Team 5:
 * One Logistics Economy & Distinct Troops.
 *
 * CRITICAL V4 RULE: NO ambient process.env flags for gameplay.
 * Enable explicitly via enableV4Logistics(sim, config).
 */

import type { ArmyId } from '@battlelab/scenario-schema';

export interface V4LogisticsConfig {
  enabled: boolean;
  /** Fraction of initial carried ammo remaining at which foot archers request relief (must be > 0). */
  reliefThresholdRatio: number;
  /** Minimum volleys a mounted archer must preserve while delaying pursuit. */
  minReserveVolleys: number;
  /** Max simultaneous resupply transfers allowed across a single crossing lane. */
  crossingCapacity: number;
  /** Rounds transferred per active resupply tick when crossing space is clear. */
  resupplyRatePerTick: number;
  /** Enemy distance (meters) from recipient or crossing that interrupts active resupply. */
  interruptionThreatRadius: number;
  /** Max distance (meters) for friendly spears to be assigned to cover a relieving archer group. */
  spearCoverRange: number;
  /** Number of candidate exit rays evaluated by cavalry charge clear-exit check. */
  cavalryExitArcs: number;
  /** Minimum clear corridor distance (meters) beyond target required for cavalry exit. */
  cavalryExitClearanceMeters: number;
  /** Default reload duration (ticks) for modern reload/cancel verification. */
  reloadDurationTicks: number;
  /** Distance (meters) within which friendly units can block line-of-fire rays. */
  friendlyFireCorridorMeters: number;
  /** Effective max weapon range (meters) for modern blocked-shot evaluation. */
  modernEffectiveRangeMeters: number;
  /** Ticks between periodic logistics evaluation (1 = every step). */
  evalIntervalTicks: number;
}

export const DEFAULT_V4_LOGISTICS_CONFIG: Readonly<V4LogisticsConfig> = Object.freeze({
  enabled: false,
  reliefThresholdRatio: 0.35,
  minReserveVolleys: 1,
  crossingCapacity: 1,
  resupplyRatePerTick: 6,
  interruptionThreatRadius: 38,
  spearCoverRange: 140,
  cavalryExitArcs: 8,
  cavalryExitClearanceMeters: 28,
  reloadDurationTicks: 12,
  friendlyFireCorridorMeters: 6,
  modernEffectiveRangeMeters: 160,
  evalIntervalTicks: 1,
});

export interface SupplyDepot {
  depotId: string;
  armyId: ArmyId;
  x: number;
  z: number;
  initialRounds: number;
  stockRounds: number;
  crossingId: string | null;
}

export type TransferStatus = 'QUEUED' | 'ACTIVE' | 'COMPLETED' | 'INTERRUPTED' | 'CANCELLED';

export interface ResupplyTransfer {
  transferId: string;
  depotId: string;
  formationIdx: number;
  formationId: string;
  armyId: ArmyId;
  crossingId: string | null;
  requestedRounds: number;
  transferredRounds: number;
  /** Rounds staged in transit, not yet credited to sim.ammo (returned on interrupt/cancel). */
  stagedRounds: number;
  status: TransferStatus;
  startedTick: number;
  updatedTick: number;
  reason: string;
}

export interface ReliefRequest {
  formationIdx: number;
  formationId: string;
  armyId: ArmyId;
  requestedTick: number;
  initialAmmo: number;
  requestedAtAmmo: number;
  ratioAtRequest: number;
  requestedBeforeDry: boolean;
  status: 'REQUESTED' | 'COVERED' | 'RESUPPLIED' | 'DRY';
  coveringFormationIdx: number | null;
  coveringFormationId: string | null;
}

export interface MountedDelayDecision {
  formationIdx: number;
  formationId: string;
  armyId: ArmyId;
  tick: number;
  aliveCount: number;
  ammoRemaining: number;
  avgVolleysLeft: number;
  nearestThreatDist: number;
  mode: 'ENGAGE_SKIRMISH' | 'DELAY_HOLD_LAST_VOLLEY' | 'WITHDRAW_DRY';
  lastVolleyPreserved: boolean;
  reason: string;
}

export interface SpearCoverAssignment {
  spearFormationIdx: number;
  spearFormationId: string;
  archerFormationIdx: number;
  archerFormationId: string;
  armyId: ArmyId;
  assignedTick: number;
  distanceToArcher: number;
  screenX: number;
  screenZ: number;
  active: boolean;
}

export interface CavalryExitCheck {
  formationIdx: number;
  formationId: string;
  armyId: ArmyId;
  tick: number;
  targetX: number;
  targetZ: number;
  clearExitFound: boolean;
  selectedExitAngleRad: number | null;
  clearRayCount: number;
  totalRayCount: number;
  decision: 'COMMIT' | 'ABORT_NO_EXIT';
  blockedReasons: string[];
}

export type BlockedShotCode =
  | 'CLEAR'
  | 'NO_AMMO'
  | 'OUT_OF_RANGE'
  | 'TERRAIN_CREST'
  | 'FRIENDLY_UNIT'
  | 'FORTIFICATION'
  | 'DEAD_TARGET';

export interface BlockedShotReport {
  shooterFormationIdx: number;
  targetFormationIdx: number;
  code: BlockedShotCode;
  blocked: boolean;
  reason: string;
  distanceMeters: number;
  terrainClearanceMeters: number;
}

export interface ReloadState {
  formationIdx: number;
  formationId: string;
  armyId: ArmyId;
  active: boolean;
  startedTick: number;
  durationTicks: number;
  elapsedTicks: number;
  ammoAtStart: number;
  ammoAfterCancel: number | null;
  cancelledTick: number | null;
  cancelReason: string | null;
  completedCount: number;
  cancelledCount: number;
}

export interface EvacuationRecord {
  armyId: ArmyId;
  formationIdx: number;
  formationId: string;
  casualtiesObserved: number;
  evacuatedCount: number;
  pendingEvacCount: number;
}

export interface ModernTargetScore {
  targetFormationIdx: number;
  targetFormationId: string;
  score: number;
  distanceMeters: number;
  coverFactor: number;
  blockedCode: BlockedShotCode;
  reason: string;
}

export interface ModernAsymmetrySnapshot {
  tick: number;
  attackerArmyId: ArmyId;
  defenderArmyId: ArmyId;
  attackerAlive: number;
  defenderAlive: number;
  terrainCoverAdvantage: number;
  elevationAdvantageMeters: number;
  rallyEligibleCount: number;
  ralliedCount: number;
  evacuations: EvacuationRecord[];
  blockedShots: BlockedShotReport[];
  selectedTarget: ModernTargetScore | null;
  reloads: ReloadState[];
}

export interface FormationBoundaryEntry {
  formationIdx: number;
  formationId: string;
  armyId: ArmyId;
  initialCount: number;
  aliveCount: number;
  routingCount: number;
  deadCount: number;
  evacuatedCount: number;
  initialAmmo: number;
  carriedBySurvivors: number;
  lostWithDead: number;
  spentAmmo: number;
  newMarchingStrength: number;
}

export interface BoundaryPreState {
  capturedAtTick: number;
  initialTotalPeople: number;
  initialTotalAmmo: number;
  initialDepotAmmo: number;
  perFormationInitialCount: number[];
  perFormationInitialAmmo: number[];
}

export interface MissionBoundaryLedger {
  tick: number;
  initialPeople: number;
  alivePeople: number;
  routingPeople: number;
  deadPeople: number;
  evacuatedPeople: number;
  peopleDelta: number;
  initialAmmo: number;
  depotRemainingAmmo: number;
  carriedBySurvivorsAmmo: number;
  lostWithDeadAmmo: number;
  spentAmmo: number;
  inTransitStagedAmmo: number;
  phantomAmmoDelta: number;
  newMarchingStrength: number;
  formations: FormationBoundaryEntry[];
  reconciled: boolean;
  discrepancies: string[];
}

export type V4LogisticsEventKind =
  | 'RESUPPLY_QUEUED'
  | 'RESUPPLY_ACTIVE'
  | 'RESUPPLY_COMPLETED'
  | 'RESUPPLY_INTERRUPTED'
  | 'RESUPPLY_CANCELLED'
  | 'ARCHER_RELIEF_REQUESTED'
  | 'SPEAR_COVER_ASSIGNED'
  | 'MOUNTED_DELAY_HOLD'
  | 'CAVALRY_EXIT_ABORT'
  | 'CAVALRY_EXIT_COMMIT'
  | 'RELOAD_STARTED'
  | 'RELOAD_CANCELLED'
  | 'RELOAD_COMPLETED'
  | 'BOUNDARY_RECONCILED';

export interface V4LogisticsEvent {
  tick: number;
  kind: V4LogisticsEventKind;
  formationId?: string;
  detail: string;
}

export interface V4LogisticsMetrics {
  resupplyQueued: number;
  resupplyCompleted: number;
  resupplyInterrupted: number;
  resupplyCancelled: number;
  roundsTransferred: number;
  roundsRefundedOnInterrupt: number;
  phantomAmmoDeltaTotal: number;
  reliefRequestsEarly: number;
  reliefRequestsAfterDry: number;
  mountedDelaysTriggered: number;
  mountedLastVolleysSaved: number;
  spearCoversAssigned: number;
  cavalryExitCommits: number;
  cavalryExitAborts: number;
  reloadsCancelled: number;
  reloadsCompleted: number;
}

export interface V4LogisticsState {
  version: 'v4-s3-t5-logistics-v1';
  config: V4LogisticsConfig;
  tick: number;
  depots: SupplyDepot[];
  transfers: ResupplyTransfer[];
  transferSeq: number;
  /** Per-formation baseline alive+routing+dead ammo at enable tick (conservation anchor). */
  initialFormationAmmo: number[];
  /** Per-formation initial headcount at enable tick. */
  initialFormationCount: number[];
  /** Tracks cumulative rounds legitimately spent/consumed by combat or test hooks. */
  cumulativeSpentAmmo: number;
  /** Tracks previous tick total agent ammo so spent rounds are measured accurately. */
  lastObservedAgentAmmo: number;
  /** Tracks cumulative rounds transferred from depots into sim.ammo. */
  cumulativeTransferredFromDepot: number;
  reliefRequests: ReliefRequest[];
  mountedDecisions: MountedDelayDecision[];
  spearCovers: SpearCoverAssignment[];
  cavalryExitChecks: CavalryExitCheck[];
  reloads: ReloadState[];
  evacuations: EvacuationRecord[];
  lastLedger: MissionBoundaryLedger | null;
  events: V4LogisticsEvent[];
  metrics: V4LogisticsMetrics;
}

export type V4LogisticsSnapshot = V4LogisticsState;

export function createV4LogisticsMetrics(): V4LogisticsMetrics {
  return {
    resupplyQueued: 0,
    resupplyCompleted: 0,
    resupplyInterrupted: 0,
    resupplyCancelled: 0,
    roundsTransferred: 0,
    roundsRefundedOnInterrupt: 0,
    phantomAmmoDeltaTotal: 0,
    reliefRequestsEarly: 0,
    reliefRequestsAfterDry: 0,
    mountedDelaysTriggered: 0,
    mountedLastVolleysSaved: 0,
    spearCoversAssigned: 0,
    cavalryExitCommits: 0,
    cavalryExitAborts: 0,
    reloadsCancelled: 0,
    reloadsCompleted: 0,
  };
}

export function createV4LogisticsState(partial?: Partial<V4LogisticsConfig>): V4LogisticsState {
  const config: V4LogisticsConfig = {
    ...DEFAULT_V4_LOGISTICS_CONFIG,
    ...partial,
  };
  return {
    version: 'v4-s3-t5-logistics-v1',
    config,
    tick: 0,
    depots: [],
    transfers: [],
    transferSeq: 0,
    initialFormationAmmo: [],
    initialFormationCount: [],
    cumulativeSpentAmmo: 0,
    lastObservedAgentAmmo: 0,
    cumulativeTransferredFromDepot: 0,
    reliefRequests: [],
    mountedDecisions: [],
    spearCovers: [],
    cavalryExitChecks: [],
    reloads: [],
    evacuations: [],
    lastLedger: null,
    events: [],
    metrics: createV4LogisticsMetrics(),
  };
}

export function cloneV4LogisticsState(state: V4LogisticsState): V4LogisticsState {
  return structuredClone(state);
}

export function pushLogisticsEvent(
  state: V4LogisticsState,
  tick: number,
  kind: V4LogisticsEventKind,
  detail: string,
  formationId?: string,
): void {
  if (state.events.length >= 256) state.events.shift();
  state.events.push(formationId ? { tick, kind, formationId, detail } : { tick, kind, detail });
}
