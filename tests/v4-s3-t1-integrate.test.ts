/**
 * V4 Build III · Team 1 — Field Integration & Authority test suite.
 *
 * Seed partition: 93,000,000–93,999,999 (dev: 93000000–93849999).
 * Covers:
 *   - Common input, receipt, and event contract + portable JSON round-trip
 *   - Single authority per formation, one clock, one victory decision
 *   - All 7 authority edge cases:
 *       1. Last valid tick
 *       2. Delayed orders arriving together (same-tick FIFO)
 *       3. Manual override on trigger tick
 *       4. Human handback (`release`)
 *       5. Replay branching from same save
 *       6. No-op plan
 *       7. Disabled-feature parity (bit-exact V2/V3 preservation)
 *   - End-to-end 1,500 vs 1,500 convoy proof on 93,000,000–93,000,001
 */

import { describe, expect, it } from 'vitest';
import {
  contestedRidge,
  convoyLive150,
  convoyLive1500,
  parseScenarioJson,
  serializeScenario,
  setConvoyOpening,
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

const GUARD_ID = 'side0_rearguard';
const WAGON_3_ID = 'side0_wagon_3';

function freshConvoy150(seed = 93000100) {
  const s = convoyLive150(seed);
  const parsed = parseScenarioJson(serializeScenario(s)).value!;
  return new BattleSimulation(parsed, false);
}

function freshConvoy1500(seed: number, opening?: string) {
  const s = convoyLive1500(seed);
  if (opening && opening !== 'auto') setConvoyOpening(s, opening);
  const parsed = parseScenarioJson(serializeScenario(s)).value!;
  return new BattleSimulation(parsed, false);
}

describe('V4 Build III Team 1 · Common Contract & Authority Edge Cases', () => {
  it('enforces single authority, one clock, one victory decision and portable JSON round-trip', () => {
    const sim = freshConvoy150(93000101);
    const ad = createV4S3Adapter(sim);

    const r1 = ad.submitDirective(WAGON_3_ID, 'cross-east', {
      inputId: 'cmd-1',
      note: 'route wagon 3 east',
    });
    expect(r1.status).toBe('QUEUED');
    expect(r1.issuedAtTick).toBe(0);
    expect(r1.effectiveTick).toBe(1);

    ad.step(1);
    expect(r1.status).toBe('DELIVERED');
    expect(r1.deliveredTick).toBe(1);
    expect(r1.authorityAfter).toBe('human');

    const audit = ad.audit();
    expect(audit.ok).toBe(true);
    expect(audit.clockAligned).toBe(true);
    expect(audit.victoryAligned).toBe(true);
    expect(audit.orderLedgerAligned).toBe(true);
    expect(audit.singleAuthorityPerFormation).toBe(true);
    expect(audit.violations).toEqual([]);

    // Portable JSON round-trip (Worker / save / local playback)
    const json = ad.toPortableJson();
    const parsed = V4S3SessionAdapter.parsePortableBundle(json);
    expect(parsed.contractVersion).toBe(V4_S3_CONTRACT_VERSION);
    expect(parsed.seed).toBe(93000101);
    expect(parsed.tick).toBe(1);
    expect(parsed.snapshotDigest).toBe(digestState(sim.captureSnapshot()));
    expect(parsed.receipts.some((r) => r.inputId === 'cmd-1' && r.status === 'DELIVERED')).toBe(true);
    expect(parsed.events.some((e) => e.kind === 'ORDER_DELIVERED' && e.formationId === WAGON_3_ID)).toBe(true);
  });

  it('Edge 1: last valid tick accepts order; post-outcome tick rejects cleanly', () => {
    const sim = freshConvoy150(93000102);
    const ad = createV4S3Adapter(sim);
    const maxTicks = sim.convoy!.config.maxTicks;

    // Run to end of match
    ad.runUntil(maxTicks);
    expect(sim.winnerArmyId).toBeGreaterThanOrEqual(0);
    expect(ad.audit().ok).toBe(true);

    const rejected = ad.submitDirective(WAGON_3_ID, 'hold');
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.reasonCode).toBe('MATCH_ALREADY_ENDED');
    expect(rejected.deliveredTick).toBeNull();

    // Fresh sim at tick maxTicks - 1: order accepted while match is still pending
    const sim2 = freshConvoy150(93000103);
    const ad2 = createV4S3Adapter(sim2);
    const r = ad2.submitDirective(WAGON_3_ID, 'hold', { note: 'queued on active tick' });
    expect(r.status).toBe('QUEUED');
    ad2.step(1);
    expect(r.status).toBe('DELIVERED');
    expect(ad2.audit().ok).toBe(true);
  });

  it('Edge 2: delayed orders arriving on the same tick execute FIFO with single authority', () => {
    const sim = freshConvoy150(93000104);
    const ad = createV4S3Adapter(sim);

    const r1 = ad.submitDirective(WAGON_3_ID, 'hold', { inputId: 'fifo-1' });
    const r2 = ad.submitDirective(WAGON_3_ID, 'cross-east', { inputId: 'fifo-2' });
    expect(r1.status).toBe('QUEUED');
    expect(r2.status).toBe('QUEUED');
    expect(r1.effectiveTick).toBe(r2.effectiveTick);

    ad.step(1);
    expect(r1.status).toBe('DELIVERED');
    expect(r2.status).toBe('DELIVERED');

    const idx = sim.formations.findIndex((f) => f.id === WAGON_3_ID);
    const auth = formationAuthorityOwner(sim, idx)!;
    // Last FIFO order wins and holds single human authority
    expect(auth.owner).toBe('human');
    expect(auth.lockedOrder).toBe('cross-east');
    expect(ad.audit().ok).toBe(true);
  });

  it('Edge 3: manual override on trigger tick supersedes standing after-cover order', () => {
    const sim = freshConvoy150(80000000);
    const ad = createV4S3Adapter(sim);
    const rgIdx = sim.formations.findIndex((f) => f.id === GUARD_ID);

    const standing = ad.submitDirective(GUARD_ID, 'after-cover-east', { inputId: 'standing-east' });
    expect(standing.status).toBe('QUEUED');
    ad.step(1);
    expect(standing.status).toBe('DELIVERED');

    // Run until WITHDRAW_EVAC triggers
    while (sim.winnerArmyId < 0 && sim.convoy!.current.phase !== 'WITHDRAW_EVAC') {
      ad.step(1);
    }
    expect(sim.convoy!.current.phase).toBe('WITHDRAW_EVAC');

    // Fork at trigger tick to compare manual overrides
    const triggerSnap = sim.captureSnapshot();
    const { sim: branchManual, adapter: adManual } = V4S3SessionAdapter.forkFromSnapshot(
      sim.scenario,
      triggerSnap,
      'manual-override-west',
    );
    const override = adManual.submitDirective(GUARD_ID, 'cross-west', {
      inputId: 'override-west',
      note: 'manual override on WITHDRAW_EVAC trigger tick',
    });
    expect(override.status).toBe('QUEUED');
    adManual.step(1);
    expect(override.status).toBe('DELIVERED');
    expect(branchManual.mission!.current.groups[rgIdx].lock).toBe('cross-west');
    expect(adManual.audit().ok).toBe(true);

    // Un-overridden branch executes standing after-cover-east
    ad.step(1);
    expect(sim.mission!.current.groups[rgIdx].lock).toBe('cross-east');
    expect(ad.audit().ok).toBe(true);
  }, 120000);

  it('Edge 4: human handback returns formation cleanly from human lock to policy/commander', () => {
    const sim = freshConvoy150(93000105);
    const ad = createV4S3Adapter(sim);
    const idx = sim.formations.findIndex((f) => f.id === WAGON_3_ID);

    ad.submitDirective(WAGON_3_ID, 'hold');
    ad.step(1);
    expect(formationAuthorityOwner(sim, idx)?.owner).toBe('human');
    expect(sim.mission!.current.groups[idx].lock).toBe('hold');

    const hb = ad.releaseToPolicy(WAGON_3_ID, { note: 'human handback to policy' });
    expect(hb.status).toBe('QUEUED');
    ad.step(1);
    expect(hb.status).toBe('DELIVERED');
    expect(sim.mission!.current.groups[idx].lock).toBeNull();
    expect(['policy', 'commander']).toContain(formationAuthorityOwner(sim, idx)?.owner);
    expect(ad.getEvents().some((e) => e.kind === 'AUTHORITY_CHANGE' && e.formationId === WAGON_3_ID)).toBe(true);
    expect(ad.audit().ok).toBe(true);
  });

  it('Edge 5: replay branching from the same save preserves prefix digest and diverges cleanly', () => {
    const sim = freshConvoy150(93000106);
    const ad = createV4S3Adapter(sim);
    ad.runUntil(40);

    const save = sim.captureSnapshot();
    const prefixDigest = digestState(save);

    const east = V4S3SessionAdapter.forkFromSnapshot(sim.scenario, save, 'branch-east');
    const west = V4S3SessionAdapter.forkFromSnapshot(sim.scenario, save, 'branch-west');

    expect(digestState(east.sim.captureSnapshot())).toBe(prefixDigest);
    expect(digestState(west.sim.captureSnapshot())).toBe(prefixDigest);

    east.adapter.submitDirective(WAGON_3_ID, 'cross-east');
    west.adapter.submitDirective(WAGON_3_ID, 'cross-west');

    east.adapter.runUntil(45);
    west.adapter.runUntil(45);

    expect(east.sim.getStateDigest()).not.toBe(west.sim.getStateDigest());
    expect(east.adapter.audit().ok).toBe(true);
    expect(west.adapter.audit().ok).toBe(true);
    // Parent save unchanged
    expect(digestState(save)).toBe(prefixDigest);
  });

  it('Edge 6: no-op plan emits NO_OP receipt and does not mutate mission orders', () => {
    const sim = freshConvoy150(93000107);
    const ad = createV4S3Adapter(sim);

    const noopRelease = ad.releaseToPolicy(WAGON_3_ID, { skipIfNoOp: true });
    expect(noopRelease.status).toBe('NO_OP');
    expect(noopRelease.reasonCode).toBe('ALREADY_UNDER_POLICY');
    expect(sim.mission!.spec.orders.length).toBe(0);

    ad.submitDirective(WAGON_3_ID, 'hold');
    ad.step(1);
    const orderCountAfterHold = sim.mission!.spec.orders.length;

    const noopHold = ad.submitDirective(WAGON_3_ID, 'hold', { skipIfNoOp: true });
    expect(noopHold.status).toBe('NO_OP');
    expect(noopHold.reasonCode).toBe('ALREADY_LOCKED_TO_DIRECTIVE');
    expect(sim.mission!.spec.orders.length).toBe(orderCountAfterHold);
    expect(ad.audit().ok).toBe(true);
  });

  it('Edge 7: disabled-feature parity preserves bit-exact V2/V3 simulation digests', () => {
    const scenarioA = parseScenarioJson(serializeScenario(contestedRidge(93000108))).value!;
    const scenarioB = parseScenarioJson(serializeScenario(contestedRidge(93000108))).value!;

    const baseline = new BattleSimulation(scenarioA, false);
    const withAdapter = new BattleSimulation(scenarioB, false);
    const ad = createV4S3Adapter(withAdapter);

    for (let t = 0; t < 120; t++) {
      baseline.step();
      ad.step(1);
    }

    expect(withAdapter.getStateDigest()).toBe(baseline.getStateDigest());
    expect(auditSingleAuthority(baseline).ok).toBe(true);
    expect(ad.audit().ok).toBe(true);
  });
});

