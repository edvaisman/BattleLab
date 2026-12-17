import { describe, expect, it } from 'vitest';
import {
  checkSnapshot,
  checkTransition,
  classifyUnitEligibility,
  type RosterSnapshot,
} from '../tools/neon-chain-roster/checker.js';
import { runRecordedDemonstrations, runSingleReplay } from '../tools/neon-chain-roster/study.js';

describe('neon-chain-roster independent membership checker', () => {
  it('validates split, join, reassignment, zero-eligible commander, and catches all corruptions', () => {
    const demos = runRecordedDemonstrations(15900000);

    expect(demos.split.ok).toBe(true);
    expect(demos.split.structuralChanges.some((c) => c.kind === 'split')).toBe(true);

    expect(demos.reassignment.ok).toBe(true);
    expect(demos.reassignment.structuralChanges.some((c) => c.kind === 'reassignment')).toBe(true);

    expect(demos.join.ok).toBe(true);
    expect(demos.join.structuralChanges.some((c) => c.kind === 'join')).toBe(true);
    expect(demos.join.after.emptyCommanders.some((c) => c.commanderId === 'cmd-s0-b')).toBe(true);

    expect(demos.zeroEligibleCommander.ok).toBe(true);
    expect(demos.zeroEligibleCommander.emptyCommanders.filter((c) => c.side === 0).length).toBe(2);

    expect(demos.corruptions.length).toBeGreaterThanOrEqual(9);
    for (const c of demos.corruptions) {
      expect(c.detected, `Expected corruption "${c.name}" to trigger ${c.expectedCode}`).toBe(true);
    }
  });

  it('detects a retreating formation even after routing clears and missing or malformed reserve records', () => {
    const u = {
      id: 'test',
      side: 0 as const,
      aliveCount: 6,
      initialCount: 10,
      locked: false,
      heldBack: false,
      routing: false,
      rallyPhase: 'retreating',
    };
    expect(classifyUnitEligibility(u)).toBe('rally');
    const reserve = { ...u, rallyPhase: null, heldBack: true };
    const snap = { tick: 220, units: [reserve], commanders: [], reserves: { 0: [] } };
    expect(checkSnapshot(snap).violations.map((v) => v.code)).toContain('INVALID_RESERVE_ENTRY');
    expect(checkSnapshot({ ...snap, reserves: { 0: ['test'] } }).ok).toBe(true);
    expect(
      checkSnapshot({ ...snap, units: [{ ...reserve, aliveCount: NaN }] }).violations.map((v) => v.code),
    ).toContain('HEADCOUNT_OUT_OF_BOUNDS');
  });

  it('classifies dead, routing, rally, locked, and reserve eligibility independently', () => {
    expect(
      classifyUnitEligibility({
        id: 'u1',
        side: 0,
        aliveCount: 0,
        initialCount: 10,
        locked: false,
        heldBack: false,
        routing: false,
        rallyPhase: null,
      }),
    ).toBe('dead');
    expect(
      classifyUnitEligibility({
        id: 'u2',
        side: 0,
        aliveCount: 5,
        initialCount: 10,
        locked: false,
        heldBack: false,
        routing: true,
        rallyPhase: null,
      }),
    ).toBe('routing');
    expect(
      classifyUnitEligibility({
        id: 'u3',
        side: 0,
        aliveCount: 5,
        initialCount: 10,
        locked: false,
        heldBack: false,
        routing: false,
        rallyPhase: 'reforming',
      }),
    ).toBe('rally');
    expect(
      classifyUnitEligibility({
        id: 'u4',
        side: 0,
        aliveCount: 10,
        initialCount: 10,
        locked: true,
        heldBack: false,
        routing: false,
        rallyPhase: null,
      }),
    ).toBe('locked');
    expect(
      classifyUnitEligibility({
        id: 'u5',
        side: 0,
        aliveCount: 10,
        initialCount: 10,
        locked: false,
        heldBack: true,
        routing: false,
        rallyPhase: null,
      }),
    ).toBe('uncommitted-reserve');

    const badTransferBefore: RosterSnapshot = {
      tick: 10,
      units: [
        {
          id: 'u4',
          side: 0,
          aliveCount: 10,
          initialCount: 10,
          locked: true,
          heldBack: false,
          routing: false,
          rallyPhase: null,
        },
      ],
      commanders: [{ commanderId: 'c0', side: 0, memberIds: [] }],
    };
    const badTransferAfter: RosterSnapshot = {
      tick: 11,
      units: badTransferBefore.units,
      commanders: [{ commanderId: 'c0', side: 0, memberIds: ['u4'] }],
    };
    const res = checkTransition(badTransferBefore, badTransferAfter);
    expect(res.ok).toBe(false);
    expect(res.violations.some((v) => v.code === 'LOCKED_UNIT_TRANSFERRED')).toBe(true);
    expect(checkSnapshot(badTransferBefore).ok).toBe(true);
  });

  it('replays player hold/release, reserve activation, and losses/rally on District and Salt Plain', () => {
    const district = runSingleReplay('v3_district', 15900000, 0);
    expect(district.holdRelease.holdTransitionOk).toBe(true);
    expect(district.holdRelease.releaseTransitionOk).toBe(true);
    expect(district.holdRelease.holdConfirmedTick).toBeGreaterThan(district.holdRelease.holdQueuedTick);
    expect(district.holdRelease.releaseConfirmedTick).toBeGreaterThan(district.holdRelease.releaseQueuedTick);
    expect(district.reserveActivation.transitionOk).toBe(true);
    expect(district.lossesAndRally.transitionOk).toBe(true);

    const saltPlain = runSingleReplay('neon_salt_plain_standard', 15900000, 1);
    expect(saltPlain.holdRelease.holdTransitionOk).toBe(true);
    expect(saltPlain.holdRelease.releaseTransitionOk).toBe(true);
    expect(saltPlain.lossesAndRally.transitionOk).toBe(true);
  });
});
