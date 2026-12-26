import type { Directive } from '@battlelab/scenario-schema';
import type { SimSnapshot } from '@battlelab/simulation-core';
import type { GameMode } from '../../apps/web/src/battleSetup.js';
import type { BreakCause, RallyCounts, RallyPhase } from '../../packages/simulation-core/src/v3/rally.js';

export type { BreakCause, RallyCounts, RallyPhase };

export interface MissionRuleSummary {
  kind: string;
  scoring: string;
  revision: number;
  sustain: number;
  durationSeconds: number;
  zonesCount: number;
  summary: string;
}

export interface MemberAccounting {
  initialCount: number;
  alive: number;
  routing: number;
  dying: number;
  dead: number;
  withdrawn: number;
  accountedTotal: number;
  conservationOk: boolean;
  resurrectedIds: number[];
}

export interface TracePoint {
  tick: number;
  phase: RallyPhase;
  intent: string;
  alive: number;
  x: number;
  z: number;
  goalX: number;
  goalZ: number;
  distToGoal: number;
  distToBorder: number;
  cohesion: number;
  stamina: number;
  slotError: number;
  inObjective: number;
  combatTotal: number;
  locked: boolean;
  stuck: boolean;
}

export type CycleCategory =
  | 'sustained_contribution'
  | 'permanent_exit'
  | 'second_break'
  | 'superseded'
  | 'no_valid_destination'
  | 'deadline'
  | 'player_control'
  | 'resumed_match'
  | 'returned_without_contribution';

export type PermanentExitCause =
  | 'below_min_strength'
  | 'rally_limit_reached'
  | 'retreat_timeout'
  | 'recovery_expired'
  | 'interrupted_max'
  | 'player_leave'
  | 'scheduled_exit'
  | 'exhausted_role'
  | 'no_survivors'
  | 'other';

export type AnomalyKind =
  | 'repeated_leave_rejoin_loop'
  | 'trapped_near_border'
  | 'phantom_return'
  | 'accounting_mismatch'
  | 'no_valid_destination'
  | 'checkpoint_divergence';

export interface RallyAnomaly {
  kind: AnomalyKind;
  tick: number;
  rosterId: string;
  side: number;
  cycleId: string;
  detail: string;
  signals: Record<string, string | number | boolean>;
  smallestRerun: string;
}

export interface CommandEligibilityProof {
  phaseNone: boolean;
  notRouting: boolean;
  aliveMatchesLifecycle: boolean;
  queueRejectedDuringRecovery: boolean | null;
  queueEligibleAfterRejoin: boolean | null;
}

export interface CycleAssignment {
  source: 'auto-rejoin' | 'commander-revision' | 'player-order' | 'none';
  tick: number;
  intent: string;
  task: string | null;
  post: number;
  goalX: number;
  goalZ: number;
  destinationValid: boolean;
  destinationIssue: string | null;
  supersededAt: number;
  supersededBy: string | null;
}

export type ContributionKind =
  | 'ward_presence'
  | 'objective_zone'
  | 'combat_engagement'
  | 'home_exit'
  | 'passage_arrival'
  | 'none';

export interface CycleContribution {
  achieved: boolean;
  tick: number;
  kind: ContributionKind;
  sustainedTicks: number;
  deltaCombat: number;
  deltaKills: number;
  deltaWithdrawn: number;
  deltaArrived: number;
  maxDisplacementM: number;
  missionRule: string;
}

export interface RallyCycle {
  cycleId: string;
  cycleIndexForGroup: number;
  rosterId: string;
  groupIndex: number;
  side: number;
  unitType: string;
  cause: BreakCause | null;
  reason: string;
  brokenAt: number;
  recoverAt: number;
  reformedAt: number;
  rejoinedAt: number;
  assignedAt: number;
  contributedAt: number;
  endedAt: number;
  survivorsAtBreak: number;
  survivorsAtRejoin: number;
  allRejoinMembersFromBreak: boolean | null;
  resurrectedMembers: number[];
  tokensAtBreak: number;
  tokensAtRejoin: number;
  tokensIncreasedDuringRecovery: boolean;
  commandEligibility: CommandEligibilityProof | null;
  assignment: CycleAssignment;
  contribution: CycleContribution;
  category: CycleCategory;
  secondaryCategories: CycleCategory[];
  permanentExitCause: PermanentExitCause | null;
  rightCensored: boolean;
  remainingTicksAtBreak: number | null;
  remainingTicksAtRejoin: number | null;
  resumedFromCheckpoint: boolean;
  playerControlled: boolean;
  trace: TracePoint[];
}