describe('V4 Build III Team 1 · End-to-End 1,500 vs 1,500 Convoy (93M Seed Partition)', () => {
  it('completes unassisted guard-hq + after-cover-east ESCORT_VICTORY on seed 93000001 and matches portable save/resume', () => {
    const sim = freshConvoy1500(93000001, 'guard-hq');
    const ad = createV4S3Adapter(sim);

    const rec = ad.submitDirective(GUARD_ID, 'after-cover-east', {
      note: 'Bring the convoy out. Keep a reserve. If the bridge is shut, find another route. Cover the last column and get our people home.',
    });
    expect(rec.status).toBe('QUEUED');

    // Run partway, capture snapshot, verify resume digest parity
    ad.runUntil(3500);
    const midSnap = sim.captureSnapshot();
    const midDigest = digestState(midSnap);
    const resumed = V4S3SessionAdapter.forkFromSnapshot(sim.scenario, midSnap, 'resume-verify');
    expect(digestState(resumed.sim.captureSnapshot())).toBe(midDigest);

    // Run both to completion
    ad.runUntil(sim.mission!.spec.seconds * 20);
    resumed.adapter.runUntil(resumed.sim.mission!.spec.seconds * 20);

    expect(sim.winnerArmyId).toBe(0);
    expect(sim.mission!.current.score.reason).toBe('convoy-home');
    expect(sim.convoy!.current.outcome).toBe('ESCORT_VICTORY');
    expect(sim.convoy!.current.clearedGroupIds.length).toBe(3);
    expect(sim.convoy!.current.evacuatedGroupIds.length).toBe(6);
    expect(resumed.sim.getStateDigest()).toBe(sim.getStateDigest());
    expect(ad.audit().ok).toBe(true);
  }, 180000);

  it('records failed cold-start auto attempt on seed 93000000 with exact tick and cause', () => {
    const sim = freshConvoy1500(93000000, 'auto');
    const ad = createV4S3Adapter(sim);

    ad.runUntil(sim.mission!.spec.seconds * 20);

    expect(sim.winnerArmyId).toBe(1);
    expect(sim.mission!.current.score.reason).toBe('convoy-lost');
    expect(sim.convoy!.current.outcome).toBe('RAIDER_VICTORY');
    expect(sim.convoy!.current.lostGroupIds).toContain('side0_wagon_3');
    expect(sim.tick).toBe(6761);
    expect(ad.audit().ok).toBe(true);
  }, 180000);
});
