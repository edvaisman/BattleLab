/** Development probe and full boundary audit for the actual inputs to the recurrent policy. */
import assert from 'node:assert/strict';
import { runFullObservationAudit } from './audit.js';

const seed = Number(process.argv[2] ?? 15000000);
const summary = runFullObservationAudit(seed);

for (const r of summary.reportLifecycle) {
  assert.equal(r.cleanMatchesInTransit, true, `in-transit report leaked on ${r.boardId} side ${r.side}`);
  assert.equal(
    r.deliveredChangesFeatures,
    true,
    `delivered report did not change features on ${r.boardId} side ${r.side}`,
  );
  assert.equal(
    r.deliveredChangesLogits,
    true,
    `delivered report did not change logits on ${r.boardId} side ${r.side}`,
  );
  assert.equal(
    r.deliveredChangesMemory,
    true,
    `delivered report did not change memory on ${r.boardId} side ${r.side}`,
  );
  assert.equal(
    r.expiredMatchesCleanAtBoundary,
    true,
    `expired report leaked at boundary on ${r.boardId} side ${r.side}`,
  );
  assert.equal(
    r.almostExpiredStillDelivered,
    true,
    `age-119 report dropped early on ${r.boardId} side ${r.side}`,
  );
}

for (const d of summary.dispatchStaleness) {
  assert(d.atLimitChangesFeatures, 'A dispatch of age 180 must remain visible');
  assert.equal(d.inTransitMatchesClean, true, `in-transit dispatch leaked on ${d.boardId} side ${d.side}`);
  assert.equal(
    d.deliveredChangesFeatures,
    true,
    `delivered dispatch did not change features on ${d.boardId} side ${d.side}`,
  );
  assert.equal(d.expiredMatchesClean, true, `expired dispatch leaked on ${d.boardId} side ${d.side}`);
  assert.equal(
    d.staleAfterLockMatchesLockedClean,
    true,
    `locked-source dispatch leaked on ${d.boardId} side ${d.side}`,
  );
  assert.equal(
    d.staleAfterReassignmentMatchesClean,
    true,
    `reassigned-source dispatch leaked on ${d.boardId} side ${d.side}`,
  );
  assert.equal(
    d.otherSideDispatchMatchesClean,
    true,
    `other-side dispatch leaked on ${d.boardId} side ${d.side}`,
  );
}

for (const h of summary.hiddenEnemyMovement) {
  assert.equal(h.policyInvariant, true, `hidden enemy movement leaked on ${h.boardId} side ${h.side}`);
  assert.equal(
    h.leakyObserverCaughtLeak,
    true,
    `leaky observer control failed on ${h.boardId} side ${h.side}`,
  );
}

for (const rr of summary.recoveryAndReplay) {
  assert(rr.choiceTick > rr.checkpointTick);
  assert(rr.rewindIdentical);
  assert(rr.firstAfterLock.planRowCount > 1);
  assert.equal(
    rr.duplicateControlIdentical,
    true,
    `duplicate control diverged on ${rr.boardId} side ${rr.side}`,
  );
  assert.equal(
    rr.checkpointRecoveryIdentical,
    true,
    `checkpoint recovery diverged on ${rr.boardId} side ${rr.side}`,
  );
  assert.equal(rr.portableReplayIdentical, true, `portable replay diverged on ${rr.boardId} side ${rr.side}`);
  assert.equal(
    rr.postRecoveryHiddenMoveInvariant,
    true,
    `post-recovery hidden enemy move leaked on ${rr.boardId} side ${rr.side}`,
  );
  assert.equal(
    rr.finalStateDigestMatch,
    true,
    `final state digest diverged on ${rr.boardId} side ${rr.side}`,
  );
}

console.log(JSON.stringify(summary, null, 2));
