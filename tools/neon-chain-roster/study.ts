/**
 * Offline roster-membership study and live-replay harness for PR #117.
 * Replays player holds & release, reserve activation, and losses/rally on
 * v3_district and neon_salt_plain_standard across both seats of 15900000-15900003,
 * plus recorded split/join/reassignment, zero-eligible commander, and corruption demos.
 */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  checkSnapshot,
  checkTransition,
  classifyUnitEligibility,
  type CommanderGroup,
  type RosterSnapshot,
  type Side,
  type SnapshotCheckResult,
  type TransitionCheckResult,
  type UnitSnapshot,
  type ViolationCode,
} from './checker.js';

export const DEV_SEEDS = [15900000, 15900001, 15900002, 15900003] as const;
export const STUDY_BOARDS = ['v3_district', 'neon_salt_plain_standard'] as const;
export type StudyBoardId = (typeof STUDY_BOARDS)[number];

export function captureUnitSnapshots(world: BattleSimulation): UnitSnapshot[] {
  const state = world.mission!.current;
  return world.formations.map((f) => {
    const g = state.groups[f.index];
    return {
      id: f.id,
      side: f.armyId as Side,
      aliveCount: f.aliveCount,
      initialCount: f.initialCount,
      locked: g.lock !== null,
      heldBack: !g.released,
      routing: f.isRouting,
      rallyPhase: g.rally ? g.rally.phase : null,
      x: Math.round(f.centroidX * 100) / 100,
      z: Math.round(f.centroidZ * 100) / 100,
    };
  });
}

/**
 * Helper to build a clean baseline RosterSnapshot from raw unit snapshots
 * by placing all eligible units of each side under a single side commander
 * (plus any extra empty commanders requested) and listing uncommitted reserves.
 * Note: this is a test-fixture builder, NOT a production roster algorithm.
 */
export function buildSingleCommanderSnapshot(
  tick: number,
  units: UnitSnapshot[],
  extraEmptyCommanders: Array<{ commanderId: string; side: Side }> = [],
): RosterSnapshot {
  const members: Record<Side, string[]> = { 0: [], 1: [] };
  const reserves: Record<Side, string[]> = { 0: [], 1: [] };
  for (const u of units) {
    const status = classifyUnitEligibility(u);
    if (status === 'eligible') members[u.side].push(u.id);
    else if (status === 'uncommitted-reserve') reserves[u.side].push(u.id);
  }
  const commanders: CommanderGroup[] = [
    { commanderId: 'cmd-s0-main', side: 0, memberIds: members[0] },
    { commanderId: 'cmd-s1-main', side: 1, memberIds: members[1] },
    ...extraEmptyCommanders.map((c) => ({
      commanderId: c.commanderId,
      side: c.side,
      memberIds: [] as string[],
    })),
  ];
  return { tick, units, commanders, reserves };
}

