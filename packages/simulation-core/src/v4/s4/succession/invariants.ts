/**
 * Invariant auditing for Neon #164 Delivery 47 — Real Command Succession.
 *
 * Checks:
 *  1. One unambiguous authority over each person (no duplicates, no drops, valid officer)
 *  2. No orphans (reported separately so orphan-detection tests can inspect them)
 *  3. Continuous physical history (monotonic ticks, bounded step distance / no teleport)
 *  4. Private memory integrity (every memory stays with its original officer)
 *  5. Manual lock preservation (locked orders are not overwritten)
 */

import type { InvariantAuditResult, SuccessionState } from './types.js';

export function detectOrphans(state: SuccessionState): number[] {
  const claimed = new Set<number>();
  for (const group of Object.values(state.groups)) {
    if (group.status === 'dissolved') continue;
    for (const pid of group.memberIds) {
      claimed.add(pid);
    }
  }
  const orphans: number[] = [];
  for (const pid of state.baselinePersonIds) {
    const person = state.persons[pid];
    if (!person) {
      orphans.push(pid);
      continue;
    }
    if (!claimed.has(pid) || person.groupId === null) {
      orphans.push(pid);
    } else {
      const grp = state.groups[person.groupId];
      if (!grp || grp.status === 'dissolved' || !grp.memberIds.includes(pid)) {
        orphans.push(pid);
      }
    }
  }
  return orphans.sort((a, b) => a - b);
}

