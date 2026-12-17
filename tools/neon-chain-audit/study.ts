/**
 * Falsification study of #119's real two-level `command-rules` hierarchy (PR #120).
 *
 * Covers Salt Plain, Market District, and mixed-force Ridge across seeds 16200000-16200003
 * and both seats:
 *  - Derives first transfer unit & tick from ordinary unmodified games
 *  - Applies normal player holds/releases at T-1, T, and T+1 around the transfer
 *  - Verifies real reinforce/regroup directives and loss/rally roster changes
 *  - Audits eligibility, source/dest membership, accepted orders, movement, and changed reports
 *  - Includes no-change deterministic replay, checkpoint restore either side of event,
 *    and 4 deliberately broken trace controls caught by the independent auditor.
 */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import {
  auditChainTrace,
  type AuditDiscrepancy,
  type AuditDiscrepancyCode,
  type ChainAuditFrame,
  type RawUnitFrame,
  type Side,
} from './auditor.js';

export const DEV_SEEDS = [16200000, 16200001, 16200002, 16200003] as const;
export const AUDIT_BOARDS = ['neon_salt_plain_standard', 'v3_district', 'v3_ridge'] as const;
export type AuditBoardId = (typeof AUDIT_BOARDS)[number];

function createCommandWorld(boardId: AuditBoardId, seed: number): BattleSimulation {
  const game = loadGame(boardId);
  assert(game?.mission?.engine === 'command-v1', `Expected command-v1 on ${boardId}`);
  game.seed = seed;
  game.mission.generals = ['command-rules', 'command-rules'];
  return new BattleSimulation(game, false);
}

function heldBefore(world: BattleSimulation, seat: Side) {
  if (world.tick % 100 !== 19) return undefined;
  return world.formations
    .filter((f) => f.armyId === seat && !world.mission!.current.groups[f.index].released)
    .map((f) => ({ unit: f.index, since: world.mission!.current.groups[f.index].assignedAt }));
}
function captureFrame(world: BattleSimulation, seat: Side, isReviewTick: boolean): ChainAuditFrame {
  const state = world.mission!.current;
  const sideRec = state.generalDecision!.sides[seat];
  const chain = sideRec.chain!;
  assert(chain && chain.fingerprint === 'command-rules-1', 'Expected command-rules-1 chain state');

  const units: RawUnitFrame[] = world.formations.map((f) => {
    const g = state.groups[f.index];
    return {
      index: f.index,
      id: f.id,
      side: f.armyId as Side,
      aliveCount: f.aliveCount,
      initialCount: f.initialCount,
      locked: g.lock !== null,
      lockDirective: g.lock,
      released: g.released,
      routing: f.isRouting,
      rallyPhase: g.rally ? g.rally.phase : null,
      x: Math.round(f.centroidX * 100) / 100,
      z: Math.round(f.centroidZ * 100) / 100,
      issuerSlot: g.field?.order.issuer?.slot ?? null,
      orderTask: g.field?.order.task ?? '',
      assignedAt: g.assignedAt,
    };
  });

  const acceptedOrders =
    sideRec.lastReviewTick === world.tick
      ? sideRec.recipients
          .filter((r) => r.accepted)
          .map((r) => ({
            groupIndex: r.groupIndex,
            groupId: r.groupId,
            task: r.task,
            post: r.post,
            issuerSlot: state.groups[r.groupIndex].field?.order.issuer?.slot ?? null,
          }))
      : [];

  return {
    tick: world.tick,
    seat,
    isReviewTick,
    directive: chain.directive,
    reportJson: chain.report ? JSON.stringify(chain.report) : null,
    commanders: chain.commanders.map((c) => ({
      slot: c.slot,
      duty: c.duty,
      tactic: c.tactic,
      members: [...c.members],
    })),
    transfers: chain.transfers.map((t) => ({ unit: t.unit, from: t.from, to: t.to })),
    reserves: [...chain.reserves],
    unavailable: [...chain.unavailable],
    acceptedOrders,
    units,
  };
}

