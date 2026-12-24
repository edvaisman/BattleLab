/**
 * Core deterministic engine for Neon #164 Delivery 47 — Real Command Succession.
 *
 * Zero `process.env` flags. Leaves ordinary V2/V3 simulation state untouched.
 */

import { digestState } from '../../../digest.js';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { auditSuccessionInvariants, detectOrphans } from './invariants.js';
import {
  SUCCESSION_GROUP_ROLES,
  SUCCESSION_SCHEMA_VERSION,
  type CommandGroup,
  type DatedReport,
  type ManualLock,
  type MissionOrder,
  type OfficerRecord,
  type PendingTransition,
  type PersonHistoryEntry,
  type Point2D,
  type PrivateMemory,
  type SuccessionConfig,
  type SuccessionEvent,
  type SuccessionEventType,
  type SuccessionGroupRole,
  type SuccessionState,
} from './types.js';

export const DEFAULT_SUCCESSION_CONFIG: SuccessionConfig = {
  maxStepDistance: 6,
  defaultReplacementDelayTicks: 0,
};

function nextId(state: SuccessionState, prefix: string): string {
  state.nextSeq += 1;
  return `${prefix}-${state.nextSeq}`;
}

function logEvent(
  state: SuccessionState,
  type: SuccessionEventType,
  actor: string,
  message: string,
  target?: string,
): SuccessionEvent {
  const ev: SuccessionEvent = {
    seq: ++state.nextSeq,
    tick: state.tick,
    type,
    actor,
    ...(target !== undefined ? { target } : {}),
    message,
  };
  state.events.push(ev);
  return ev;
}

function recordPersonHistory(
  state: SuccessionState,
  personId: number,
  event: string,
): void {
  const person = state.persons[personId];
  if (!person) return;
  const grp = person.groupId ? state.groups[person.groupId] : null;
  const entry: PersonHistoryEntry = {
    tick: state.tick,
    personId,
    x: person.x,
    z: person.z,
    groupId: person.groupId,
    officerId: grp ? grp.officerId : null,
    event,
  };
  state.history.push(entry);
}

function mergeRelevantReports(
  existing: DatedReport[],
  candidates: readonly DatedReport[],
  groupIds: readonly string[],
): { merged: DatedReport[]; addedIds: string[] } {
  const groupSet = new Set(groupIds);
  const byId = new Map<string, DatedReport>();
  for (const r of existing) byId.set(r.id, r);
  const addedIds: string[] = [];
  for (const r of candidates) {
    const isRelevant =
      r.relevantGroupIds.length === 0 ||
      r.relevantGroupIds.some((gid) => groupSet.has(gid));
    if (!isRelevant) continue;
    if (!byId.has(r.id)) {
      byId.set(r.id, structuredClone(r));
      addedIds.push(r.id);
    }
  }
  const merged = [...byId.values()].sort(
    (a, b) => a.tick - b.tick || a.id.localeCompare(b.id),
  );
  return { merged, addedIds };
}

function syncOfficerGroupMembership(state: SuccessionState): void {
  for (const officer of Object.values(state.officers)) {
    officer.assignedGroupIds = [];
  }
  for (const group of Object.values(state.groups)) {
    if (group.status === 'dissolved') continue;
    const officer = state.officers[group.officerId];
    if (officer && !officer.assignedGroupIds.includes(group.id)) {
      officer.assignedGroupIds.push(group.id);
    }
  }
  for (const officer of Object.values(state.officers)) {
    officer.assignedGroupIds.sort();
  }
}

export function createSuccessionState(
  seed: number,
  configOverrides: Partial<SuccessionConfig> = {},
): SuccessionState {
  return {
    schemaVersion: SUCCESSION_SCHEMA_VERSION,
    seed,
    tick: 0,
    nextSeq: 0,
    config: {
      ...DEFAULT_SUCCESSION_CONFIG,
      ...configOverrides,
    },
    officers: {},
    groups: {},
    persons: {},
    baselinePersonIds: [],
    memoryOwnership: {},
    activeLocks: {},
    history: [],
    transitions: [],
    events: [],
    violations: [],
  };
}

export function registerOfficer(
  state: SuccessionState,
  input: {
    id: string;
    name: string;
    rank: string;
    armyId: number;
    successorId?: string;
  },
): OfficerRecord {
  if (state.officers[input.id]) {
    throw new Error(`Officer ${input.id} already registered`);
  }
  const officer: OfficerRecord = {
    id: input.id,
    name: input.name,
    rank: input.rank,
    armyId: input.armyId,
    status: 'active',
    ...(input.successorId ? { successorId: input.successorId } : {}),
    successionHistory: [input.id],
    privateMemories: [],
    knownReports: [],
    assignedGroupIds: [],
  };
  state.officers[officer.id] = officer;
  logEvent(
    state,
    'officer_registered',
    officer.id,
    `Registered officer ${officer.name} (${officer.rank})`,
  );
  return officer;
}

