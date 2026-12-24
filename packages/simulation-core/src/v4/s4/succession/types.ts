/**
 * Neon #164 Delivery 47 — Real Command Succession.
 *
 * Strictly additive module providing deterministic group lifecycle
 * (escort, pursuit, relief, reserve), splitting/joining/reassignment,
 * incapacitated officer replacement (including simultaneous replacements),
 * mission + dated-report transfer with officer-bound private memories,
 * manual-lock respect, retreat continuity, orphan detection/adoption,
 * and mid-transition save/load digest parity.
 *
 * Zero `process.env` flags. Leaves V2/V3 defaults 100% untouched.
 */

export const SUCCESSION_SCHEMA_VERSION = 'v4-d47-succession-v1' as const;

export const SUCCESSION_GROUP_ROLES = ['escort', 'pursuit', 'relief', 'reserve'] as const;
export type SuccessionGroupRole = (typeof SUCCESSION_GROUP_ROLES)[number];

export type OfficerStatus = 'active' | 'incapacitated' | 'relieved' | 'dead';

export type GroupStatus = 'active' | 'retreating' | 'dissolved';

export type TransitionKind =
  | 'split'
  | 'join'
  | 'reassign'
  | 'replace'
  | 'dissolve'
  | 'adopt_orphan';

export type TransitionStatus =
  | 'in_progress'
  | 'completed'
  | 'blocked_by_lock'
  | 'failed';

export interface Point2D {
  x: number;
  z: number;
}

export interface DatedReport {
  id: string;
  tick: number;
  observedTick: number;
  receivedTick: number;
  sourceOfficerId: string;
  topic: string;
  summary: string;
  relevantGroupIds: string[];
  /** Optional structured payload (JSON-safe). */
  payload?: Record<string, string | number | boolean | null>;
}

export interface PrivateMemory {
  id: string;
  tick: number;
  ownerOfficerId: string;
  kind: 'observation' | 'bias' | 'fear' | 'grudge' | 'habit' | 'note';
  note: string;
  salience: number;
}

export interface MissionOrder {
  id: string;
  role: SuccessionGroupRole;
  objective: string;
  issuedAtTick: number;
  deadlineTick: number;
  targetX: number;
  targetZ: number;
  active: boolean;
  status: 'active' | 'retreating' | 'completed' | 'aborted';
  /** Set when a player manually locks the mission/order. */
  lockOwner: 'player' | 'command';
  /** Original issuer officer ID for auditability. */
  originOfficerId: string;
  /** Current responsible officer ID. */
  currentOfficerId: string;
}

export interface ManualLock {
  lockedBy: 'player';
  orderKind: string;
  lockedAtTick: number;
  reason: string;
  /** Preserved mission objective text at the time of lock. */
  lockedObjective?: string;
}

export interface OfficerRecord {
  id: string;
  name: string;
  rank: string;
  armyId: number;
  status: OfficerStatus;
  incapacitatedAtTick?: number;
  successorId?: string;
  successionHistory: string[];
  /** Strictly officer-bound private memories. Never transferred on succession. */
  privateMemories: PrivateMemory[];
  /** Dated factual reports known to this officer. Relevant ones transfer on handoff. */
  knownReports: DatedReport[];
  assignedGroupIds: string[];
}

export interface PersonRecord {
  personId: number;
  armyId: number;
  x: number;
  z: number;
  lastUpdatedTick: number;
  alive: boolean;
  /** Current active group holding authority over this person, or null if orphan. */
  groupId: string | null;
  /** Original source formation index if seeded from a BattleSimulation. */
  sourceFormationIdx?: number;
}

export interface PersonHistoryEntry {
  tick: number;
  personId: number;
  x: number;
  z: number;
  groupId: string | null;
  officerId: string | null;
  event: string;
}

export interface CommandGroup {
  id: string;
  role: SuccessionGroupRole;
  armyId: number;
  officerId: string;
  memberIds: number[];
  mission: MissionOrder | null;
  datedReports: DatedReport[];
  manualLock: ManualLock | null;
  status: GroupStatus;
  formedAtTick: number;
  dissolvedAtTick?: number;
  parentGroupId?: string;
  splitChildIds: string[];
  lastAnchor: Point2D & { tick: number };
  retreatTarget?: Point2D;
}

export interface PendingTransition {
  id: string;
  kind: TransitionKind;
  startedAtTick: number;
  completeAtTick: number;
  status: TransitionStatus;
  sourceGroupId?: string;
  targetGroupId?: string;
  officerFromId?: string;
  officerToId?: string;
  memberIds: number[];
  transferredMissionId?: string;
  transferredReportIds: string[];
  preservedLock: boolean;
  reason?: string;
}

export type SuccessionEventType =
  | 'officer_registered'
  | 'person_registered'
  | 'report_recorded'
  | 'memory_recorded'
  | 'group_formed'
  | 'group_dissolved'
  | 'group_split'
  | 'group_joined'
  | 'group_reassigned'
  | 'officer_incapacitated'
  | 'officer_replaced'
  | 'manual_lock_set'
  | 'manual_lock_cleared'
  | 'manual_lock_respected'
  | 'retreat_started'
  | 'orphan_detected'
  | 'orphan_adopted'
  | 'transition_started'
  | 'transition_completed'
  | 'invariant_violation';

export interface SuccessionEvent {
  seq: number;
  tick: number;
  type: SuccessionEventType;
  actor: string;
  target?: string;
  message: string;
}

export interface SuccessionConfig {
  /** Maximum Euclidean distance a person may move in a single tick without flagging teleport. */
  maxStepDistance: number;
  /** Default delay ticks when a replacement is staged mid-transition. */
  defaultReplacementDelayTicks: number;
}

export interface SuccessionState {
  schemaVersion: typeof SUCCESSION_SCHEMA_VERSION;
  seed: number;
  tick: number;
  nextSeq: number;
  config: SuccessionConfig;
  officers: Record<string, OfficerRecord>;
  groups: Record<string, CommandGroup>;
  persons: Record<number, PersonRecord>;
  baselinePersonIds: number[];
  /** Private memory ID -> original owner officer ID (immutable ownership ledger). */
  memoryOwnership: Record<string, string>;
  /** Group ID -> ManualLock snapshot recorded when lock is active (to detect overwrites). */
  activeLocks: Record<string, ManualLock>;
  history: PersonHistoryEntry[];
  transitions: PendingTransition[];
  events: SuccessionEvent[];
  violations: string[];
}

export interface InvariantAuditResult {
  ok: boolean;
  tick: number;
  personCount: number;
  activeGroupCount: number;
  dissolvedGroupCount: number;
  uniqueAuthorities: boolean;
  noOrphans: boolean;
  orphanPersonIds: number[];
  continuousHistory: boolean;
  privateMemoryIntegrity: boolean;
  manualLockPreserved: boolean;
  violations: string[];
}