export interface DerivedTransferEvent {
  tick: number;
  unitIndex: number;
  unitId: string;
  fromSlot: number;
  toSlot: number;
  directive: string;
}

export interface BaselineScanResult {
  boardId: AuditBoardId;
  seed: number;
  seat: Side;
  horizonTick: number;
  baselineAuditOk: boolean;
  baselineDiscrepancies: AuditDiscrepancy[];
  firstTransfer: DerivedTransferEvent | null;
  sawReinforceOrRegroup: boolean;
  sawLossOrRallyRosterChange: boolean;
  finalDigest: string;
}

export function scanBaseline(
  boardId: AuditBoardId,
  seed: number,
  seat: Side,
  maxTick = 1420,
): { scan: BaselineScanResult; frames: ChainAuditFrame[] } {
  const world = createCommandWorld(boardId, seed);
  const frames: ChainAuditFrame[] = [];
  let firstTransfer: DerivedTransferEvent | null = null;
  let firstReserveTransfer: DerivedTransferEvent | null = null;
  let sawReinforceOrRegroup = false;
  let sawLossOrRallyRosterChange = false;
  let prevUnavailCount = 0;

  while (world.tick < maxTick && world.winnerArmyId === -1) {
    const held = heldBefore(world, seat);
    world.step();
    const isReview = world.tick % 100 === 20;
    if (!isReview) continue;
    const frame = captureFrame(world, seat, true);
    frame.heldBefore = held;
    frames.push(frame);

    if (frame.directive === 'reinforce' || frame.directive === 'regroup') {
      sawReinforceOrRegroup = true;
    }
    if (frame.unavailable.length !== prevUnavailCount && frame.unavailable.length > 0) {
      sawLossOrRallyRosterChange = true;
    }
    prevUnavailCount = frame.unavailable.length;

    for (const tr of frame.transfers) {
      const unitId = world.formations[tr.unit]?.id ?? `u_${tr.unit}`;
      const ev: DerivedTransferEvent = {
        tick: world.tick,
        unitIndex: tr.unit,
        unitId,
        fromSlot: tr.from,
        toSlot: tr.to,
        directive: frame.directive,
      };
      if (tr.from >= 0 && firstTransfer === null) {
        firstTransfer = ev;
      } else if (tr.from === -1 && world.tick > 20 && firstReserveTransfer === null) {
        firstReserveTransfer = ev;
      } else if (tr.from === -1 && firstReserveTransfer === null) {
        firstReserveTransfer = ev;
      }
    }
  }

  const audit = auditChainTrace(frames);
  return {
    scan: {
      boardId,
      seed,
      seat,
      horizonTick: world.tick,
      baselineAuditOk: audit.ok,
      baselineDiscrepancies: audit.discrepancies,
      firstTransfer: firstTransfer ?? firstReserveTransfer,
      sawReinforceOrRegroup,
      sawLossOrRallyRosterChange,
      finalDigest: world.getStateDigest(),
    },
    frames,
  };
}

export type TimingOffset = -1 | 0 | 1;

export interface DisruptionTrialResult {
  boardId: AuditBoardId;
  seed: number;
  seat: Side;
  transferTick: number;
  unitIndex: number;
  unitId: string;
  offset: TimingOffset;
  holdQueuedTick: number;
  holdEffectiveTick: number;
  releaseQueuedTick: number;
  releaseEffectiveTick: number;
  holdAccepted: boolean;
  releaseAccepted: boolean;
  auditOk: boolean;
  discrepancies: AuditDiscrepancy[];
  transferOccurredAtT: boolean;
  nextReviewMembershipUpdated: boolean;
  nextTransferSource: number | null;
  reportChangedVsBaseline: boolean;
  maxMovementDeltaMeters: number;
}

