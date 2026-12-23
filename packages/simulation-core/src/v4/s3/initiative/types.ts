/**
 * V4 Build III · Team 11: Small-Unit Initiative
 * (Bounded Deputy + Opt-in Platoon Trial)
 *
 * Pure opt-in module. Zero process.env flags. Zero side effects on V2/V3 defaults.
 */

export type InitiativeMode = 'rigid_mandate' | 'bounded_deputy' | 'platoon_trial';

export type MandateType =
  | 'hold_crossing'
  | 'screen_flank'
  | 'preserve_archers'
  | 'advance_order';

export type UnitClass = 'infantry' | 'archers' | 'cavalry';

export type ThreatVector = 'front' | 'left_flank' | 'right_flank' | 'rear';

export type InitiativeTrigger =
  | 'none'
  | 'flank_threat'
  | 'local_cover_available'
  | 'focus_fire_opportunity'
  | 'over_pursuit_risk'
  | 'crossing_pressure'
  | 'archer_exposure'
  | 'ammo_critical'
  | 'officer_override';

export type LegalBoundOutcome =
  | 'approved_within_bound'
  | 'clamped_to_bound'
  | 'rejected_out_of_bound'
  | 'overridden_by_officer';

export type OfficerCommandType =
  | 'hold_position'
  | 'redirect'
  | 'cease_fire'
  | 'resume_mandate';

export interface Vec2 {
  x: number;
  y: number;
}

export interface PermissionBounds {
  maxDisplacementM: number;
  allowCrossingAbandonment: boolean;
  allowUnapprovedAmmoDump: boolean;
  maxSafeVolleyPerTick: number;
  maxVolleyRateMultiplier: number;
  minPreserveStamina: number;
  maxPursuitDistanceM: number;
  allowFlankPullback: boolean;
  maxPullbackDistanceM: number;
  officerOverrideActive: boolean;
}

export interface OfficerMandate {
  id: string;
  issuerId: string;
  unitId: string;
  issuedTick: number;
  type: MandateType;
  anchor: Vec2;
  crossingZoneId?: string;
  targetPriorityIds?: string[];
  bounds: PermissionBounds;
}

export interface OfficerCommand {
  commandId: string;
  tick: number;
  unitId: string;
  type: OfficerCommandType;
  targetPos?: Vec2;
  reason: string;
}

export interface CrossingZone {
  id: string;
  center: Vec2;
  radiusM: number;
  name: string;
}

export interface CoverFeature {
  id: string;
  position: Vec2;
  radiusM: number;
  protectionFactor: number;
}

export interface FormationInitiativeState {
  id: string;
  side: 0 | 1;
  unitClass: UnitClass;
  position: Vec2;
  homeAnchor: Vec2;
  crossingZoneId?: string;
  aliveCount: number;
  totalCount: number;
  hp: number;
  maxHp: number;
  ammo: number;
  maxAmmo: number;
  stamina: number;
  maxStamina: number;
  morale: number;
  inCover: boolean;
  coverFactor: number;
  engaged: boolean;
  facingRad: number;
  speedMps: number;
  attackRangeM: number;
  baseDamage: number;
  focusTargetId?: string;
}

export interface EnemyUnitState {
  id: string;
  position: Vec2;
  aliveCount: number;
  totalCount: number;
  hp: number;
  maxHp: number;
  threatVector: ThreatVector;
  retreating: boolean;
  attackRangeM: number;
  baseDamage: number;
  speedMps: number;
  hiddenByFog: boolean;
}

export interface VisibleEnemyContact {
  enemyId: string;
  position: Vec2;
  aliveCount: number;
  estimatedStrength: number;
  threatVector: ThreatVector;
  retreating: boolean;
  distanceM: number;
  detectedAtTick: number;
}

export interface ProposedInitiativeAction {
  trigger: InitiativeTrigger;
  proposedAction: string;
  proposedDeltaPos: Vec2;
  proposedAmmoSpend: number;
  proposedFocusTargetId?: string;
  reason: string;
  isPursuit?: boolean;
  isPullback?: boolean;
  isAmmoDumpAttempt?: boolean;
  isCrossingExitAttempt?: boolean;
}

export interface BoundCheckFlags {
  displacementOk: boolean;
  crossingOk: boolean;
  ammoOk: boolean;
  speedOk: boolean;
  staminaOk: boolean;
  officerOverrideOk: boolean;
  fogOnlyOk: boolean;
}

export interface InitiativeActionLogEntry {
  id: string;
  tick: number;
  mode: InitiativeMode;
  unitId: string;
  mandateId: string;
  trigger: InitiativeTrigger;
  proposedAction: string;
  proposedDeltaPos: Vec2;
  appliedDeltaPos: Vec2;
  proposedAmmoSpend: number;
  appliedAmmoSpend: number;
  outcome: LegalBoundOutcome;
  reason: string;
  officerOverrideTick?: number;
  boundChecked: BoundCheckFlags;
}

export interface ConservationBaseline {
  initialFriendlyTroops: number;
  initialFriendlyHp: number;
  initialFriendlyAmmo: number;
  initialFriendlyStamina: number;
  initialEnemyTroops: number;
  initialEnemyHp: number;
}

export interface ConservationCounters {
  friendlyCasualties: number;
  friendlyDamageTaken: number;
  friendlyAmmoSpent: number;
  friendlyStaminaSpent: number;
  friendlyStaminaRecovered: number;
  enemyCasualties: number;
  enemyDamageTaken: number;
  teleportViolations: number;
  crossingViolations: number;
  fogLeakViolations: number;
}

