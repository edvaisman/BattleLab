/**
 * Independent, offline commander-group membership checker.
 *
 * Models commander groups as lists of existing friendly formation IDs with
 * separate groups per side, and validates single snapshots as well as
 * before/after transitions without depending on production roster logic.
 */

export type Side = 0 | 1;

export type EligibilityReason = 'eligible' | 'dead' | 'routing' | 'rally' | 'locked' | 'uncommitted-reserve';

export interface UnitSnapshot {
  id: string;
  side: Side;
  aliveCount: number;
  initialCount: number;
  locked: boolean;
  heldBack: boolean;
  routing: boolean;
  rallyPhase: string | null;
  x?: number;
  z?: number;
}

export interface CommanderGroup {
  commanderId: string;
  side: Side;
  memberIds: string[];
}

export interface RosterSnapshot {
  tick: number;
  units: UnitSnapshot[];
  commanders: CommanderGroup[];
  /** Optional explicit uncommitted reserve tracking per side. */
  reserves?: Partial<Record<Side, string[]>>;
}

export type ViolationCode =
  | 'DUPLICATE_UNIT_IN_SNAPSHOT'
  | 'DUPLICATE_COMMANDER_ID'
  | 'UNKNOWN_FORMATION_ID'
  | 'CROSS_SIDE_OWNERSHIP'
  | 'DUPLICATE_MEMBERSHIP'
  | 'INELIGIBLE_MEMBER_ASSIGNED'
  | 'UNCOMMITTED_RESERVE_ASSIGNED'
  | 'MISSING_ELIGIBLE_COVERAGE'
  | 'INVALID_RESERVE_ENTRY'
  | 'HEADCOUNT_OUT_OF_BOUNDS'
  | 'FORMATION_SET_CHANGED'
  | 'SIDE_CHANGED'
  | 'HEADCOUNT_INCREASED'
  | 'INITIAL_COUNT_CHANGED'
  | 'LOCKED_UNIT_TRANSFERRED'
  | 'CROSS_SIDE_TRANSFER';

export interface CheckerViolation {
  code: ViolationCode;
  side?: Side;
  commanderId?: string;
  unitId?: string;
  message: string;
}

export interface SnapshotCheckResult {
  ok: boolean;
  tick: number;
  violations: CheckerViolation[];
  emptyCommanders: Array<{ commanderId: string; side: Side }>;
  eligibilityByUnit: Record<string, EligibilityReason>;
  headcountBySide: Record<Side, { totalAlive: number; eligibleAlive: number; assignedAlive: number }>;
}

export type MembershipEventKind = 'reassigned' | 'assigned-new' | 'removed-ineligible' | 'removed-other';

export interface MembershipTransfer {
  unitId: string;
  side: Side;
  fromCommanderId: string | null;
  toCommanderId: string | null;
  beforeEligibility: EligibilityReason;
  afterEligibility: EligibilityReason;
  kind: MembershipEventKind;
}

export type StructuralChangeKind = 'split' | 'join' | 'reassignment';

export interface StructuralChange {
  kind: StructuralChangeKind;
  side: Side;
  commanderIds: string[];
  movedUnitIds: string[];
}

export interface TransitionCheckResult {
  ok: boolean;
  beforeTick: number;
  afterTick: number;
  before: SnapshotCheckResult;
  after: SnapshotCheckResult;
  violations: CheckerViolation[];
  transfers: MembershipTransfer[];
  structuralChanges: StructuralChange[];
  headcountDeltaBySide: Record<Side, number>;
}

const INELIGIBLE_RALLY_PHASES = new Set(['retreating', 'recovering', 'reforming', 'withdrawn']);

/**
 * Pure, independent eligibility classifier derived solely from snapshot fields.
 * Order of precedence: dead > routing > rally > locked > uncommitted-reserve > eligible.
 */
export function classifyUnitEligibility(unit: UnitSnapshot): EligibilityReason {
  if (unit.aliveCount <= 0) return 'dead';
  if (unit.routing) return 'routing';
  if (unit.rallyPhase !== null && INELIGIBLE_RALLY_PHASES.has(unit.rallyPhase)) {
    return 'rally';
  }
  if (unit.locked) return 'locked';
  if (unit.heldBack) return 'uncommitted-reserve';
  return 'eligible';
}