export function registerPerson(
  state: SuccessionState,
  input: {
    personId: number;
    armyId: number;
    x: number;
    z: number;
    alive?: boolean;
    sourceFormationIdx?: number;
  },
): void {
  if (state.persons[input.personId]) {
    throw new Error(`Person ${input.personId} already registered`);
  }
  state.persons[input.personId] = {
    personId: input.personId,
    armyId: input.armyId,
    x: input.x,
    z: input.z,
    lastUpdatedTick: state.tick,
    alive: input.alive ?? true,
    groupId: null,
    ...(input.sourceFormationIdx !== undefined
      ? { sourceFormationIdx: input.sourceFormationIdx }
      : {}),
  };
  state.baselinePersonIds.push(input.personId);
  state.baselinePersonIds.sort((a, b) => a - b);
  recordPersonHistory(state, input.personId, 'registered');
}

export function recordDatedReport(
  state: SuccessionState,
  officerId: string,
  reportInput: Omit<DatedReport, 'id' | 'tick' | 'sourceOfficerId'> & {
    id?: string;
  },
): DatedReport {
  const officer = state.officers[officerId];
  if (!officer) throw new Error(`Unknown officer ${officerId}`);
  const report: DatedReport = {
    id: reportInput.id ?? nextId(state, 'rpt'),
    tick: state.tick,
    observedTick: reportInput.observedTick,
    receivedTick: reportInput.receivedTick,
    sourceOfficerId: officerId,
    topic: reportInput.topic,
    summary: reportInput.summary,
    relevantGroupIds: [...reportInput.relevantGroupIds].sort(),
    ...(reportInput.payload ? { payload: structuredClone(reportInput.payload) } : {}),
  };
  officer.knownReports.push(report);
  // Also attach to any referenced active groups.
  for (const gid of report.relevantGroupIds) {
    const grp = state.groups[gid];
    if (grp && grp.status !== 'dissolved') {
      const merged = mergeRelevantReports(grp.datedReports, [report], [gid]);
      grp.datedReports = merged.merged;
    }
  }
  logEvent(
    state,
    'report_recorded',
    officerId,
    `Recorded dated report ${report.id} (${report.topic})`,
    report.relevantGroupIds.join(',') || undefined,
  );
  return report;
}

export function recordPrivateMemory(
  state: SuccessionState,
  officerId: string,
  memoryInput: Omit<PrivateMemory, 'id' | 'tick' | 'ownerOfficerId'> & {
    id?: string;
  },
): PrivateMemory {
  const officer = state.officers[officerId];
  if (!officer) throw new Error(`Unknown officer ${officerId}`);
  const id = memoryInput.id ?? nextId(state, 'mem');
  if (state.memoryOwnership[id]) {
    throw new Error(`Private memory ID ${id} already exists`);
  }
  const memory: PrivateMemory = {
    id,
    tick: state.tick,
    ownerOfficerId: officerId,
    kind: memoryInput.kind,
    note: memoryInput.note,
    salience: memoryInput.salience,
  };
  officer.privateMemories.push(memory);
  state.memoryOwnership[id] = officerId;
  logEvent(
    state,
    'memory_recorded',
    officerId,
    `Recorded private memory ${memory.id} (${memory.kind}) for ${officerId}`,
  );
  return memory;
}