export function runDisruptionTrial(
  boardId: AuditBoardId,
  seed: number,
  seat: Side,
  event: DerivedTransferEvent,
  offset: TimingOffset,
): DisruptionTrialResult {
  const T = event.tick;
  // Queueing at tick k takes effect at tick k + 1.
  const holdEffectiveTick = T + offset;
  const holdQueuedTick = holdEffectiveTick - 1;
  const releaseEffectiveTick = T + 20;
  const releaseQueuedTick = releaseEffectiveTick - 1;
  const endTick = T + 120;

  // Baseline companion for movement & report comparison.
  const baseW = createCommandWorld(boardId, seed);
  const modW = createCommandWorld(boardId, seed);
  const frames: ChainAuditFrame[] = [];

  let holdAccepted = false;
  let releaseAccepted = false;
  let reportChangedVsBaseline = false;
  let maxMovementDeltaMeters = 0;
  let transferOccurredAtT = false;
  let nextReviewMembershipUpdated = false;
  let nextTransferSource: number | null = null;

  while (modW.tick < endTick && modW.winnerArmyId === -1) {
    if (modW.tick === holdQueuedTick) {
      holdAccepted = modW.mission!.queue(modW, event.unitIndex, 'hold');
    }
    if (modW.tick === releaseQueuedTick) {
      releaseAccepted = modW.mission!.queue(modW, event.unitIndex, 'release');
    }

    const held = heldBefore(modW, seat);
    modW.step();
    if (baseW.winnerArmyId === -1) baseW.step();

    const isReview = modW.tick % 100 === 20;
    const inWindow = modW.tick >= 20 && modW.tick >= T - 5 && modW.tick <= T + 25;
    if (isReview || inWindow) {
      const f = captureFrame(modW, seat, isReview);
      f.heldBefore = held;
      frames.push(f);

      if (modW.tick === T) {
        transferOccurredAtT = f.transfers.some((tr) => tr.unit === event.unitIndex);
      }

      if (isReview && modW.tick === T + 100) {
        nextTransferSource = f.transfers.find((t) => t.unit === event.unitIndex)?.from ?? null;
        const u = f.units.find((x) => x.index === event.unitIndex);
        if (
          u &&
          !u.locked &&
          u.aliveCount > 0 &&
          !u.routing &&
          (u.rallyPhase === null || u.rallyPhase === 'none')
        ) {
          const inCmd = f.commanders.some((c) => c.members.includes(event.unitIndex));
          nextReviewMembershipUpdated = inCmd && !f.unavailable.includes(event.unitIndex);
        }
      }

      if (isReview && baseW.tick === modW.tick) {
        const baseRep = baseW.mission!.current.generalDecision!.sides[seat].chain!.report;
        const modRep = modW.mission!.current.generalDecision!.sides[seat].chain!.report;
        if (JSON.stringify(baseRep ?? null) !== JSON.stringify(modRep ?? null)) {
          reportChangedVsBaseline = true;
        }
      }
    }

    if (modW.tick >= T - 2 && baseW.tick === modW.tick) {
      const mf = modW.formations[event.unitIndex];
      const bf = baseW.formations[event.unitIndex];
      if (mf && bf) {
        const d = Math.hypot(mf.centroidX - bf.centroidX, mf.centroidZ - bf.centroidZ);
        if (d > maxMovementDeltaMeters) maxMovementDeltaMeters = d;
      }
    }
  }

  const audit = auditChainTrace(frames);
  return {
    boardId,
    seed,
    seat,
    transferTick: T,
    unitIndex: event.unitIndex,
    unitId: event.unitId,
    offset,
    holdQueuedTick,
    holdEffectiveTick,
    releaseQueuedTick,
    releaseEffectiveTick,
    holdAccepted,
    releaseAccepted,
    auditOk: audit.ok,
    discrepancies: audit.discrepancies,
    transferOccurredAtT,
    nextReviewMembershipUpdated,
    nextTransferSource,
    reportChangedVsBaseline,
    maxMovementDeltaMeters: Math.round(maxMovementDeltaMeters * 1000) / 1000,
  };
}

export interface CheckpointRestoreControl {
  boardId: AuditBoardId;
  seed: number;
  transferTick: number;
  beforeTick: number;
  afterTick: number;
  targetTick: number;
  noChangeReplayIdentical: boolean;
  beforeRestoreIdentical: boolean;
  afterRestoreIdentical: boolean;
}

