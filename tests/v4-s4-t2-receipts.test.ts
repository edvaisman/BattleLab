/**
 * V4 Build IV (#163) · Team 2 — Shared Integration & Receipt Fixes.
 *
 * Seed partition: 106,000,000–106,999,999 (dev: 106000000–106849999).
 * Covers every reproducible defect from #162#issuecomment-8000040164:
 *   1. Idempotent inputId handling, conflict rejection, fresh auto ID allocation,
 *      and save + restore + retry idempotency.
 *   2. Pending-order-aware skipIfNoOp and accurate same-tick dual-transition receipts.
 *   3. Lossless session save/restore retaining pending QUEUED receipts,
 *      strict parsePortableBundle() validation, and controlled-army vs
 *      explicit offline-referee boundary enforcement.
 *   4. Bit-exact V3 preservation (contestedRidge) and zero process.env flags.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  contestedRidge,
  convoyLive150,
  parseScenarioJson,
  serializeScenario,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  V4_S3_CONTRACT_VERSION,
  V4S3SessionAdapter,
  auditSingleAuthority,
  createV4S3Adapter,
  digestState,
  formationAuthorityOwner,
} from '@battlelab/simulation-core';

const WAGON_3_ID = 'side0_wagon_3';

function freshConvoy150(seed: number) {
  const s = convoyLive150(seed);
  const parsed = parseScenarioJson(serializeScenario(s)).value!;
  return new BattleSimulation(parsed, false);
}

function firstEnemyFormationId(sim: BattleSimulation, friendlyArmy = 0): string {
  const f = sim.formations.find((x) => x.armyId !== friendlyArmy);
  if (!f) throw new Error('Expected an opposing formation in scenario');
  return f.id;
}

describe('V4 Build IV Team 2 · Idempotency & Fresh ID Allocation (106M)', () => {
  it('retransmitting hold with same inputId returns original receipt without duplicating orders', () => {
    const sim = freshConvoy150(106000001);
    const ad = createV4S3Adapter(sim);

    const r1 = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'in-1' });
    const r1Retry = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'in-1' });

    expect(r1Retry).toBe(r1);
    expect(r1.status).toBe('QUEUED');
    expect(sim.mission!.spec.orders.length).toBe(1);
    expect(ad.getInputs().filter((i) => i.inputId === 'in-1').length).toBe(1);
    expect(ad.getReceipts().filter((r) => r.inputId === 'in-1').length).toBe(1);

    ad.step(1);
    expect(r1.status).toBe('DELIVERED');
    expect(r1.deliveredTick).toBe(1);

    // Retry again after delivery: still returns the original DELIVERED receipt
    const r1After = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'in-1' });
    expect(r1After).toBe(r1);
    expect(r1After.status).toBe('DELIVERED');
    expect(sim.mission!.spec.orders.length).toBe(1);
    expect(ad.getReceipts().filter((r) => r.inputId === 'in-1').length).toBe(1);
    expect(ad.audit().ok).toBe(true);
  });

  it('reusing inputId for a changed request is refused without mutating state or clearing hold', () => {
    const sim = freshConvoy150(106000002);
    const ad = createV4S3Adapter(sim);
    const idx = sim.formations.findIndex((f) => f.id === WAGON_3_ID);

    const rHold = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'in-1' });
    expect(rHold.status).toBe('QUEUED');
    ad.step(1);
    expect(rHold.status).toBe('DELIVERED');
    expect(sim.mission!.current.groups[idx].lock).toBe('hold');

    const ordersBefore = sim.mission!.spec.orders.length;
    const conflict = ad.releaseToPolicy(WAGON_3_ID, { inputId: 'in-1' });
    expect(conflict.status).toBe('REJECTED');
    expect(conflict.reasonCode).toBe('INPUT_ID_CONFLICT');
    expect(conflict.deliveredTick).toBeNull();

    // State untouched: hold is still active and no order was queued
    expect(sim.mission!.current.groups[idx].lock).toBe('hold');
    expect(sim.mission!.spec.orders.length).toBe(ordersBefore);
    // Original 'in-1' receipt and input remain intact
    expect(ad.getInputs().filter((i) => i.inputId === 'in-1').length).toBe(1);
    expect(ad.getReceipts().filter((r) => r.inputId === 'in-1').length).toBe(1);
    expect(ad.getReceipts().find((r) => r.inputId === 'in-1')?.order).toBe('hold');

    // Note mismatch and formation mismatch also refused
    const noteConflict = ad.submitDirective(WAGON_3_ID, 'hold', {
      inputId: 'in-1',
      note: 'changed note',
    });
    expect(noteConflict.status).toBe('REJECTED');
    expect(noteConflict.reasonCode).toBe('INPUT_ID_CONFLICT');

    const otherFriendly = sim.formations.find((f) => f.armyId === 0 && f.id !== WAGON_3_ID)!.id;
    const formConflict = ad.submitDirective(otherFriendly, 'hold', { inputId: 'in-1' });
    expect(formConflict.status).toBe('REJECTED');
    expect(formConflict.reasonCode).toBe('INPUT_ID_CONFLICT');

    // Stepping does not clear the hold
    ad.step(1);
    expect(sim.mission!.current.groups[idx].lock).toBe('hold');
    expect(ad.audit().ok).toBe(true);
  });

  it('automatically numbered subsequent orders allocate fresh non-colliding IDs', () => {
    const sim = freshConvoy150(106000003);
    const ad = createV4S3Adapter(sim);

    const r1 = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'in-1' });
    const r2 = ad.submitDirective(WAGON_3_ID, 'cross-east');
    const r3 = ad.submitDirective(WAGON_3_ID, 'cross-west', { inputId: 'in-5' });
    const r4 = ad.submitDirective(WAGON_3_ID, 'hold');

    const ids = [r1.inputId, r2.inputId, r3.inputId, r4.inputId];
    expect(new Set(ids).size).toBe(4);
    expect(r2.inputId).not.toBe('in-1');
    expect(r4.inputId).not.toBe('in-1');
    expect(r4.inputId).not.toBe('in-5');
    expect(r4.inputId).toBe('in-6');
  });

  it('save + restore + retry preserves idempotency for both delivered and pending orders', () => {
    const sim = freshConvoy150(106000004);
    const ad = createV4S3Adapter(sim);
    const idx = sim.formations.findIndex((f) => f.id === WAGON_3_ID);

    // Step to tick 1 so resumeMission accepts the snapshot (requires tick > 0)
    const rDelivered = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'in-1' });
    ad.step(1);
    expect(rDelivered.status).toBe('DELIVERED');

    // Queue a second order that is still PENDING at tick 1
    const rPending = ad.submitDirective(WAGON_3_ID, 'cross-east', { inputId: 'in-2' });
    expect(rPending.status).toBe('QUEUED');

    const saved = ad.captureSessionSnapshot();
    const { sim: sim2, adapter: ad2 } = V4S3SessionAdapter.restoreFromSession(saved, 'retry-verify');

    // Retry delivered 'in-1': returns original DELIVERED receipt
    const retry1 = ad2.submitDirective(WAGON_3_ID, 'hold', { inputId: 'in-1' });
    expect(retry1.status).toBe('DELIVERED');
    expect(retry1.deliveredTick).toBe(1);
    expect(ad2.getReceipts().filter((r) => r.inputId === 'in-1').length).toBe(1);

    // Conflict on 'in-1' refused without mutating state
    const badRetry = ad2.releaseToPolicy(WAGON_3_ID, { inputId: 'in-1' });
    expect(badRetry.status).toBe('REJECTED');
    expect(badRetry.reasonCode).toBe('INPUT_ID_CONFLICT');
    expect(sim2.mission!.current.groups[idx].lock).toBe('hold');

    // Retry pending 'in-2': returns original QUEUED receipt (no duplicate order)
    const retry2 = ad2.submitDirective(WAGON_3_ID, 'cross-east', { inputId: 'in-2' });
    expect(retry2.status).toBe('QUEUED');
    expect(sim2.mission!.spec.orders.length).toBe(2);

    // Auto ID allocates fresh ID >= in-3
    const r3 = ad2.submitDirective(WAGON_3_ID, 'cross-west');
    expect(r3.inputId).not.toBe('in-1');
    expect(r3.inputId).not.toBe('in-2');
    expect(r3.inputId).toBe('in-3');

    // Advance restored sim: pending 'in-2' receipt transitions to DELIVERED
    ad2.step(1);
    const delivered2 = ad2.getReceipts().find((r) => r.inputId === 'in-2')!;
    expect(delivered2.status).toBe('DELIVERED');
    expect(delivered2.deliveredTick).toBe(2);
    expect(ad2.audit().ok).toBe(true);
  });
});

describe('V4 Build IV Team 2 · Pending Orders & skipIfNoOp (106M)', () => {
  it('hold then releaseToPolicy(skipIfNoOp: true) accounts for pending hold and explains both same-tick transitions', () => {
    const sim = freshConvoy150(106000005);
    const ad = createV4S3Adapter(sim);
    const idx = sim.formations.findIndex((f) => f.id === WAGON_3_ID);

    const rHold = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'tx-hold' });
    expect(rHold.status).toBe('QUEUED');
    expect(rHold.effectiveTick).toBe(1);

    // Before stepping, g.lock is still null, but 'hold' is pending in the queue!
    expect(sim.mission!.current.groups[idx].lock).toBeNull();
    const rRelease = ad.releaseToPolicy(WAGON_3_ID, {
      inputId: 'tx-release',
      skipIfNoOp: true,
    });
    expect(rRelease.status).toBe('QUEUED');
    expect(rRelease.reasonCode).toBe('ACCEPTED_TO_QUEUE');
    expect(rRelease.effectiveTick).toBe(1);
    expect(sim.mission!.spec.orders.length).toBe(2);

    ad.step(1);

    // No human lock left behind
    expect(sim.mission!.current.groups[idx].lock).toBeNull();
    const finalAuth = formationAuthorityOwner(sim, idx)!.owner;
    expect(['policy', 'commander']).toContain(finalAuth);

    // Both receipts delivered AND explain both transitions within the same tick
    expect(rHold.status).toBe('DELIVERED');
    expect(rHold.deliveredTick).toBe(1);
    expect(rHold.authorityBefore).toBe('policy');
    expect(rHold.authorityAfter).toBe('human');
    expect(rHold.message).toContain('policy -> human');

    expect(rRelease.status).toBe('DELIVERED');
    expect(rRelease.deliveredTick).toBe(1);
    expect(rRelease.authorityBefore).toBe('human');
    expect(rRelease.authorityAfter).toBe(finalAuth);
    expect(rRelease.message).toContain(`human -> ${finalAuth}`);

    const authEvents = ad
      .getEvents()
      .filter((e) => e.kind === 'AUTHORITY_CHANGE' && e.formationId === WAGON_3_ID);
    expect(authEvents.length).toBeGreaterThanOrEqual(2);
    expect(authEvents.some((e) => e.message.includes('policy -> human'))).toBe(true);
    expect(authEvents.some((e) => e.message.includes(`human -> ${finalAuth}`))).toBe(true);
    expect(ad.audit().ok).toBe(true);
  });

  it('skipIfNoOp detects redundant pending directives and redundant pending releases', () => {
    const sim = freshConvoy150(106000006);
    const ad = createV4S3Adapter(sim);

    const r1 = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'p-1' });
    expect(r1.status).toBe('QUEUED');

    const dupHold = ad.submitDirective(WAGON_3_ID, 'hold', {
      inputId: 'p-2',
      skipIfNoOp: true,
    });
    expect(dupHold.status).toBe('NO_OP');
    expect(dupHold.reasonCode).toBe('ALREADY_LOCKED_TO_DIRECTIVE');

    const rel = ad.releaseToPolicy(WAGON_3_ID, {
      inputId: 'p-3',
      skipIfNoOp: true,
    });
    expect(rel.status).toBe('QUEUED');

    const dupRel = ad.releaseToPolicy(WAGON_3_ID, {
      inputId: 'p-4',
      skipIfNoOp: true,
    });
    expect(dupRel.status).toBe('NO_OP');
    expect(dupRel.reasonCode).toBe('ALREADY_UNDER_POLICY');
    expect(sim.mission!.spec.orders.length).toBe(2);
  });
});

describe('V4 Build IV Team 2 · Strict Portable Bundle, Session Restore & Army Binding (106M)', () => {
  it('parsePortableBundle strictly rejects incomplete and invalid bundles and accepts valid ones', () => {
    const sim = freshConvoy150(106000007);
    const ad = createV4S3Adapter(sim);
    ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'b-1' });
    ad.step(1);

    const validJson = ad.toPortableJson();
    const parsed = V4S3SessionAdapter.parsePortableBundle(validJson);
    expect(parsed.contractVersion).toBe(V4_S3_CONTRACT_VERSION);
    expect(parsed.seed).toBe(106000007);
    expect(parsed.tick).toBe(1);

    // Exact repro from #8000040164: only contractVersion and tick: -1
    expect(() =>
      V4S3SessionAdapter.parsePortableBundle(
        JSON.stringify({ contractVersion: V4_S3_CONTRACT_VERSION, tick: -1 }),
      ),
    ).toThrow();

    // Non-object roots
    expect(() => V4S3SessionAdapter.parsePortableBundle('[]')).toThrow();
    expect(() => V4S3SessionAdapter.parsePortableBundle('null')).toThrow();

    // Wrong contractVersion
    const wrongVer = { ...parsed, contractVersion: 'wrong-v0' };
    expect(() => V4S3SessionAdapter.parsePortableBundle(JSON.stringify(wrongVer))).toThrow();

    // Negative seed or missing digest
    expect(() =>
      V4S3SessionAdapter.parsePortableBundle(JSON.stringify({ ...parsed, seed: -5 })),
    ).toThrow();
    expect(() =>
      V4S3SessionAdapter.parsePortableBundle(JSON.stringify({ ...parsed, snapshotDigest: '' })),
    ).toThrow();

    // Corrupted scenarioJson
    expect(() =>
      V4S3SessionAdapter.parsePortableBundle(
        JSON.stringify({ ...parsed, scenarioJson: '{"broken":true}' }),
      ),
    ).toThrow();

    // Invalid receipt status
    const badReceipt = {
      ...parsed,
      receipts: [{ ...parsed.receipts[0], status: 'BOGUS' }],
    };
    expect(() => V4S3SessionAdapter.parsePortableBundle(JSON.stringify(badReceipt))).toThrow();

    // Missing authorityAudit
    const { authorityAudit: _drop, ...noAudit } = parsed;
    expect(() => V4S3SessionAdapter.parsePortableBundle(JSON.stringify(noAudit))).toThrow();
  });

  it('binds live orders to controlledArmyId and reserves both seats for explicit offlineRefereeMode', () => {
    const sim = freshConvoy150(106000008);
    const enemyId = firstEnemyFormationId(sim, 0);

    // Live player adapter bound to army 0
    const live = V4S3SessionAdapter.forControlledArmy(sim, 0);
    const enemyAttempt = live.submitDirective(enemyId, 'hold', { inputId: 'enemy-1' });
    expect(enemyAttempt.status).toBe('REJECTED');
    expect(enemyAttempt.reasonCode).toBe('ARMY_NOT_CONTROLLED');
    expect(sim.mission!.spec.orders.length).toBe(0);

    const friendlyAttempt = live.submitDirective(WAGON_3_ID, 'hold', { inputId: 'friendly-1' });
    expect(friendlyAttempt.status).toBe('QUEUED');
    live.step(1);

    // Save/restore preserves controlled army binding
    const snap = live.captureSessionSnapshot();
    const restored = V4S3SessionAdapter.restoreFromSession(snap, 'army-bound');
    expect(restored.adapter.getControlledArmyId()).toBe(0);
    expect(restored.adapter.isOfflineRefereeMode()).toBe(false);
    const enemyAfterRestore = restored.adapter.submitDirective(enemyId, 'hold', {
      inputId: 'enemy-2',
    });
    expect(enemyAfterRestore.status).toBe('REJECTED');
    expect(enemyAfterRestore.reasonCode).toBe('ARMY_NOT_CONTROLLED');

    // Explicit offline referee mode can order both seats
    const refSim = freshConvoy150(106000009);
    const refEnemyId = firstEnemyFormationId(refSim, 0);
    const ref = V4S3SessionAdapter.forOfflineReferee(refSim);
    expect(ref.isOfflineRefereeMode()).toBe(true);
    expect(ref.submitDirective(WAGON_3_ID, 'hold', { inputId: 'ref-0' }).status).toBe('QUEUED');
    expect(ref.submitDirective(refEnemyId, 'hold', { inputId: 'ref-1' }).status).toBe('QUEUED');
    ref.step(1);
    expect(ref.getReceipts().find((r) => r.inputId === 'ref-0')?.status).toBe('DELIVERED');
    expect(ref.getReceipts().find((r) => r.inputId === 'ref-1')?.status).toBe('DELIVERED');
    expect(ref.audit().ok).toBe(true);
  });
});

describe('V4 Build IV Team 2 · V3 Preservation & Hygiene (106M)', () => {
  it('preserves bit-exact V3 contestedRidge digest and introduces zero process.env flags', () => {
    const a = parseScenarioJson(serializeScenario(contestedRidge(106000010))).value!;
    const b = parseScenarioJson(serializeScenario(contestedRidge(106000010))).value!;
    const baseline = new BattleSimulation(a, false);
    const withAdapter = new BattleSimulation(b, false);
    const ad = createV4S3Adapter(withAdapter);

    for (let t = 0; t < 120; t++) {
      baseline.step();
      ad.step(1);
    }

    expect(withAdapter.getStateDigest()).toBe(baseline.getStateDigest());
    expect(auditSingleAuthority(baseline).ok).toBe(true);
    expect(ad.audit().ok).toBe(true);
    expect(digestState(withAdapter.captureSnapshot())).toBe(digestState(baseline.captureSnapshot()));

    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'packages/simulation-core/src/v4/s3/contract.ts'),
      'utf8',
    );
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(codeOnly).not.toContain('process.env');
  });
});