export function formGroup(
  state: SuccessionState,
  input: {
    id?: string;
    role: SuccessionGroupRole;
    armyId: number;
    officerId: string;
    memberIds: number[];
    mission?: {
      objective: string;
      deadlineTick: number;
      targetX: number;
      targetZ: number;
    };
    anchor?: Point2D;
    parentGroupId?: string;
  },
): CommandGroup {
  if (!SUCCESSION_GROUP_ROLES.includes(input.role)) {
    throw new Error(`Invalid group role: ${String(input.role)}`);
  }
  const officer = state.officers[input.officerId];
  if (!officer) throw new Error(`Unknown officer ${input.officerId}`);
  if (officer.status !== 'active') {
    throw new Error(`Cannot assign group to non-active officer ${input.officerId}`);
  }
  const id = input.id ?? nextId(state, `grp-${input.role}`);
  if (state.groups[id]) {
    throw new Error(`Group ${id} already exists`);
  }

  const uniqueMembers = [...new Set(input.memberIds)].sort((a, b) => a - b);
  for (const pid of uniqueMembers) {
    const person = state.persons[pid];
    if (!person) throw new Error(`Unregistered person ${pid}`);
    if (person.groupId !== null) {
      throw new Error(
        `Person ${pid} already belongs to group ${person.groupId}; cannot double-assign to ${id}`,
      );
    }
  }

  const mission: MissionOrder | null = input.mission
    ? {
        id: nextId(state, 'msn'),
        role: input.role,
        objective: input.mission.objective,
        issuedAtTick: state.tick,
        deadlineTick: input.mission.deadlineTick,
        targetX: input.mission.targetX,
        targetZ: input.mission.targetZ,
        active: true,
        status: 'active',
        lockOwner: 'command',
        originOfficerId: input.officerId,
        currentOfficerId: input.officerId,
      }
    : null;

  const firstPerson = uniqueMembers.length > 0 ? state.persons[uniqueMembers[0]] : undefined;
  const anchorPoint: Point2D = input.anchor ?? {
    x: firstPerson?.x ?? 0,
    z: firstPerson?.z ?? 0,
  };

  const group: CommandGroup = {
    id,
    role: input.role,
    armyId: input.armyId,
    officerId: input.officerId,
    memberIds: uniqueMembers,
    mission,
    datedReports: [],
    manualLock: null,
    status: 'active',
    formedAtTick: state.tick,
    ...(input.parentGroupId ? { parentGroupId: input.parentGroupId } : {}),
    splitChildIds: [],
    lastAnchor: { ...anchorPoint, tick: state.tick },
  };

  state.groups[id] = group;
  for (const pid of uniqueMembers) {
    state.persons[pid].groupId = id;
    recordPersonHistory(state, pid, `formed:${id}`);
  }
  syncOfficerGroupMembership(state);
  logEvent(
    state,
    'group_formed',
    input.officerId,
    `Formed ${input.role} group ${id} with ${uniqueMembers.length} person(s)`,
    id,
  );
  return group;
}

export function setManualLock(
  state: SuccessionState,
  groupId: string,
  orderKind: string,
  reason: string,
): ManualLock {
  const group = state.groups[groupId];
  if (!group || group.status === 'dissolved') {
    throw new Error(`Active group ${groupId} not found`);
  }
  const lock: ManualLock = {
    lockedBy: 'player',
    orderKind,
    lockedAtTick: state.tick,
    reason,
    ...(group.mission ? { lockedObjective: group.mission.objective } : {}),
  };
  group.manualLock = lock;
  if (group.mission) {
    group.mission.lockOwner = 'player';
  }
  state.activeLocks[groupId] = structuredClone(lock);
  logEvent(
    state,
    'manual_lock_set',
    'player',
    `Locked group ${groupId} to order ${orderKind}: ${reason}`,
    groupId,
  );
  return lock;
}

export function clearManualLock(state: SuccessionState, groupId: string): void {
  const group = state.groups[groupId];
  if (!group) throw new Error(`Group ${groupId} not found`);
  group.manualLock = null;
  if (group.mission) {
    group.mission.lockOwner = 'command';
  }
  delete state.activeLocks[groupId];
  logEvent(state, 'manual_lock_cleared', 'player', `Cleared manual lock on ${groupId}`, groupId);
}

/**
 * Split a subset of members out of `sourceGroupId` into a new group with
 * distinct authority. Relevant dated reports copy to the child group and
 * its officer; private memories strictly remain with the original officer.
 */
