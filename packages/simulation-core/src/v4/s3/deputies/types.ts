export type DeputyOutcome =
  | 'achieved'
  | 'refused_with_cause'
  | 'late'
  | 'overridden'
  | 'silently_abandoned';

export type DeputyOrderKind =
  | 'hold'
  | 'advance'
  | 'screen'
  | 'flank'
  | 'reinforce'
  | 'regroup'
  | 'fallback'
  | 'escort';

export interface GeographicLimit {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface DeputyContingency {
  id: string;
  trigger: 'casualty_ratio' | 'deadline_pressure' | 'officer_lost' | 'reserve_exhausted';
  threshold: number;
  action: DeputyOrderKind;
  fallbackX: number;
  fallbackZ: number;
  triggered: boolean;
  triggeredAtTick?: number;
}

export interface OfficerState {
  id: string;
  name: string;
  rank: string;
  alive: boolean;
  delayedUntilTick: number;
  delayTicksRemaining: number;
  incapacitatedAtTick?: number;
  successorId?: string;
  successionChain: string[];
}

export interface DeputyCommand {
  id: string;
  issuedAtTick: number;
  executeAfterTick: number;
  issuerId: string;
  commanderId: string;
  targetUnitId: string;
  parentFormationIdx: number;
  subformationId?: string;
  kind: DeputyOrderKind;
  goalX: number;
  goalZ: number;
  deadlineTick: number;
  geographicLimit: GeographicLimit;
  priority: number;
  isLoanOrder?: boolean;
  isContingency?: boolean;
  status: 'pending' | 'active' | 'resolved';
  outcome?: DeputyOutcome;
  outcomeReason?: string;
  completedAtTick?: number;
  overriddenByCommandId?: string;
  receiptId?: string;
}

export interface DeputyReceipt {
  id: string;
  commandId: string;
  commanderId: string;
  targetUnitId: string;
  ackedAtTick: number;
  resolvedAtTick?: number;
  outcome: DeputyOutcome;
  reason: string;
  deliveredViaOfficerId: string;
  partialExecution: boolean;
}

export interface ConservationTotals {
  agentCount: number;
  aliveCount: number;
  deadCount: number;
  routingCount: number;
  hpSum: number;
  maxHpSum: number;
  ammoSum: number;
  staminaSum: number;
  fatigueSum: number;
  gearSum: number;
}

export interface SubformationState {
  id: string;
  parentFormationIdx: number;
  parentUnitId: string;
  armyId: number;
  commanderId: string;
  originalCommanderId: string;
  orderId: string;
  goalX: number;
  goalZ: number;
  active: boolean;
  agentIndices: number[];
  detachedAtTick: number;
  reunitedAtTick?: number;
  arrivedAtTick?: number;
  conservationAtDetach: ConservationTotals;
  conservationAtReunite?: ConservationTotals;
}

export interface SectorLoan {
  id: string;
  fromCommanderId: string;
  toCommanderId: string;
  subformationId: string;
  agentCount: number;
  originalParentFormationIdx: number;
  loanedAtTick: number;
  returnByTick: number;
  returnedAtTick?: number;
  status: 'active' | 'handed_back' | 'regrouped' | 'recalled_partial';
  reason: string;
  remainingAtHandback?: number;
}

export interface CommanderMandate {
  id: string;
  name: string;
  armyId: number;
  sectorId: string;
  formationIndices: number[];
  mission: string;
  geographicLimit: GeographicLimit;
  deadlineTick: number;
  initialReserveCount: number;
  remainingReserveCount: number;
  contingency: DeputyContingency;
  officer: OfficerState;
  deputyPool: OfficerState[];
  fallbackExecuted: boolean;
  partialExecution: boolean;
  activeOrderId?: string;
  subformationIds: string[];
}

export interface OutcomeCounters {
  achieved: number;
  refused_with_cause: number;
  late: number;
  overridden: number;
  silently_abandoned: number;
}

export interface DeputyEvent {
  tick: number;
  type:
    | 'mandate_registered'
    | 'command_issued'
    | 'command_refused'
    | 'command_overridden'
    | 'command_resolved'
    | 'officer_delayed'
    | 'officer_lost'
    | 'officer_succession'
    | 'contingency_triggered'
    | 'subformation_split'
    | 'subformation_reunite'
    | 'loan_transfer'
    | 'loan_handback'
    | 'invariant_violation';
  actor: string;
  target?: string;
  message: string;
}

export interface SplitReuniteConservationRecord {
  subformationId: string;
  parentFormationIdx: number;
  detachedAtTick: number;
  reunitedAtTick: number;
  countBefore: number;
  countAfter: number;
  maxHpBefore: number;
  maxHpAfter: number;
  hpBefore: number;
  hpAfter: number;
  ammoBefore: number;
  ammoAfter: number;
  staminaBefore: number;
  staminaAfter: number;
  fatigueBefore: number;
  fatigueAfter: number;
  gearBefore: number;
  gearAfter: number;
  exactMatch: boolean;
}

export interface V4DeputiesState {
  enabled: boolean;
  commanders: Record<string, CommanderMandate>;
  commands: DeputyCommand[];
  receipts: DeputyReceipt[];
  subformations: Record<string, SubformationState>;
  loans: SectorLoan[];
  conservationBaseline: Record<
    number,
    {
      agentIndices: number[];
      initialMaxHpSum: number;
      initialGearSum: number;
    }
  >;
  gearByAgent: number[];
  invariantViolations: string[];
  invariantChecksRun: number;
  eventLog: DeputyEvent[];
  outcomeCounters: OutcomeCounters;
  nextSeq: number;
  lastTick: number;
  splitReuniteHistory: SplitReuniteConservationRecord[];
}

export interface HierarchyReport {
  commandCount: number;
  receiptCount: number;
  commandsWithReceipts: number;
  outcomeCounters: OutcomeCounters;
  loans: SectorLoan[];
  successionChains: Record<string, string[]>;
  subformationCount: number;
  activeSubformationCount: number;
  splitReuniteHistory: SplitReuniteConservationRecord[];
  invariantChecksRun: number;
  invariantViolations: string[];
}

export function isWithinLimit(x: number, z: number, limit: GeographicLimit): boolean {
  return x >= limit.minX && x <= limit.maxX && z >= limit.minZ && z <= limit.maxZ;
}

export function clampToLimit(x: number, z: number, limit: GeographicLimit): { x: number; z: number } {
  return {
    x: Math.max(limit.minX, Math.min(limit.maxX, x)),
    z: Math.max(limit.minZ, Math.min(limit.maxZ, z)),
  };
}