export function runNoChangeAndCheckpointControls(
  boardId: AuditBoardId,
  seed: number,
  transferTick: number,
): CheckpointRestoreControl {
  const beforeTick = Math.max(10, transferTick - 10);
  const afterTick = transferTick + 10;
  const targetTick = transferTick + 120;

  const w1 = createCommandWorld(boardId, seed);
  let snapBefore = null as ReturnType<BattleSimulation['captureSnapshot']> | null;
  let snapAfter = null as ReturnType<BattleSimulation['captureSnapshot']> | null;

  while (w1.tick < targetTick && w1.winnerArmyId === -1) {
    w1.step();
    if (w1.tick === beforeTick) snapBefore = w1.captureSnapshot();
    if (w1.tick === afterTick) snapAfter = w1.captureSnapshot();
  }
  const refDigest = w1.getStateDigest();

  // 1. No-change replay from scratch
  const w2 = createCommandWorld(boardId, seed);
  while (w2.tick < targetTick && w2.winnerArmyId === -1) w2.step();
  const noChangeReplayIdentical = w2.getStateDigest() === refDigest;

  // 2. Restore from checkpoint BEFORE transfer
  assert(snapBefore !== null, 'Missing before-transfer checkpoint');
  const wBefore = createCommandWorld(boardId, seed);
  wBefore.resumeMission(snapBefore);
  while (wBefore.tick < targetTick && wBefore.winnerArmyId === -1) wBefore.step();
  const beforeRestoreIdentical = wBefore.getStateDigest() === refDigest;

  // 3. Restore from checkpoint AFTER transfer
  assert(snapAfter !== null, 'Missing after-transfer checkpoint');
  const wAfter = createCommandWorld(boardId, seed);
  wAfter.resumeMission(snapAfter);
  while (wAfter.tick < targetTick && wAfter.winnerArmyId === -1) wAfter.step();
  const afterRestoreIdentical = wAfter.getStateDigest() === refDigest;

  return {
    boardId,
    seed,
    transferTick,
    beforeTick,
    afterTick,
    targetTick,
    noChangeReplayIdentical,
    beforeRestoreIdentical,
    afterRestoreIdentical,
  };
}

export interface BrokenTraceControlResult {
  name: string;
  expectedCode: AuditDiscrepancyCode;
  caught: boolean;
  foundCodes: AuditDiscrepancyCode[];
}

export function runBrokenTraceControls(cleanFrames: readonly ChainAuditFrame[]): BrokenTraceControlResult[] {
  assert(cleanFrames.length >= 2, 'Need at least 2 clean frames for broken trace controls');
  const cloneFrames = () => structuredClone(cleanFrames) as ChainAuditFrame[];
  const results: BrokenTraceControlResult[] = [];

  const testCorruption = (
    name: string,
    expectedCode: AuditDiscrepancyCode,
    mutator: (fs: ChainAuditFrame[]) => void,
  ) => {
    const fs = cloneFrames();
    mutator(fs);
    const res = auditChainTrace(fs);
    const foundCodes = res.discrepancies.map((d) => d.code);
    results.push({
      name,
      expectedCode,
      caught: !res.ok && foundCodes.includes(expectedCode),
      foundCodes,
    });
  };

  // Control 1: Stale issuer overrides a locked unit
  testCorruption('stale-issuer-overrides-lock', 'STALE_ISSUER_OVERRIDES_LOCK', (fs) => {
    const f = fs[0];
    const u = f.units.find((x) => x.side === f.seat)!;
    u.locked = true;
    u.lockDirective = 'hold';
    f.acceptedOrders.push({
      groupIndex: u.index,
      groupId: u.id,
      task: 'secure',
      post: 0,
      issuerSlot: 0,
    });
  });

  // Control 2: Transfer destination mismatch
  testCorruption('transfer-destination-mismatch', 'TRANSFER_DESTINATION_MISMATCH', (fs) => {
    const f = fs[1];
    const cmd = f.commanders.find((c) => c.members.length > 0)!;
    const unitIdx = cmd.members[0];
    const wrongDest = cmd.slot === 0 ? 1 : 0;
    f.transfers.push({ unit: unitIdx, from: cmd.slot, to: wrongDest });
  });

  // Control 3: Locked unit remains inside commander slot at review
  testCorruption('locked-unit-kept-in-commander', 'LOCKED_UNIT_NOT_REMOVED_AT_NEXT_REVIEW', (fs) => {
    const f = fs[1];
    const cmd = f.commanders.find((c) => c.members.length > 0)!;
    const u = f.units.find((x) => x.index === cmd.members[0])!;
    u.locked = true;
    u.lockDirective = 'hold';
  });

  // Control 4: Duplicate membership across two commander slots
  testCorruption('duplicate-membership-across-slots', 'DUPLICATE_UNIT_ASSIGNMENT', (fs) => {
    const f = fs[1];
    const cmd = f.commanders.find((c) => c.members.length > 0)!;
    const unitIdx = cmd.members[0];
    const other = f.commanders.find((c) => c.slot !== cmd.slot);
    if (other) other.members.push(unitIdx);
    else f.commanders.push({ slot: cmd.slot + 1, duty: 'continue', tactic: 'continue', members: [unitIdx] });
  });

  return results;
}