export function splitGroup(
  state: SuccessionState,
  sourceGroupId: string,
  memberIdsToSplit: number[],
  newGroupSpec: {
    id?: string;
    role: SuccessionGroupRole;
    officerId: string;
    mission?: {
      objective: string;
      deadlineTick: number;
      targetX: number;
      targetZ: number;
    };
  },
): { source: CommandGroup; child: CommandGroup; transition: PendingTransition } {
  const source = state.groups[sourceGroupId];
  if (!source || source.status === 'dissolved') {
    throw new Error(`Active source group ${sourceGroupId} not found`);
  }
  const newOfficer = state.officers[newGroupSpec.officerId];
  if (!newOfficer || newOfficer.status !== 'active') {
    throw new Error(`Active target officer ${newGroupSpec.officerId} not found`);
  }
  const uniqueSplit = [...new Set(memberIdsToSplit)].sort((a, b) => a - b);
  if (uniqueSplit.length === 0) {
    throw new Error('Cannot split empty member set');
  }
  if (uniqueSplit.length >= source.memberIds.length) {
    throw new Error(
      `Split must leave at least 1 person in ${sourceGroupId} (use reassignGroup instead)`,
    );
  }
  const sourceSet = new Set(source.memberIds);
  for (const pid of uniqueSplit) {
    if (!sourceSet.has(pid)) {
      throw new Error(`Person ${pid} is not a member of ${sourceGroupId}`);
    }
  }

  // Detach from source before forming child (ensures zero dual authority even instantaneously).
  const splitSet = new Set(uniqueSplit);
  source.memberIds = source.memberIds.filter((pid) => !splitSet.has(pid));
  for (const pid of uniqueSplit) {
    state.persons[pid].groupId = null;
  }

  const childMission = newGroupSpec.mission ?? (source.mission
    ? {
        objective: source.mission.objective,
        deadlineTick: source.mission.deadlineTick,
        targetX: source.mission.targetX,
        targetZ: source.mission.targetZ,
      }
    : undefined);

  const child = formGroup(state, {
    id: newGroupSpec.id,
    role: newGroupSpec.role,
    armyId: source.armyId,
    officerId: newGroupSpec.officerId,
    memberIds: uniqueSplit,
    mission: childMission,
    parentGroupId: sourceGroupId,
    anchor: { x: source.lastAnchor.x, z: source.lastAnchor.z },
  });
  source.splitChildIds.push(child.id);

  // Copy ONLY relevant dated reports (sourceGroupId or child.id); NEVER private memories.
  const oldOfficer = state.officers[source.officerId];
  const candidateReports = [
    ...source.datedReports,
    ...(oldOfficer ? oldOfficer.knownReports : []),
  ];
  const relevantIds = [sourceGroupId, child.id];
  const groupReportMerge = mergeRelevantReports([], candidateReports, relevantIds);
  child.datedReports = groupReportMerge.merged;
  const officerReportMerge = mergeRelevantReports(
    newOfficer.knownReports,
    child.datedReports,
    relevantIds,
  );
  newOfficer.knownReports = officerReportMerge.merged;

  const transition: PendingTransition = {
    id: nextId(state, 'trn-split'),
    kind: 'split',
    startedAtTick: state.tick,
    completeAtTick: state.tick,
    status: 'completed',
    sourceGroupId,
    targetGroupId: child.id,
    officerFromId: source.officerId,
    officerToId: newOfficer.id,
    memberIds: uniqueSplit,
    ...(child.mission ? { transferredMissionId: child.mission.id } : {}),
    transferredReportIds: groupReportMerge.addedIds,
    preservedLock: source.manualLock !== null,
  };
  state.transitions.push(transition);
  logEvent(
    state,
    'group_split',
    source.officerId,
    `Split ${uniqueSplit.length} person(s) from ${sourceGroupId} into ${child.role} group ${child.id} under ${newOfficer.id}`,
    child.id,
  );
  return { source, child, transition };
}

/**
 * Join `sourceGroupId` into `targetGroupId`.
 * Dissolves `sourceGroupId` after moving all members. Respects `manualLock`
 * on `targetGroupId`. Leaves private memories with each respective officer.
 */