export interface CounterexampleRecord {
  category: CycleCategory | AnomalyKind;
  rosterId: string;
  firstFailedTick: number;
  cycleId: string;
  missionRule: string;
  summary: string;
  signals: Record<string, string | number | boolean>;
  smallestRerun: string;
  trace: TracePoint[];
}

export interface AuditDenominators {
  totalFormations: number;
  totalInitialPeople: number;
  formationsThatBroke: number;
  totalBreakCycles: number;
  uniqueBrokenMembers: number;
  permittedRecoveryCycles: number;
  regroupedCycles: number;
  commandEligibleCycles: number;
  acceptedAssignmentCycles: number;
  sustainedContributionCycles: number;
  uniqueReturnedMembers: number;
  uniqueContributedMembers: number;
  permanentExitCycles: number;
  secondBreakCycles: number;
  supersededCycles: number;
  noValidDestinationCycles: number;
  deadlineCycles: number;
  playerControlledCycles: number;
  resumedMatchCycles: number;
  returnedWithoutContributionCycles: number;
  rightCensoredCycles: number;
  anomaliesCount: number;
}

export interface AuditWindows {
  matchTicks: number;
  matchSeconds: number;
  tickLimit: number;
  sustainedContributionTicks: number;
  minContributionWindowTicks: number;
  stallWindowTicks: number;
  borderMarginM: number;
  loopRebreakWindowTicks: number;
  rightCensoredTailTicks: number[];
}

export interface ObservationDefect {
  kind: 'phantom_status_flip' | 'border_stall_trap' | 'invalid_destination';
  targetRosterId?: string;
}

export interface PlayerInterventionSpec {
  mode: 'first-rejoin' | 'scheduled';
  directive?: Directive;
  tick?: number;
  rosterId?: string;
  verifyRecoveryRejection?: boolean;
}

export interface PlayerInterventionResult {
  rosterId: string | null;
  queuedTick: number | null;
  directive: Directive | null;
  accepted: boolean;
  recoveryRejectionObserved: boolean | null;
  recoveryRejectionTick: number | null;
  deliveredTick: number | null;
  lockedAfter: string | null;
  reason: string;
}

export interface RallyAuditOptions {
  label?: string;
  boardId?: string;
  mode?: GameMode;
  maxTicks?: number;
  playerIntervention?: PlayerInterventionSpec;
  captureCheckpointAt?: 'first-active-recovery' | number;
  resumeFrom?: {
    snapshot: SimSnapshot;
    tick: number;
  };
  defect?: ObservationDefect;
}

export interface RallyAuditReport {
  label: string;
  boardId: string;
  mode: GameMode;
  seed: number;
  agents: number;
  tick: number;
  winner: number;
  result: string;
  digest: string;
  elapsedMs: number;
  missionRule: MissionRuleSummary;
  rallyCounts: RallyCounts;
  rallyCountsMatchObserved: boolean;
  memberAccountingEnd: MemberAccounting[];
  totalResurrectedIds: number;
  denominators: AuditDenominators;
  windows: AuditWindows;
  cycles: RallyCycle[];
  anomalies: RallyAnomaly[];
  counterexamples: CounterexampleRecord[];
  playerIntervention: PlayerInterventionResult | null;
  resumedFromTick: number | null;
  defectApplied: ObservationDefect | null;
  smallestRerun: string;
  capturedSnapshot?: SimSnapshot;
}

export interface CheckpointComparisonReport {
  boardId: string;
  mode: GameMode;
  seed: number;
  checkpointTick: number | null;
  captured: boolean;
  digestMatch: boolean;
  winnerMatch: boolean;
  tickMatch: boolean;
  rallyCountsMatch: boolean;
  postCheckpointCyclesMatch: boolean;
  control: RallyAuditReport;
  resumed: RallyAuditReport | null;
  anomalies: RallyAnomaly[];
}

export interface RoutineSuiteReport {
  handsOffBellstone: RallyAuditReport;
  playerInterventionBellstone: RallyAuditReport;
  checkpointControlSaltPlain: CheckpointComparisonReport;
  secondMapStonebridge: RallyAuditReport;
  allCounterexamples: CounterexampleRecord[];
  totalElapsedMs: number;
}