export interface AuditStudyReport {
  seeds: readonly number[];
  boards: readonly AuditBoardId[];
  baselines: BaselineScanResult[];
  disruptions: DisruptionTrialResult[];
  checkpointControl: CheckpointRestoreControl;
  brokenControls: BrokenTraceControlResult[];
  firstDiscrepancy: {
    source: string;
    discrepancy: AuditDiscrepancy;
  } | null;
}

export function runFullAuditStudy(
  seeds: readonly number[] = DEV_SEEDS,
  boards: readonly AuditBoardId[] = AUDIT_BOARDS,
): AuditStudyReport {
  const baselines: BaselineScanResult[] = [];
  const disruptions: DisruptionTrialResult[] = [];
  let sampleCleanFrames: ChainAuditFrame[] = [];
  let checkpointEvent: { boardId: AuditBoardId; seed: number; tick: number } | null = null;
  let firstDiscrepancy: { source: string; discrepancy: AuditDiscrepancy } | null = null;

  for (const boardId of boards) {
    for (const seed of seeds) {
      for (const seat of [0, 1] as const) {
        const { scan, frames } = scanBaseline(boardId, seed, seat);
        baselines.push(scan);
        if (sampleCleanFrames.length === 0 && frames.length >= 2) {
          sampleCleanFrames = frames;
        }
        if (!scan.baselineAuditOk && firstDiscrepancy === null && scan.baselineDiscrepancies[0]) {
          firstDiscrepancy = {
            source: `baseline:${boardId}:${seed}:seat${seat}`,
            discrepancy: scan.baselineDiscrepancies[0],
          };
        }

        if (scan.firstTransfer) {
          if (checkpointEvent === null && scan.firstTransfer.tick >= 120) {
            checkpointEvent = { boardId, seed, tick: scan.firstTransfer.tick };
          }
          for (const offset of [-1, 0, 1] as const) {
            const trial = runDisruptionTrial(boardId, seed, seat, scan.firstTransfer, offset);
            disruptions.push(trial);
            if (!trial.auditOk && firstDiscrepancy === null && trial.discrepancies[0]) {
              firstDiscrepancy = {
                source: `disruption:${boardId}:${seed}:seat${seat}:offset${offset}`,
                discrepancy: trial.discrepancies[0],
              };
            }
          }
        }
      }
    }
  }

  const cpTarget = checkpointEvent ?? {
    boardId: 'neon_salt_plain_standard' as AuditBoardId,
    seed: seeds[0] ?? 16200000,
    tick: 1120,
  };
  const checkpointControl = runNoChangeAndCheckpointControls(cpTarget.boardId, cpTarget.seed, cpTarget.tick);
  const brokenControls = runBrokenTraceControls(sampleCleanFrames);

  return {
    seeds,
    boards,
    baselines,
    disruptions,
    checkpointControl,
    brokenControls,
    firstDiscrepancy,
  };
}