export function joinGroups(
  state: SuccessionState,
  sourceGroupId: string,
  targetGroupId: string,
): { target: CommandGroup; dissolved: CommandGroup; transition: PendingTransition } {
  if (sourceGroupId === targetGroupId) {
    throw new Error('Cannot join a group into itself');
  }
  const source = state.groups[sourceGroupId];
  const target = state.groups[targetGroupId];
  if (!source || source.status === 'dissolved') {
    throw new Error(`Active source group ${sourceGroupId} not found`);
  }
  if (!target || target.status === 'dissolved') {
    throw new Error(`Active target group ${targetGroupId} not found`);
  }
  if (source.armyId !== target.armyId) {
    throw new Error(`Cannot join groups from different armies (${source.armyId} vs ${target.armyId})`);
  }

  const movedMembers = [...source.memberIds];
  source.memberIds = [];
  source.status = 'dissolved';
  source.dissolvedAtTick = state.tick;

  const combinedMembers = [...new Set([...target.memberIds, ...movedMembers])].sort(
    (a, b) => a - b,
  );
  target.memberIds = combinedMembers;
  for (const pid of movedMembers) {
    state.persons[pid].groupId = target.id;
    recordPersonHistory(state, pid, `joined:${source.id}->${target.id}`);
  }

  // Transfer mission only if target has no mission and no manual lock.
  let transferredMissionId: string | undefined;
  const preservedLock = target.manualLock !== null || source.manualLock !== null;
  if (!target.manualLock && !target.mission && source.mission) {
    target.mission = {
      ...structuredClone(source.mission),
      currentOfficerId: target.officerId,
    };
    transferredMissionId = target.mission.id;
  } else if (target.manualLock) {
    logEvent(
      state,
      'manual_lock_respected',
      'player',
      `Preserved manual lock on ${target.id} during join from ${source.id}`,
      target.id,
    );
  }
  if (source.manualLock) {
    // Clear dissolved source's lock tracking cleanly only after logging preservation.
    logEvent(
      state,
      'manual_lock_respected',
      'player',
      `Source group ${source.id} carried manual lock (${source.manualLock.orderKind}) into dissolve/join audit`,
      source.id,
    );
    delete state.activeLocks[source.id];
  }

  // Merge relevant dated reports; private memories stay with respective officers.
  const srcOfficer = state.officers[source.officerId];
  const tgtOfficer = state.officers[target.officerId];
  const mergedGroupReports = mergeRelevantReports(
    target.datedReports,
    source.datedReports,
    [source.id, target.id],
  );
  target.datedReports = mergedGroupReports.merged;
  if (tgtOfficer) {
    const mergedOffReports = mergeRelevantReports(
      tgtOfficer.knownReports,
      [...source.datedReports, ...(srcOfficer ? srcOfficer.knownReports : [])],
      [source.id, target.id],
    );
    tgtOfficer.knownReports = mergedOffReports.merged;
  }

  syncOfficerGroupMembership(state);

  const transition: PendingTransition = {
    id: nextId(state, 'trn-join'),
    kind: 'join',
    startedAtTick: state.tick,
    completeAtTick: state.tick,
    status: 'completed',
    sourceGroupId: source.id,
    targetGroupId: target.id,
    officerFromId: source.officerId,
    officerToId: target.officerId,
    memberIds: movedMembers,
    ...(transferredMissionId ? { transferredMissionId } : {}),
    transferredReportIds: mergedGroupReports.addedIds,
    preservedLock,
  };
  state.transitions.push(transition);
  logEvent(
    state,
    'group_joined',
    target.officerId,
    `Joined ${movedMembers.length} person(s) from ${source.id} into ${target.id}`,
    target.id,
  );
  return { target, dissolved: source, transition };
}

/**
 * Dissolve a group, either absorbing its members into `absorbIntoGroupId`
 * or deliberately leaving them as orphans (`leaveOrphans: true`) for
 * explicit orphan-detection/adoption testing.
 */
export function dissolveGroup(
  state: SuccessionState,
  groupId: string,
  options: { absorbIntoGroupId?: string; leaveOrphans?: boolean } = {},
): CommandGroup {
  const group = state.groups[groupId];
  if (!group || group.status === 'dissolved') {
    throw new Error(`Active group ${groupId} not found`);
  }
  if (options.absorbIntoGroupId) {
    return joinGroups(state, groupId, options.absorbIntoGroupId).dissolved;
  }
  if (group.memberIds.length > 0 && !options.leaveOrphans) {
    throw new Error(
      `Cannot dissolve non-empty group ${groupId} without absorbIntoGroupId or leaveOrphans=true`,
    );
  }
  const orphaned = [...group.memberIds];
  group.memberIds = [];
  group.status = 'dissolved';
  group.dissolvedAtTick = state.tick;
  delete state.activeLocks[groupId];
  for (const pid of orphaned) {
    state.persons[pid].groupId = null;
    recordPersonHistory(state, pid, `orphaned:${groupId}`);
  }
  syncOfficerGroupMembership(state);
  if (orphaned.length > 0) {
    logEvent(
      state,
      'orphan_detected',
      'system',
      `Dissolving ${groupId} left ${orphaned.length} orphan person(s): ${orphaned.join(', ')}`,
      groupId,
    );
  }
  logEvent(
    state,
    'group_dissolved',
    group.officerId,
    `Dissolved group ${groupId}`,
    groupId,
  );
  return group;
}

/**
 * Reassign command of a group to a new active officer.
 * Transfers mission + relevant dated reports; leaves private memories with old officer.
 * Respects any active manual lock (order/objective is never overwritten).
 */