export function auditSuccessionInvariants(
  state: SuccessionState,
  opts: { allowOrphans?: boolean } = {},
): InvariantAuditResult {
  const violations: string[] = [];
  let uniqueAuthorities = true;
  let continuousHistory = true;
  let privateMemoryIntegrity = true;
  let manualLockPreserved = true;

  const activeGroups = Object.values(state.groups).filter((g) => g.status !== 'dissolved');
  const dissolvedGroups = Object.values(state.groups).filter((g) => g.status === 'dissolved');

  // 1. Check baseline person uniqueness and single unambiguous authority.
  const baselineSet = new Set(state.baselinePersonIds);
  if (baselineSet.size !== state.baselinePersonIds.length) {
    uniqueAuthorities = false;
    violations.push(`tick=${state.tick}: duplicate person IDs in baselinePersonIds`);
  }

  const groupOwnerByPerson = new Map<number, string>();
  const pendingReplacements = new Set<string>();
  for (const tr of state.transitions) {
    if (tr.kind === 'replace' && tr.status === 'in_progress' && tr.officerFromId) {
      pendingReplacements.add(tr.officerFromId);
    }
  }

  for (const group of activeGroups) {
    const officer = state.officers[group.officerId];
    if (!officer) {
      uniqueAuthorities = false;
      violations.push(
        `tick=${state.tick}: active group ${group.id} references unknown officer ${group.officerId}`,
      );
    } else if (
      officer.status !== 'active' &&
      !pendingReplacements.has(officer.id)
    ) {
      uniqueAuthorities = false;
      violations.push(
        `tick=${state.tick}: active group ${group.id} is commanded by non-active officer ${officer.id} (status=${officer.status})`,
      );
    }

    const seenInGroup = new Set<number>();
    for (const pid of group.memberIds) {
      if (!baselineSet.has(pid)) {
        uniqueAuthorities = false;
        violations.push(
          `tick=${state.tick}: active group ${group.id} contains unregistered person ${pid}`,
        );
      }
      if (seenInGroup.has(pid)) {
        uniqueAuthorities = false;
        violations.push(
          `tick=${state.tick}: duplicate person ${pid} inside group ${group.id}`,
        );
      }
      seenInGroup.add(pid);

      const existingGroup = groupOwnerByPerson.get(pid);
      if (existingGroup) {
        uniqueAuthorities = false;
        violations.push(
          `tick=${state.tick}: dual authority on person ${pid} (${existingGroup} and ${group.id})`,
        );
      } else {
        groupOwnerByPerson.set(pid, group.id);
      }

      const person = state.persons[pid];
      if (!person) {
        uniqueAuthorities = false;
        violations.push(
          `tick=${state.tick}: group ${group.id} references missing PersonRecord ${pid}`,
        );
      } else if (person.groupId !== group.id) {
        uniqueAuthorities = false;
        violations.push(
          `tick=${state.tick}: person ${pid} pointer mismatch (person.groupId=${person.groupId}, claimedBy=${group.id})`,
        );
      }
    }
  }

  // Ensure no dropped persons from baseline.
  for (const pid of state.baselinePersonIds) {
    if (!state.persons[pid]) {
      uniqueAuthorities = false;
      violations.push(`tick=${state.tick}: dropped baseline person ${pid}`);
    }
  }

  // 2. Orphan detection.
  const orphanPersonIds = detectOrphans(state);
  const noOrphans = orphanPersonIds.length === 0;
  if (!noOrphans && !opts.allowOrphans) {
    violations.push(
      `tick=${state.tick}: orphan person(s) without active authority: ${orphanPersonIds.join(', ')}`,
    );
  }

  // 3. Continuous physical history (monotonic tick + bounded step distance).
  const byPerson = new Map<number, typeof state.history>();
  for (const entry of state.history) {
    const arr = byPerson.get(entry.personId);
    if (arr) arr.push(entry);
    else byPerson.set(entry.personId, [entry]);
  }
  const maxStep = state.config.maxStepDistance;
  for (const [pid, entries] of byPerson.entries()) {
    for (let i = 1; i < entries.length; i++) {
      const prev = entries[i - 1];
      const curr = entries[i];
      if (curr.tick < prev.tick) {
        continuousHistory = false;
        violations.push(
          `tick=${state.tick}: non-monotonic history for person ${pid} (${prev.tick} -> ${curr.tick})`,
        );
        continue;
      }
      const dx = curr.x - prev.x;
      const dz = curr.z - prev.z;
      const dist = Math.hypot(dx, dz);
      const dt = Math.max(1, curr.tick - prev.tick);
      if (!Number.isFinite(dist) || dist > maxStep * dt + 1e-6) {
        continuousHistory = false;
        violations.push(
          `tick=${state.tick}: teleport/discontinuity for person ${pid} (${dist.toFixed(2)}m over ${dt} tick(s), max=${(maxStep * dt).toFixed(2)}m)`,
        );
      }
    }
  }

  // 4. Private memory integrity: never migrated away from original owner.
  const seenMemoryIds = new Map<string, string>();
  for (const officer of Object.values(state.officers)) {
    for (const mem of officer.privateMemories) {
      const recordedOwner = state.memoryOwnership[mem.id];
      if (recordedOwner && recordedOwner !== officer.id) {
        privateMemoryIntegrity = false;
        violations.push(
          `tick=${state.tick}: private memory ${mem.id} leaked from ${recordedOwner} to ${officer.id}`,
        );
      }
      if (mem.ownerOfficerId !== officer.id) {
        privateMemoryIntegrity = false;
        violations.push(
          `tick=${state.tick}: private memory ${mem.id} owner mismatch (ownerOfficerId=${mem.ownerOfficerId}, heldBy=${officer.id})`,
        );
      }
      const otherHolder = seenMemoryIds.get(mem.id);
      if (otherHolder && otherHolder !== officer.id) {
        privateMemoryIntegrity = false;
        violations.push(
          `tick=${state.tick}: private memory ${mem.id} duplicated across ${otherHolder} and ${officer.id}`,
        );
      }
      seenMemoryIds.set(mem.id, officer.id);
    }
  }

  // Check no registered private memory disappeared.
  for (const [memId, ownerId] of Object.entries(state.memoryOwnership)) {
    if (seenMemoryIds.get(memId) !== ownerId) {
      privateMemoryIntegrity = false;
      violations.push(
        `tick=${state.tick}: private memory ${memId} missing from original owner ${ownerId}`,
      );
    }
  }

  // 5. Manual lock preservation.
  for (const [groupId, expectedLock] of Object.entries(state.activeLocks)) {
    const group = state.groups[groupId];
    if (!group) {
      manualLockPreserved = false;
      violations.push(
        `tick=${state.tick}: locked group ${groupId} disappeared while manual lock active`,
      );
      continue;
    }
    if (!group.manualLock) {
      manualLockPreserved = false;
      violations.push(
        `tick=${state.tick}: manual lock on ${groupId} was unexpectedly cleared`,
      );
      continue;
    }
    if (
      group.manualLock.orderKind !== expectedLock.orderKind ||
      group.manualLock.lockedAtTick !== expectedLock.lockedAtTick
    ) {
      manualLockPreserved = false;
      violations.push(
        `tick=${state.tick}: manual lock on ${groupId} was overwritten (${expectedLock.orderKind}@${expectedLock.lockedAtTick} -> ${group.manualLock.orderKind}@${group.manualLock.lockedAtTick})`,
      );
    }
    if (
      expectedLock.lockedObjective &&
      group.mission &&
      group.mission.objective !== expectedLock.lockedObjective
    ) {
      manualLockPreserved = false;
      violations.push(
        `tick=${state.tick}: locked mission objective on ${groupId} was overwritten ("${expectedLock.lockedObjective}" -> "${group.mission.objective}")`,
      );
    }
  }

  const ok =
    uniqueAuthorities &&
    (opts.allowOrphans ? true : noOrphans) &&
    continuousHistory &&
    privateMemoryIntegrity &&
    manualLockPreserved;

  return {
    ok,
    tick: state.tick,
    personCount: state.baselinePersonIds.length,
    activeGroupCount: activeGroups.length,
    dissolvedGroupCount: dissolvedGroups.length,
    uniqueAuthorities,
    noOrphans,
    orphanPersonIds,
    continuousHistory,
    privateMemoryIntegrity,
    manualLockPreserved,
    violations,
  };
}