export interface ConservationLedger {
  initialFriendlyTroops: number;
  finalFriendlyTroops: number;
  friendlyCasualties: number;
  initialFriendlyHp: number;
  finalFriendlyHp: number;
  friendlyDamageTaken: number;
  initialFriendlyAmmo: number;
  finalFriendlyAmmo: number;
  friendlyAmmoSpent: number;
  initialFriendlyStamina: number;
  finalFriendlyStamina: number;
  friendlyStaminaSpent: number;
  friendlyStaminaRecovered: number;
  initialEnemyTroops: number;
  finalEnemyTroops: number;
  enemyCasualties: number;
  initialEnemyHp: number;
  finalEnemyHp: number;
  enemyDamageTaken: number;
  troopsConserved: boolean;
  hpConserved: boolean;
  ammoConserved: boolean;
  staminaConserved: boolean;
  noTeleportViolations: boolean;
  noCrossingViolations: boolean;
  noFogLeakViolations: boolean;
  allPassed: boolean;
  violations: string[];
}

export interface ActiveOfficerOverride {
  commandId: string;
  issuedTick: number;
  type: OfficerCommandType;
  targetPos?: Vec2;
  reason: string;
}

export interface InitiativeStats {
  totalActions: number;
  approvedWithinBound: number;
  clampedToBound: number;
  rejectedOutOfBound: number;
  overriddenByOfficer: number;
  ticksCrossingHeld: number;
  ticksObserved: number;
  ticksInCover: number;
  focusFireTicks: number;
  overPursuitAvoidedCount: number;
  flankPullbackCount: number;
  maxDisplacementObservedM: number;
}

export interface InitiativeConfig {
  visionRangeM?: number;
  fogEnabled?: boolean;
  dt?: number;
  injectViolationProbe?: boolean;
}

export interface InitiativeWorldState {
  version: 1;
  seed: number;
  rngState: number;
  tick: number;
  mode: InitiativeMode;
  visionRangeM: number;
  fogEnabled: boolean;
  dt: number;
  units: FormationInitiativeState[];
  enemies: EnemyUnitState[];
  visibleContacts: VisibleEnemyContact[];
  mandates: OfficerMandate[];
  activeOverrides: Record<string, ActiveOfficerOverride>;
  officerCommandHistory: OfficerCommand[];
  coverFeatures: CoverFeature[];
  crossingZones: CrossingZone[];
  actionLog: InitiativeActionLogEntry[];
  nextActionSeq: number;
  stats: InitiativeStats;
  baseline: ConservationBaseline;
  counters: ConservationCounters;
  done: boolean;
  winner: 'friendly' | 'enemy' | 'draw' | null;
}

export interface SerializedInitiativeState {
  version: 1;
  sha256: string;
  payload: InitiativeWorldState;
}

export interface InitiativeBattleSummary {
  seed: number;
  mode: InitiativeMode;
  ticks: number;
  winner: 'friendly' | 'enemy' | 'draw';
  friendlyAlive: number;
  friendlyCasualties: number;
  enemyAlive: number;
  enemyCasualties: number;
  friendlyHpRemaining: number;
  enemyHpRemaining: number;
  friendlyAmmoSpent: number;
  friendlyStaminaRemaining: number;
  crossingHoldRate: number;
  coverUtilizationRate: number;
  focusFireTicks: number;
  overPursuitAvoidedCount: number;
  flankPullbackCount: number;
  approvedWithinBound: number;
  clampedToBound: number;
  rejectedOutOfBound: number;
  overriddenByOfficer: number;
  fogLeakViolations: number;
  teleportViolations: number;
  crossingViolations: number;
  conservationPassed: boolean;
  maxDisplacementObservedM: number;
  finalSha256: string;
}

export interface InitiativeModeAggregate {
  mode: InitiativeMode;
  seeds: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  avgFriendlyCasualties: number;
  avgEnemyCasualties: number;
  avgFriendlyHpRemaining: number;
  avgEnemyHpRemaining: number;
  avgAmmoSpent: number;
  avgAmmoEfficiency: number;
  avgStaminaRemaining: number;
  avgCrossingHoldRate: number;
  avgCoverUtilizationRate: number;
  avgFocusFireTicks: number;
  avgOverPursuitAvoided: number;
  avgFlankPullbacks: number;
  totalApproved: number;
  totalClamped: number;
  totalRejected: number;
  totalOverridden: number;
  totalFogLeaks: number;
  totalTeleportViolations: number;
  totalCrossingViolations: number;
  conservationPassRate: number;
}

export interface PairedTrialReport {
  partition: 'dev' | 'sealed';
  seedRange: { min: number; max: number };
  seedCount: number;
  ticksPerBattle: number;
  seeds: number[];
  aggregates: Record<InitiativeMode, InitiativeModeAggregate>;
  perSeed: Array<{
    seed: number;
    rigid_mandate: InitiativeBattleSummary;
    bounded_deputy: InitiativeBattleSummary;
    platoon_trial: InitiativeBattleSummary;
  }>;
  deltas: {
    deputyVsRigid: {
      casualtyReduction: number;
      enemyCasualtyGain: number;
      crossingHoldDelta: number;
      ammoEfficiencyDelta: number;
      winRateDelta: number;
    };
    platoonVsRigid: {
      casualtyReduction: number;
      enemyCasualtyGain: number;
      crossingHoldDelta: number;
      ammoEfficiencyDelta: number;
      winRateDelta: number;
    };
    platoonVsDeputy: {
      casualtyReduction: number;
      enemyCasualtyGain: number;
      crossingHoldDelta: number;
      ammoEfficiencyDelta: number;
      winRateDelta: number;
    };
  };
}