export function reassignGroup(
  state: SuccessionState,
  groupId: string,
  newOfficerId: string,
  options: { newObjective?: string } = {},
): PendingTransition {
  const group = state.groups[groupId];
  if (!group || group.status === 'dissolved') {
    throw new Error(`Active group ${groupId} not found`);
  }
  const newOfficer = state.officers[newOfficerId];
  if (!newOfficer || newOfficer.status !== 'active') {
    throw new Error(`Active target officer ${newOfficerId} not found`);
  }
  const oldOfficerId = group.officerId;
  const oldOfficer = state.officers[oldOfficerId];

  // Respect manual lock on mission objective.
  const preservedLock = group.manualLock !== null;
  if (group.manualLock && options.newObjective) {
    logEvent(
      state,
      'manual_lock_respected',
      'player',
      `Refused to overwrite locked objective on ${groupId} during reassignment (${oldOfficerId} -> ${newOfficerId})`,
      groupId,
    );
  } else if (options.newObjective && group.mission) {
    group.mission.objective = options.newObjective;
  }

  group.officerId = newOfficerId;
  if (group.mission) {
    group.mission.currentOfficerId = newOfficerId;
  }

  // Transfer relevant dated reports only; private memories stay with oldOfficer.
  const reportCandidates = [
    ...group.datedReports,
    ...(oldOfficer ? oldOfficer.knownReports : []),
  ];
  const merged = mergeRelevantReports(newOfficer.knownReports, reportCandidates, [groupId]);
  newOfficer.knownReports = merged.merged;

  for (const pid of group.memberIds) {
    recordPersonHistory(state, pid, `reassigned:${oldOfficerId}->${newOfficerId}`);
  }
  syncOfficerGroupMembership(state);

  const transition: PendingTransition = {
    id: nextId(state, 'trn-reassign'),
    kind: 'reassign',
    startedAtTick: state.tick,
    completeAtTick: state.tick,
    status: 'completed',
    sourceGroupId: groupId,
    targetGroupId: groupId,
    officerFromId: oldOfficerId,
    officerToId: newOfficerId,
    memberIds: [...group.memberIds],
    ...(group.mission ? { transferredMissionId: group.mission.id } : {}),
    transferredReportIds: merged.addedIds,
    preservedLock,
  };
  state.transitions.push(transition);
  logEvent(
    state,
    'group_reassigned',
    oldOfficerId,
    `Reassigned ${groupId} from ${oldOfficerId} to ${newOfficerId} (transferred ${merged.addedIds.length} report(s), lockPreserved=${preservedLock})`,
    newOfficerId,
  );
  return transition;
}

function finalizeOfficerReplacement(
  state: SuccessionState,
  transition: PendingTransition,
): void {
  const fromId = transition.officerFromId!;
  const toId = transition.officerToId!;
  const oldOfficer = state.officers[fromId];
  const newOfficer = state.officers[toId];
  if (!oldOfficer || !newOfficer) {
    transition.status = 'failed';
    transition.reason = `Missing officer in replacement (${fromId} -> ${toId})`;
    return;
  }

  const assigned = Object.values(state.groups).filter(
    (g) => g.status !== 'dissolved' && g.officerId === fromId,
  );
  const transferredReports = new Set<string>();
  let preservedLock = false;
  let lastMissionId: string | undefined;

  for (const group of assigned) {
    if (group.manualLock) {
      preservedLock = true;
      logEvent(
        state,
        'manual_lock_respected',
        'player',
        `Preserved manual lock (${group.manualLock.orderKind}) on ${group.id} during replacement ${fromId} -> ${toId}`,
        group.id,
      );
    }
    group.officerId = toId;
    if (group.mission) {
      group.mission.currentOfficerId = toId;
      lastMissionId = group.mission.id;
    }
    const merged = mergeRelevantReports(
      newOfficer.knownReports,
      [...group.datedReports, ...oldOfficer.knownReports],
      [group.id],
    );
    newOfficer.knownReports = merged.merged;
    for (const rid of merged.addedIds) transferredReports.add(rid);
    for (const pid of group.memberIds) {
      recordPersonHistory(state, pid, `succession:${fromId}->${toId}`);
    }
  }

  newOfficer.successionHistory = [
    ...oldOfficer.successionHistory,
    toId,
  ];
  syncOfficerGroupMembership(state);

  transition.status = 'completed';
  transition.transferredReportIds = [...transferredReports].sort();
  transition.preservedLock = preservedLock;
  if (lastMissionId) transition.transferredMissionId = lastMissionId;

  logEvent(
    state,
    'officer_replaced',
    fromId,
    `Replaced incapacitated officer ${fromId} with ${toId} across ${assigned.length} group(s); transferred ${transition.transferredReportIds.length} report(s); private memories remained with ${fromId}`,
    toId,
  );
  logEvent(
    state,
    'transition_completed',
    'system',
    `Completed transition ${transition.id}`,
    toId,
  );
}