function createWorld(boardId: StudyBoardId, seed: number, neuralSeat: Side): BattleSimulation {
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Expected command-v1 on ${boardId}`);
  game.seed = seed;
  game.mission.generals = neuralSeat === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
  return new BattleSimulation(game, false);
}

export interface CorruptionDemo {
  name: string;
  expectedCode: ViolationCode;
  detected: boolean;
  violationCodes: ViolationCode[];
  message: string;
}

export interface RecordedDemonstrations {
  boardId: StudyBoardId;
  seed: number;
  captureTick: number;
  split: TransitionCheckResult;
  join: TransitionCheckResult;
  reassignment: TransitionCheckResult;
  zeroEligibleCommander: SnapshotCheckResult;
  corruptions: CorruptionDemo[];
}

export function runRecordedDemonstrations(seed = 15900000): RecordedDemonstrations {
  const world = createWorld('v3_district', seed, 0);
  while (world.tick < 60) world.step();
  const units = captureUnitSnapshots(world);
  const s0Eligible = units.filter((u) => u.side === 0 && classifyUnitEligibility(u) === 'eligible');
  const s1Eligible = units.filter((u) => u.side === 1 && classifyUnitEligibility(u) === 'eligible');
  assert(s0Eligible.length >= 4 && s1Eligible.length >= 2, 'Need >=4 eligible units on side 0');

  const reserves: Record<Side, string[]> = {
    0: units
      .filter((u) => u.side === 0 && classifyUnitEligibility(u) === 'uncommitted-reserve')
      .map((u) => u.id),
    1: units
      .filter((u) => u.side === 1 && classifyUnitEligibility(u) === 'uncommitted-reserve')
      .map((u) => u.id),
  };

  // 1. Split: side 0 splits one commander into main + flank.
  const beforeSplit: RosterSnapshot = {
    tick: world.tick,
    units,
    commanders: [
      { commanderId: 'cmd-s0-a', side: 0, memberIds: s0Eligible.map((u) => u.id) },
      { commanderId: 'cmd-s0-b', side: 0, memberIds: [] },
      { commanderId: 'cmd-s1-a', side: 1, memberIds: s1Eligible.map((u) => u.id) },
    ],
    reserves,
  };
  const half = Math.floor(s0Eligible.length / 2);
  const afterSplit: RosterSnapshot = {
    tick: world.tick + 1,
    units,
    commanders: [
      { commanderId: 'cmd-s0-a', side: 0, memberIds: s0Eligible.slice(0, half).map((u) => u.id) },
      { commanderId: 'cmd-s0-b', side: 0, memberIds: s0Eligible.slice(half).map((u) => u.id) },
      { commanderId: 'cmd-s1-a', side: 1, memberIds: s1Eligible.map((u) => u.id) },
    ],
    reserves,
  };
  const split = checkTransition(beforeSplit, afterSplit);

  // 2. Reassignment: move 2 units from cmd-s0-b back to cmd-s0-a (both remain non-empty).
  const moveCount = Math.min(2, s0Eligible.length - half - 1);
  const afterReassign: RosterSnapshot = {
    tick: world.tick + 2,
    units,
    commanders: [
      {
        commanderId: 'cmd-s0-a',
        side: 0,
        memberIds: s0Eligible.slice(0, half + moveCount).map((u) => u.id),
      },
      {
        commanderId: 'cmd-s0-b',
        side: 0,
        memberIds: s0Eligible.slice(half + moveCount).map((u) => u.id),
      },
      { commanderId: 'cmd-s1-a', side: 1, memberIds: s1Eligible.map((u) => u.id) },
    ],
    reserves,
  };
  const reassignment = checkTransition(afterSplit, afterReassign);

  // 3. Join: merge cmd-s0-b into cmd-s0-a, leaving cmd-s0-b cleanly empty.
  const afterJoin: RosterSnapshot = {
    tick: world.tick + 3,
    units,
    commanders: [
      { commanderId: 'cmd-s0-a', side: 0, memberIds: s0Eligible.map((u) => u.id) },
      { commanderId: 'cmd-s0-b', side: 0, memberIds: [] },
      { commanderId: 'cmd-s1-a', side: 1, memberIds: s1Eligible.map((u) => u.id) },
    ],
    reserves,
  };
  const join = checkTransition(afterReassign, afterJoin);

  // 4. Same-side commander with zero eligible units (all side-0 units locked or held back).
  const lockedSide0Units = units.map((u) => (u.side === 0 ? { ...u, locked: true } : u));
  const zeroEligibleSnap: RosterSnapshot = {
    tick: world.tick + 4,
    units: lockedSide0Units,
    commanders: [
      { commanderId: 'cmd-s0-a', side: 0, memberIds: [] },
      { commanderId: 'cmd-s0-b', side: 0, memberIds: [] },
      { commanderId: 'cmd-s1-a', side: 1, memberIds: s1Eligible.map((u) => u.id) },
    ],
    reserves: { 0: [], 1: reserves[1] },
  };
  const zeroEligibleCommander = checkSnapshot(zeroEligibleSnap);

  // 5. Corruptions caught by the checker.
  const corruptions: CorruptionDemo[] = [];
  const pushSnapCorruption = (name: string, expectedCode: ViolationCode, snap: RosterSnapshot) => {
    const res = checkSnapshot(snap);
    const codes = res.violations.map((v) => v.code);
    corruptions.push({
      name,
      expectedCode,
      detected: !res.ok && codes.includes(expectedCode),
      violationCodes: codes,
      message: res.violations.find((v) => v.code === expectedCode)?.message ?? '',
    });
  };
  const pushTransCorruption = (
    name: string,
    expectedCode: ViolationCode,
    b: RosterSnapshot,
    a: RosterSnapshot,
  ) => {
    const res = checkTransition(b, a);
    const codes = res.violations.map((v) => v.code);
    corruptions.push({
      name,
      expectedCode,
      detected: !res.ok && codes.includes(expectedCode),
      violationCodes: codes,
      message: res.violations.find((v) => v.code === expectedCode)?.message ?? '',
    });
  };

  // (a) Duplicate membership across two commanders
  pushSnapCorruption('duplicate-membership', 'DUPLICATE_MEMBERSHIP', {
    ...afterSplit,
    commanders: [
      {
        commanderId: 'cmd-s0-a',
        side: 0,
        memberIds: [...afterSplit.commanders[0].memberIds, afterSplit.commanders[1].memberIds[0]],
      },
      afterSplit.commanders[1],
      afterSplit.commanders[2],
    ],
  });

  // (b) Missing eligible coverage
  pushSnapCorruption('missing-eligible-coverage', 'MISSING_ELIGIBLE_COVERAGE', {
    ...afterSplit,
    commanders: [
      { commanderId: 'cmd-s0-a', side: 0, memberIds: afterSplit.commanders[0].memberIds.slice(1) },
      afterSplit.commanders[1],
      afterSplit.commanders[2],
    ],
  });

  // (c) Cross-side ownership
  pushSnapCorruption('cross-side-ownership', 'CROSS_SIDE_OWNERSHIP', {
    ...afterSplit,
    commanders: [
      {
        commanderId: 'cmd-s0-a',
        side: 0,
        memberIds: [...afterSplit.commanders[0].memberIds, s1Eligible[0].id],
      },
      afterSplit.commanders[1],
      { commanderId: 'cmd-s1-a', side: 1, memberIds: s1Eligible.slice(1).map((u) => u.id) },
    ],
  });

  // (d) Unknown formation ID
  pushSnapCorruption('unknown-formation-id', 'UNKNOWN_FORMATION_ID', {
    ...afterSplit,
    commanders: [
      {
        commanderId: 'cmd-s0-a',
        side: 0,
        memberIds: [...afterSplit.commanders[0].memberIds, 'ghost_unit_999'],
      },
      afterSplit.commanders[1],
      afterSplit.commanders[2],
    ],
  });

  // (e) Locked unit assigned to active commander
  const lockedUnits = units.map((u) => (u.id === s0Eligible[0].id ? { ...u, locked: true } : u));
  pushSnapCorruption('locked-unit-assigned', 'INELIGIBLE_MEMBER_ASSIGNED', {
    ...afterSplit,
    units: lockedUnits,
  });

  // (f) Routing / rally unit assigned to active commander
  const rallyUnits = units.map((u) => (u.id === s0Eligible[0].id ? { ...u, rallyPhase: 'recovering' } : u));
  pushSnapCorruption('rally-unit-assigned', 'INELIGIBLE_MEMBER_ASSIGNED', {
    ...afterSplit,
    units: rallyUnits,
  });

  // (g) Uncommitted reserve assigned to active commander
  const reserveId = reserves[0][0] ?? s0Eligible[0].id;
  const reserveUnits = reserves[0].length
    ? units
    : units.map((u) => (u.id === reserveId ? { ...u, heldBack: true } : u));
  pushSnapCorruption('uncommitted-reserve-assigned', 'UNCOMMITTED_RESERVE_ASSIGNED', {
    tick: world.tick,
    units: reserveUnits,
    commanders: [
      {
        commanderId: 'cmd-s0-a',
        side: 0,
        memberIds: [...new Set([...afterSplit.commanders[0].memberIds, reserveId])],
      },
      afterSplit.commanders[1],
      afterSplit.commanders[2],
    ],
  });

  // (h) Headcount resurrection across transition
  const resurrectedUnits = units.map((u) =>
    u.id === s0Eligible[0].id ? { ...u, aliveCount: u.aliveCount + 1, initialCount: u.initialCount } : u,
  );
  const weakenedUnits = units.map((u) =>
    u.id === s0Eligible[0].id ? { ...u, aliveCount: Math.max(1, u.aliveCount - 2) } : u,
  );
  pushTransCorruption(
    'headcount-resurrection',
    'HEADCOUNT_INCREASED',
    buildSingleCommanderSnapshot(world.tick, weakenedUnits),
    buildSingleCommanderSnapshot(world.tick + 1, resurrectedUnits),
  );

  // (i) Formation ID dropped across transition
  pushTransCorruption(
    'formation-dropped',
    'FORMATION_SET_CHANGED',
    buildSingleCommanderSnapshot(world.tick, units),
    buildSingleCommanderSnapshot(
      world.tick + 1,
      units.filter((u) => u.id !== s0Eligible[0].id),
    ),
  );

  return {
    boardId: 'v3_district',
    seed,
    captureTick: world.tick,
    split,
    join,
    reassignment,
    zeroEligibleCommander,
    corruptions,
  };
}

export interface ReplayRow {
  boardId: StudyBoardId;
  seed: number;
  seat: Side;
  holdRelease: {
    targetUnitId: string;
    holdQueuedTick: number;
    holdConfirmedTick: number;
    releaseQueuedTick: number;
    releaseConfirmedTick: number;
    holdTransitionOk: boolean;
    releaseTransitionOk: boolean;
    firstPhysicalConsequenceTick: number | null;
    firstPhysicalDeltaDist: number;
  };
  reserveActivation: {
    initialHeldBackCount: number;
    activatedUnitId: string | null;
    activationTick: number | null;
    transitionOk: boolean;
    firstMoveAfterActivationTick: number | null;
  };
  lossesAndRally: {
    horizonTick: number;
    firstCasualtyTick: number | null;
    firstCasualtyUnitId: string | null;
    totalCasualtiesOnSeat: number;
    firstRallyOrRouteTick: number | null;
    firstRallyUnitId: string | null;
    firstRallyPhase: string | null;
    rejoinedCount: number;
    transitionOk: boolean;
  };
}

export function runSingleReplay(boardId: StudyBoardId, seed: number, seat: Side): ReplayRow {
  // --- 1. Player hold & release (paired with unheld control for physical consequence) ---
  const heldWorld = createWorld(boardId, seed, seat);
  const ctrlWorld = createWorld(boardId, seed, seat);
  while (heldWorld.tick < 25) {
    heldWorld.step();
    ctrlWorld.step();
  }
  const preHoldUnits = captureUnitSnapshots(heldWorld);
  const target = preHoldUnits.find((u) => u.side === seat && classifyUnitEligibility(u) === 'eligible');
  assert(target, `No eligible unit found for ${boardId} seed=${seed} seat=${seat} at tick 25`);
  const targetIdx = heldWorld.formations.findIndex((f) => f.id === target.id);
  const beforeHoldSnap = buildSingleCommanderSnapshot(heldWorld.tick, preHoldUnits);

  const holdQueuedTick = heldWorld.tick;
  assert(heldWorld.mission!.queue(heldWorld, targetIdx, 'hold'), 'Failed to queue hold');

  let holdConfirmedTick = -1;
  let heldSnap: RosterSnapshot | null = null;
  let firstPhysicalConsequenceTick: number | null = null;
  let firstPhysicalDeltaDist = 0;

  while (heldWorld.tick < 70) {
    heldWorld.step();
    ctrlWorld.step();
    const hf = heldWorld.formations[targetIdx];
    const cf = ctrlWorld.formations[targetIdx];
    const dist = Math.hypot(hf.centroidX - cf.centroidX, hf.centroidZ - cf.centroidZ);
    if (firstPhysicalConsequenceTick === null && dist > 0.05) {
      firstPhysicalConsequenceTick = heldWorld.tick;
      firstPhysicalDeltaDist = Math.round(dist * 1000) / 1000;
    }
    if (holdConfirmedTick < 0 && heldWorld.mission!.current.groups[targetIdx].lock !== null) {
      holdConfirmedTick = heldWorld.tick;
      heldSnap = buildSingleCommanderSnapshot(heldWorld.tick, captureUnitSnapshots(heldWorld));
    }
  }
  assert(heldSnap !== null, 'Hold was never confirmed');
  const holdTrans = checkTransition(beforeHoldSnap, heldSnap);

  const releaseQueuedTick = heldWorld.tick;
  assert(heldWorld.mission!.queue(heldWorld, targetIdx, 'release'), 'Failed to queue release');
  let releaseConfirmedTick = -1;
  let releasedSnap: RosterSnapshot | null = null;
  while (heldWorld.tick < 110) {
    heldWorld.step();
    ctrlWorld.step();
    const hf = heldWorld.formations[targetIdx];
    const cf = ctrlWorld.formations[targetIdx];
    const dist = Math.hypot(hf.centroidX - cf.centroidX, hf.centroidZ - cf.centroidZ);
    if (firstPhysicalConsequenceTick === null && dist > 0.05) {
      firstPhysicalConsequenceTick = heldWorld.tick;
      firstPhysicalDeltaDist = Math.round(dist * 1000) / 1000;
    }
    if (releaseConfirmedTick < 0 && heldWorld.mission!.current.groups[targetIdx].lock === null) {
      releaseConfirmedTick = heldWorld.tick;
      releasedSnap = buildSingleCommanderSnapshot(heldWorld.tick, captureUnitSnapshots(heldWorld));
    }
  }
  assert(releasedSnap !== null, 'Release was never confirmed');
  const releaseTrans = checkTransition(heldSnap, releasedSnap);

  // --- 2 & 3. Unmodified battle replay: reserve activation + losses / routing / rally ---
  const sim = createWorld(boardId, seed, seat);
  sim.step(); // tick 1
  const initUnits = captureUnitSnapshots(sim);
  const initialReserves = new Set(
    initUnits
      .filter((u) => u.side === seat && classifyUnitEligibility(u) === 'uncommitted-reserve')
      .map((u) => u.id),
  );
  const initSeatAlive = initUnits.filter((u) => u.side === seat).reduce((acc, u) => acc + u.aliveCount, 0);

  let prevUnits = initUnits;
  let prevTick = sim.tick;

  let activatedUnitId: string | null = null;
  let activationTick: number | null = null;
  let activationAnchorPos: { x: number; z: number } | null = null;
  let firstMoveAfterActivationTick: number | null = null;
  let reserveTransitionOk = true;

  let firstCasualtyTick: number | null = null;
  let firstCasualtyUnitId: string | null = null;
  let firstRallyOrRouteTick: number | null = null;
  let firstRallyUnitId: string | null = null;
  let firstRallyPhase: string | null = null;
  let rejoinedCount = 0;
  let lossesTransitionOk = true;

  const MAX_TICKS = 900;
  const CHECK_INTERVAL = 10;
  const inRally = new Set<string>();

  while (sim.tick < MAX_TICKS && sim.winnerArmyId < 0) {
    sim.step();
    if (sim.tick % CHECK_INTERVAL !== 0 && sim.winnerArmyId < 0) continue;

    const curUnits = captureUnitSnapshots(sim);
    const curById = new Map(curUnits.map((u) => [u.id, u]));
    const prevById = new Map(prevUnits.map((u) => [u.id, u]));

    // Check reserve activation
    if (activatedUnitId === null && initialReserves.size > 0) {
      for (const rid of initialReserves) {
        const pu = prevById.get(rid);
        const cu = curById.get(rid);
        if (pu?.heldBack && cu && !cu.heldBack) {
          activatedUnitId = rid;
          activationTick = sim.tick;
          activationAnchorPos = { x: cu.x ?? 0, z: cu.z ?? 0 };
          const tr = checkTransition(
            buildSingleCommanderSnapshot(prevTick, prevUnits),
            buildSingleCommanderSnapshot(sim.tick, curUnits),
          );
          reserveTransitionOk = tr.ok;
          break;
        }
      }
    } else if (
      activatedUnitId !== null &&
      firstMoveAfterActivationTick === null &&
      activationAnchorPos !== null
    ) {
      const cu = curById.get(activatedUnitId);
      if (cu && Math.hypot((cu.x ?? 0) - activationAnchorPos.x, (cu.z ?? 0) - activationAnchorPos.z) > 0.2) {
        firstMoveAfterActivationTick = sim.tick;
      }
    }

    // Check losses, routing, rally
    let triggeredLossOrRally = false;
    for (const cu of curUnits) {
      if (cu.side !== seat) continue;
      const pu = prevById.get(cu.id);
      if (firstCasualtyTick === null && cu.aliveCount < cu.initialCount) {
        firstCasualtyTick = sim.tick;
        firstCasualtyUnitId = cu.id;
        triggeredLossOrRally = true;
      }
      const isCurrentlyRallyOrRoute =
        cu.routing || (cu.rallyPhase !== null && cu.rallyPhase !== 'steady' && cu.rallyPhase !== 'none');
      if (isCurrentlyRallyOrRoute) {
        if (!inRally.has(cu.id)) {
          inRally.add(cu.id);
          if (firstRallyOrRouteTick === null) {
            firstRallyOrRouteTick = sim.tick;
            firstRallyUnitId = cu.id;
            firstRallyPhase = cu.routing ? 'routing' : cu.rallyPhase;
            triggeredLossOrRally = true;
          }
        }
      } else if (inRally.has(cu.id) && cu.aliveCount > 0) {
        inRally.delete(cu.id);
        rejoinedCount++;
        triggeredLossOrRally = true;
      }
      if (pu && cu.aliveCount < pu.aliveCount && firstCasualtyTick === null) {
        firstCasualtyTick = sim.tick;
        firstCasualtyUnitId = cu.id;
        triggeredLossOrRally = true;
      }
    }

    if (triggeredLossOrRally) {
      const tr = checkTransition(
        buildSingleCommanderSnapshot(prevTick, prevUnits),
        buildSingleCommanderSnapshot(sim.tick, curUnits),
      );
      if (!tr.ok) lossesTransitionOk = false;
    }

    prevUnits = curUnits;
    prevTick = sim.tick;
  }

  const finalSeatAlive = prevUnits.filter((u) => u.side === seat).reduce((acc, u) => acc + u.aliveCount, 0);

  return {
    boardId,
    seed,
    seat,
    holdRelease: {
      targetUnitId: target.id,
      holdQueuedTick,
      holdConfirmedTick,
      releaseQueuedTick,
      releaseConfirmedTick,
      holdTransitionOk: holdTrans.ok,
      releaseTransitionOk: releaseTrans.ok,
      firstPhysicalConsequenceTick,
      firstPhysicalDeltaDist,
    },
    reserveActivation: {
      initialHeldBackCount: initialReserves.size,
      activatedUnitId,
      activationTick,
      transitionOk: reserveTransitionOk,
      firstMoveAfterActivationTick,
    },
    lossesAndRally: {
      horizonTick: sim.tick,
      firstCasualtyTick,
      firstCasualtyUnitId,
      totalCasualtiesOnSeat: initSeatAlive - finalSeatAlive,
      firstRallyOrRouteTick,
      firstRallyUnitId,
      firstRallyPhase,
      rejoinedCount,
      transitionOk: lossesTransitionOk,
    },
  };
}

export interface RosterStudyReport {
  seeds: readonly number[];
  boards: readonly StudyBoardId[];
  demonstrations: RecordedDemonstrations;
  replays: ReplayRow[];
}

export function runFullRosterStudy(
  seeds: readonly number[] = DEV_SEEDS,
  boards: readonly StudyBoardId[] = STUDY_BOARDS,
): RosterStudyReport {
  const demonstrations = runRecordedDemonstrations(seeds[0] ?? 15900000);
  const replays: ReplayRow[] = [];
  for (const boardId of boards) {
    for (const seed of seeds) {
      for (const seat of [0, 1] as const) {
        replays.push(runSingleReplay(boardId, seed, seat));
      }
    }
  }
  return { seeds, boards, demonstrations, replays };
}
