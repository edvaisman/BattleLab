import { setImmediate } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUDIT_BOARDS,
  auditDispatchStaleness,
  auditHiddenEnemyMovement,
  auditRecoveryAndReplayBoundaries,
  auditReportLifecycle,
  getWeightsSha256,
} from '../tools/neon-neural-observations/audit.js';

describe('PR #103 neural policy observation boundary audit', () => {
  // These are synchronous engine runs. Give the Vitest worker an event-loop
  // turn to flush pending IPC between the independent board/seat probes.
  afterEach(async () => {
    await setImmediate();
  });
  it('pins the exact frozen weights SHA-256 hash', () => {
    expect(getWeightsSha256()).toBe('52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90');
  });

  for (const board of AUDIT_BOARDS) {
    for (const side of [0, 1] as const) {
      it(`enforces report delivery and exact expiry boundary on ${board.id} (side ${side})`, () => {
        const res = auditReportLifecycle(board.id, side, 15000000);
        expect(res.cleanMatchesInTransit).toBe(true);
        expect(res.deliveredChangesFeatures).toBe(true);
        expect(res.deliveredChangesLogits).toBe(true);
        expect(res.deliveredChangesMemory).toBe(true);
        expect(res.expiredMatchesCleanAtBoundary).toBe(true);
        expect(res.almostExpiredStillDelivered).toBe(true);
      });

      it(`filters in-transit, expired, locked, reassigned, and cross-side dispatches on ${board.id} (side ${side})`, () => {
        const res = auditDispatchStaleness(board.id, side, 15000000);
        expect(res.inTransitMatchesClean).toBe(true);
        expect(res.deliveredChangesFeatures).toBe(true);
        expect(res.atLimitChangesFeatures).toBe(true);
        expect(res.expiredMatchesClean).toBe(true);
        expect(res.staleAfterLockMatchesLockedClean).toBe(true);
        expect(res.staleAfterReassignmentMatchesClean).toBe(true);
        expect(res.otherSideDispatchMatchesClean).toBe(true);
      });

      it(`is invariant to hidden enemy movement and catches an intentionally leaky observer on ${board.id} (side ${side})`, () => {
        const res = auditHiddenEnemyMovement(board.id, side, 15000000);
        expect(res.policyInvariant).toBe(true);
        expect(res.leakyObserverCaughtLeak).toBe(true);
      });

      it(`preserves observation boundaries across duplicate, checkpoint recovery, and portable replay on ${board.id} (side ${side})`, () => {
        const res = auditRecoveryAndReplayBoundaries(board.id, side, 15000000);
        expect(res.reviewCount).toBeGreaterThan(1);
        expect(res.choiceTick).toBeGreaterThan(res.checkpointTick);
        expect(res.firstAfterLock.planRowCount).toBeGreaterThan(1);
        expect(res.postRecoveryHiddenMoveTick).toBe(20);
        expect(res.hidden.minFriendlyDistance).toBeGreaterThan(70);
        expect(res.rewindIdentical).toBe(true);
        expect(res.duplicateControlIdentical).toBe(true);
        expect(res.checkpointRecoveryIdentical).toBe(true);
        expect(res.portableReplayIdentical).toBe(true);
        expect(res.postRecoveryHiddenMoveInvariant).toBe(true);
        expect(res.finalStateDigestMatch).toBe(true);
      }, 120_000);
    }
  }
});