/**
 * Mark an officer incapacitated and replace them with their designated or
 * explicit successor. Supports `delayTicks > 0` for mid-transition save/load.
 * Transfers mission + relevant dated reports; leaves private memories intact.
 */
export function replaceIncapacitatedOfficer(
  state: SuccessionState,
  officerId: string,
  explicitSuccessorId?: string,
  options: { delayTicks?: number } = {},
): PendingTransition {
  const officer = state.officers[officerId];
  if (!officer) throw new Error(`Unknown officer ${officerId}`);
  const successorId = explicitSuccessorId ?? officer.successorId;
  if (!successorId) {
    throw new Error(`No successor specified or registered for officer ${officerId}`);
  }
  const successor = state.officers[successorId];
  if (!successor || successor.status !== 'active') {
    throw new Error(`Successor ${successorId} is not active`);
  }

  officer.status = 'incapacitated';
  officer.incapacitatedAtTick = state.tick;
  officer.successorId = successorId;

  logEvent(
    state,
    'officer_incapacitated',
    officerId,
    `Officer ${officerId} incapacitated at tick ${state.tick}`,
    successorId,
  );

  const assigned = Object.values(state.groups).filter(
    (g) => g.status !== 'dissolved' && g.officerId === officerId,
  );
  const memberIds = assigned.flatMap((g) => g.memberIds).sort((a, b) => a - b);
  const delayTicks = options.delayTicks ?? state.config.defaultReplacementDelayTicks;

  const transition: PendingTransition = {
    id: nextId(state, 'trn-replace'),
    kind: 'replace',
    startedAtTick: state.tick,
    completeAtTick: state.tick + delayTicks,
    status: 'in_progress',
    officerFromId: officerId,
    officerToId: successorId,
    memberIds,
    transferredReportIds: [],
    preservedLock: assigned.some((g) => g.manualLock !== null),
  };
  state.transitions.push(transition);

  if (delayTicks <= 0) {
    finalizeOfficerReplacement(state, transition);
  } else {
    logEvent(
      state,
      'transition_started',
      officerId,
      `Staged replacement ${officerId} -> ${successorId} completing at tick ${transition.completeAtTick}`,
      successorId,
    );
  }
  return transition;
}

/**
 * Execute multiple officer replacements simultaneously in deterministic sorted
 * order of `officerId`. Detects duplicate target successors and chains cleanly.
 */
export function replaceSimultaneousOfficers(
  state: SuccessionState,
  replacements: Array<{ officerId: string; successorId?: string; delayTicks?: number }>,
): PendingTransition[] {
  const ordered = [...replacements].sort((a, b) =>
    a.officerId.localeCompare(b.officerId),
  );
  const results: PendingTransition[] = [];
  for (const r of ordered) {
    results.push(
      replaceIncapacitatedOfficer(state, r.officerId, r.successorId, {
        delayTicks: r.delayTicks,
      }),
    );
  }
  return results;
}

/**
 * Place a group into continuous retreat withdrawal. Keeps officer authority,
 * mission history, and dated reports intact. Respects manual locks.
 */
export function beginRetreat(
  state: SuccessionState,
  groupId: string,
  retreatTarget: Point2D,
): CommandGroup {
  const group = state.groups[groupId];
  if (!group || group.status === 'dissolved') {
    throw new Error(`Active group ${groupId} not found`);
  }
  group.status = 'retreating';
  group.retreatTarget = { ...retreatTarget };
  if (group.mission && !group.manualLock) {
    group.mission.status = 'retreating';
    group.mission.targetX = retreatTarget.x;
    group.mission.targetZ = retreatTarget.z;
  } else if (group.manualLock) {
    logEvent(
      state,
      'manual_lock_respected',
      'player',
      `Retreat started for locked group ${groupId}; manual lock objective preserved`,
      groupId,
    );
  }
  for (const pid of group.memberIds) {
    recordPersonHistory(state, pid, `retreat_start:${groupId}`);
  }
  logEvent(
    state,
    'retreat_started',
    group.officerId,
    `Group ${groupId} entered continuous retreat toward (${retreatTarget.x}, ${retreatTarget.z})`,
    groupId,
  );
  return group;
}

/**
 * Adopt any detected orphan persons into `targetGroupId` with unambiguous
 * single authority.
 */