export function checkSnapshot(snapshot: RosterSnapshot): SnapshotCheckResult {
  const violations: CheckerViolation[] = [];
  const unitById = new Map<string, UnitSnapshot>();
  const eligibilityByUnit: Record<string, EligibilityReason> = Object.create(null);
  const headcountBySide: Record<Side, { totalAlive: number; eligibleAlive: number; assignedAlive: number }> =
    {
      0: { totalAlive: 0, eligibleAlive: 0, assignedAlive: 0 },
      1: { totalAlive: 0, eligibleAlive: 0, assignedAlive: 0 },
    };

  for (const u of snapshot.units) {
    if (unitById.has(u.id)) {
      violations.push({
        code: 'DUPLICATE_UNIT_IN_SNAPSHOT',
        side: u.side,
        unitId: u.id,
        message: `Formation "${u.id}" appears more than once in snapshot units`,
      });
      continue;
    }
    if (
      !Number.isSafeInteger(u.aliveCount) ||
      !Number.isSafeInteger(u.initialCount) ||
      u.aliveCount < 0 ||
      u.aliveCount > u.initialCount
    ) {
      violations.push({
        code: 'HEADCOUNT_OUT_OF_BOUNDS',
        side: u.side,
        unitId: u.id,
        message: `Formation "${u.id}" has invalid headcount ${u.aliveCount}/${u.initialCount}`,
      });
    }
    unitById.set(u.id, u);
    const reason = classifyUnitEligibility(u);
    eligibilityByUnit[u.id] = reason;
    headcountBySide[u.side].totalAlive += Math.max(0, u.aliveCount);
    if (reason === 'eligible') {
      headcountBySide[u.side].eligibleAlive += Math.max(0, u.aliveCount);
    }
  }

  const commanderIdsSeen = new Set<string>();
  const assignedTo = new Map<string, string>();
  const emptyCommanders: Array<{ commanderId: string; side: Side }> = [];

  for (const cmd of snapshot.commanders) {
    if (commanderIdsSeen.has(cmd.commanderId)) {
      violations.push({
        code: 'DUPLICATE_COMMANDER_ID',
        side: cmd.side,
        commanderId: cmd.commanderId,
        message: `Commander "${cmd.commanderId}" appears more than once`,
      });
    }
    commanderIdsSeen.add(cmd.commanderId);

    if (cmd.memberIds.length === 0) {
      emptyCommanders.push({ commanderId: cmd.commanderId, side: cmd.side });
    }

    const seenInCommander = new Set<string>();
    for (const unitId of cmd.memberIds) {
      const u = unitById.get(unitId);
      if (!u) {
        violations.push({
          code: 'UNKNOWN_FORMATION_ID',
          side: cmd.side,
          commanderId: cmd.commanderId,
          unitId,
          message: `Commander "${cmd.commanderId}" references unknown formation "${unitId}"`,
        });
        continue;
      }

      if (u.side !== cmd.side) {
        violations.push({
          code: 'CROSS_SIDE_OWNERSHIP',
          side: cmd.side,
          commanderId: cmd.commanderId,
          unitId,
          message: `Commander "${cmd.commanderId}" (side ${cmd.side}) owns formation "${unitId}" from side ${u.side}`,
        });
      }

      if (seenInCommander.has(unitId) || assignedTo.has(unitId)) {
        const prev = assignedTo.get(unitId) ?? cmd.commanderId;
        violations.push({
          code: 'DUPLICATE_MEMBERSHIP',
          side: cmd.side,
          commanderId: cmd.commanderId,
          unitId,
          message: `Formation "${unitId}" assigned more than once (first "${prev}", again "${cmd.commanderId}")`,
        });
      } else {
        seenInCommander.add(unitId);
        assignedTo.set(unitId, cmd.commanderId);
        if (u.side === cmd.side) {
          headcountBySide[u.side].assignedAlive += Math.max(0, u.aliveCount);
        }
      }

      const reason = eligibilityByUnit[unitId];
      if (reason === 'uncommitted-reserve') {
        violations.push({
          code: 'UNCOMMITTED_RESERVE_ASSIGNED',
          side: cmd.side,
          commanderId: cmd.commanderId,
          unitId,
          message: `Uncommitted reserve "${unitId}" is assigned to active commander "${cmd.commanderId}"`,
        });
      } else if (reason !== 'eligible') {
        violations.push({
          code: 'INELIGIBLE_MEMBER_ASSIGNED',
          side: cmd.side,
          commanderId: cmd.commanderId,
          unitId,
          message: `Ineligible formation "${unitId}" (${reason}) is assigned to commander "${cmd.commanderId}"`,
        });
      }
    }
  }

  // Coverage check: every eligible formation must be assigned to a friendly commander.
  for (const u of snapshot.units) {
    if (eligibilityByUnit[u.id] === 'eligible' && !assignedTo.has(u.id)) {
      violations.push({
        code: 'MISSING_ELIGIBLE_COVERAGE',
        side: u.side,
        unitId: u.id,
        message: `Eligible formation "${u.id}" (side ${u.side}) is not covered by any commander group`,
      });
    }
  }

  // Validate optional explicit uncommitted reserves lists if provided.
  if (snapshot.reserves) {
    for (const side of [0, 1] as const) {
      const list = snapshot.reserves[side];
      if (!list) continue;
      const seen = new Set<string>();
      for (const unitId of list) {
        const u = unitById.get(unitId);
        if (!u) {
          violations.push({
            code: 'UNKNOWN_FORMATION_ID',
            side,
            unitId,
            message: `Reserve list for side ${side} references unknown formation "${unitId}"`,
          });
          continue;
        }
        if (u.side !== side) {
          violations.push({
            code: 'CROSS_SIDE_OWNERSHIP',
            side,
            unitId,
            message: `Reserve list for side ${side} contains formation "${unitId}" from side ${u.side}`,
          });
        }
        if (seen.has(unitId)) {
          violations.push({
            code: 'INVALID_RESERVE_ENTRY',
            side,
            unitId,
            message: `Reserve list for side ${side} duplicates formation "${unitId}"`,
          });
        }
        seen.add(unitId);
        const reason = eligibilityByUnit[unitId];
        if (reason !== 'uncommitted-reserve') {
          violations.push({
            code: 'INVALID_RESERVE_ENTRY',
            side,
            unitId,
            message: `Formation "${unitId}" listed in uncommitted reserves has eligibility "${reason}"`,
          });
        }
      }
      for (const unit of snapshot.units) {
        if (
          unit.side === side &&
          eligibilityByUnit[unit.id] === 'uncommitted-reserve' &&
          !seen.has(unit.id)
        ) {
          violations.push({
            code: 'INVALID_RESERVE_ENTRY',
            side,
            unitId: unit.id,
            message: 'Uncommitted formation missing from reserve list: ' + unit.id,
          });
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    tick: snapshot.tick,
    violations,
    emptyCommanders,
    eligibilityByUnit,
    headcountBySide,
  };
}

function ownerMap(snapshot: RosterSnapshot): Map<string, { commanderId: string; side: Side }> {
  const map = new Map<string, { commanderId: string; side: Side }>();
  for (const c of snapshot.commanders) {
    for (const id of c.memberIds) {
      if (!map.has(id)) map.set(id, { commanderId: c.commanderId, side: c.side });
    }
  }
  return map;
}

export function checkTransition(before: RosterSnapshot, after: RosterSnapshot): TransitionCheckResult {
  const beforeRes = checkSnapshot(before);
  const afterRes = checkSnapshot(after);
  const violations: CheckerViolation[] = [...beforeRes.violations, ...afterRes.violations];

  const beforeUnits = new Map(before.units.map((u) => [u.id, u]));
  const afterUnits = new Map(after.units.map((u) => [u.id, u]));

  // Formation ID preservation & headcount monotonicity (zero resurrection).
  for (const [id, bu] of beforeUnits) {
    const au = afterUnits.get(id);
    if (!au) {
      violations.push({
        code: 'FORMATION_SET_CHANGED',
        side: bu.side,
        unitId: id,
        message: `Formation "${id}" disappeared between tick ${before.tick} and ${after.tick}`,
      });
      continue;
    }
    if (bu.side !== au.side) {
      violations.push({
        code: 'SIDE_CHANGED',
        side: au.side,
        unitId: id,
        message: `Formation "${id}" changed side from ${bu.side} to ${au.side}`,
      });
    }
    if (bu.initialCount !== au.initialCount) {
      violations.push({
        code: 'INITIAL_COUNT_CHANGED',
        side: au.side,
        unitId: id,
        message: `Formation "${id}" initialCount changed from ${bu.initialCount} to ${au.initialCount}`,
      });
    }
    if (au.aliveCount > bu.aliveCount) {
      violations.push({
        code: 'HEADCOUNT_INCREASED',
        side: au.side,
        unitId: id,
        message: `Formation "${id}" headcount increased from ${bu.aliveCount} to ${au.aliveCount} (resurrection)`,
      });
    }
  }
  for (const [id, au] of afterUnits) {
    if (!beforeUnits.has(id)) {
      violations.push({
        code: 'FORMATION_SET_CHANGED',
        side: au.side,
        unitId: id,
        message: `Unexpected new formation "${id}" appeared at tick ${after.tick}`,
      });
    }
  }

  const beforeOwner = ownerMap(before);
  const afterOwner = ownerMap(after);
  const transfers: MembershipTransfer[] = [];

  for (const [id, au] of afterUnits) {
    const bu = beforeUnits.get(id);
    if (!bu) continue;
    const bo = beforeOwner.get(id) ?? null;
    const ao = afterOwner.get(id) ?? null;
    const bElig = beforeRes.eligibilityByUnit[id] ?? classifyUnitEligibility(bu);
    const aElig = afterRes.eligibilityByUnit[id] ?? classifyUnitEligibility(au);

    if (bo?.commanderId !== ao?.commanderId) {
      if (bo && ao && bo.side !== ao.side) {
        violations.push({
          code: 'CROSS_SIDE_TRANSFER',
          side: au.side,
          unitId: id,
          message: `Formation "${id}" transferred across sides (${bo.commanderId} -> ${ao.commanderId})`,
        });
      }
      if (bu.locked && au.locked && ao !== null) {
        violations.push({
          code: 'LOCKED_UNIT_TRANSFERRED',
          side: au.side,
          commanderId: ao.commanderId,
          unitId: id,
          message: `Player-locked formation "${id}" was transferred to "${ao.commanderId}"`,
        });
      }
      let kind: MembershipEventKind;
      if (bo && ao) kind = 'reassigned';
      else if (!bo && ao) kind = 'assigned-new';
      else if (bo && !ao && aElig !== 'eligible') kind = 'removed-ineligible';
      else kind = 'removed-other';

      transfers.push({
        unitId: id,
        side: au.side,
        fromCommanderId: bo?.commanderId ?? null,
        toCommanderId: ao?.commanderId ?? null,
        beforeEligibility: bElig,
        afterEligibility: aElig,
        kind,
      });
    }
  }

  // Classify structural changes per side (split, join, reassignment) among reassigned eligible units.
  const structuralChanges: StructuralChange[] = [];
  for (const side of [0, 1] as const) {
    const sideMoves = transfers.filter((t) => t.side === side && t.kind === 'reassigned');
    if (sideMoves.length === 0) continue;

    const beforeByCmd = new Map<string, Set<string>>();
    for (const c of before.commanders) {
      if (c.side === side) beforeByCmd.set(c.commanderId, new Set(c.memberIds));
    }
    const afterByCmd = new Map<string, Set<string>>();
    for (const c of after.commanders) {
      if (c.side === side) afterByCmd.set(c.commanderId, new Set(c.memberIds));
    }

    const sources = new Set(sideMoves.map((m) => m.fromCommanderId!));
    const dests = new Set(sideMoves.map((m) => m.toCommanderId!));

    const openedNewOrEmptyDest = [...dests].some(
      (d) => (beforeByCmd.get(d)?.size ?? 0) === 0 && (afterByCmd.get(d)?.size ?? 0) > 0,
    );
    const emptiedSource = [...sources].some(
      (s) => (beforeByCmd.get(s)?.size ?? 0) > 0 && (afterByCmd.get(s)?.size ?? 0) === 0,
    );

    if (sources.size === 1 && openedNewOrEmptyDest && !emptiedSource) {
      structuralChanges.push({
        kind: 'split',
        side,
        commanderIds: [...new Set([...sources, ...dests])],
        movedUnitIds: sideMoves.map((m) => m.unitId),
      });
    } else if (emptiedSource && dests.size === 1 && !openedNewOrEmptyDest) {
      structuralChanges.push({
        kind: 'join',
        side,
        commanderIds: [...new Set([...sources, ...dests])],
        movedUnitIds: sideMoves.map((m) => m.unitId),
      });
    } else {
      structuralChanges.push({
        kind: 'reassignment',
        side,
        commanderIds: [...new Set([...sources, ...dests])],
        movedUnitIds: sideMoves.map((m) => m.unitId),
      });
    }
  }

  return {
    ok: violations.length === 0,
    beforeTick: before.tick,
    afterTick: after.tick,
    before: beforeRes,
    after: afterRes,
    violations,
    transfers,
    structuralChanges,
    headcountDeltaBySide: {
      0: afterRes.headcountBySide[0].totalAlive - beforeRes.headcountBySide[0].totalAlive,
      1: afterRes.headcountBySide[1].totalAlive - beforeRes.headcountBySide[1].totalAlive,
    },
  };
}