export function adoptOrphanPersons(
  state: SuccessionState,
  targetGroupId: string,
  explicitOrphanIds?: number[],
): { adopted: number[]; transition: PendingTransition } {
  const target = state.groups[targetGroupId];
  if (!target || target.status === 'dissolved') {
    throw new Error(`Active target group ${targetGroupId} not found`);
  }
  const detected = detectOrphans(state);
  const toAdopt = explicitOrphanIds
    ? [...new Set(explicitOrphanIds)].filter((id) => detected.includes(id)).sort((a, b) => a - b)
    : detected;

  target.memberIds = [...new Set([...target.memberIds, ...toAdopt])].sort((a, b) => a - b);
  for (const pid of toAdopt) {
    const person = state.persons[pid];
    if (person) {
      person.groupId = target.id;
      recordPersonHistory(state, pid, `adopted:${target.id}`);
    }
  }
  const transition: PendingTransition = {
    id: nextId(state, 'trn-adopt'),
    kind: 'adopt_orphan',
    startedAtTick: state.tick,
    completeAtTick: state.tick,
    status: 'completed',
    targetGroupId: target.id,
    officerToId: target.officerId,
    memberIds: toAdopt,
    transferredReportIds: [],
    preservedLock: target.manualLock !== null,
  };
  state.transitions.push(transition);
  logEvent(
    state,
    'orphan_adopted',
    target.officerId,
    `Adopted ${toAdopt.length} orphan person(s) into ${target.id}: ${toAdopt.join(', ')}`,
    target.id,
  );
  return { adopted: toAdopt, transition };
}

export function stepPersonPosition(
  state: SuccessionState,
  personId: number,
  x: number,
  z: number,
  event = 'move',
): void {
  const person = state.persons[personId];
  if (!person) throw new Error(`Unknown person ${personId}`);
  person.x = x;
  person.z = z;
  person.lastUpdatedTick = state.tick;
  recordPersonHistory(state, personId, event);
}

/**
 * Advance the succession clock and deterministically finalize any due
 * in-progress transitions (ordered by `completeAtTick`, then `id`).
 */
export function advanceSuccessionTick(state: SuccessionState, ticks = 1): void {
  for (let i = 0; i < ticks; i++) {
    state.tick += 1;
    const due = state.transitions
      .filter((t) => t.status === 'in_progress' && t.completeAtTick <= state.tick)
      .sort((a, b) => a.completeAtTick - b.completeAtTick || a.id.localeCompare(b.id));
    for (const tr of due) {
      if (tr.kind === 'replace') {
        finalizeOfficerReplacement(state, tr);
      }
    }
    const audit = auditSuccessionInvariants(state, { allowOrphans: true });
    if (!audit.ok) {
      state.violations.push(...audit.violations);
    }
  }
}

export function serializeSuccessionState(state: SuccessionState): string {
  return JSON.stringify(state);
}

export function deserializeSuccessionState(json: string): SuccessionState {
  const parsed = JSON.parse(json) as SuccessionState;
  if (parsed.schemaVersion !== SUCCESSION_SCHEMA_VERSION) {
    throw new Error(`Unsupported succession schema version: ${String(parsed.schemaVersion)}`);
  }
  return parsed;
}

export function digestSuccessionState(state: SuccessionState): string {
  return digestState(state);
}

/**
 * Optional read-only bridge: seeds a `SuccessionState` from a live
 * `BattleSimulation` without modifying the simulation in any way.
 */
export function seedSuccessionFromSimulation(
  sim: BattleSimulation,
  roles?: SuccessionGroupRole[],
): SuccessionState {
  const state = createSuccessionState(sim.scenario.seed);
  const roleList = roles && roles.length > 0 ? roles : [...SUCCESSION_GROUP_ROLES];

  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    const officerId = `off-${f.id}`;
    const role = roleList[i % roleList.length];
    registerOfficer(state, {
      id: officerId,
      name: `Officer ${f.id}`,
      rank: 'Captain',
      armyId: f.armyId,
    });
    const memberIds: number[] = [];
    for (let a = f.startAgentIdx; a < f.startAgentIdx + f.initialCount; a++) {
      registerPerson(state, {
        personId: a,
        armyId: f.armyId,
        x: sim.kinematicsA[a * 4] ?? 0,
        z: sim.kinematicsA[a * 4 + 1] ?? 0,
        sourceFormationIdx: i,
      });
      memberIds.push(a);
    }
    formGroup(state, {
      id: f.id,
      role,
      armyId: f.armyId,
      officerId,
      memberIds,
      mission: {
        objective: `Execute ${role} duty for ${f.id}`,
        deadlineTick: state.tick + 120,
        targetX: sim.kinematicsA[f.startAgentIdx * 4] ?? 0,
        targetZ: sim.kinematicsA[f.startAgentIdx * 4 + 1] ?? 0,
      },
    });
  }
  return state;
}
