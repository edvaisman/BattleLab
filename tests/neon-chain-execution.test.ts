import { describe, expect, it } from 'vitest';
import {
  crossCheckWithMatchRunner,
  runNullControl,
  traceMatch,
} from '../tools/neon-chain-execution/study.js';

import { OrderExecutionTracker, type UnitTickState } from '../tools/neon-chain-execution/tracker.js';

describe('neon-chain-execution policy-agnostic order tracker', () => {
  it('uses exact distances for progress and distinguishes changes in method', () => {
    const log = new OrderExecutionTracker();
    const u: UnitTickState = {
      groupIndex: 0,
      groupId: 'a',
      side: 0,
      aliveCount: 10,
      initialCount: 10,
      x: 0,
      z: 0,
      inside: 0,
      post: 0,
      assignedAt: 20,
      locked: false,
      routing: false,
      rallyPhase: null,
      task: 'secure',
      partnerId: '',
      leg: null,
      zoneLeader: -1,
    };
    const order = { ...u, tick: 20, goalX: 5.996, goalZ: 0, method: 'push', isObjectiveOrder: true };
    const first = log.recordAccepted(order, u);
    log.stepTick(21, new Map([[0, { ...u, x: 0.499 }]]), 2);
    expect(first.firstProgressTick).toBeNull();
    log.stepTick(22, new Map([[0, { ...u, x: 0.501 }]]), 2);
    expect(first.firstProgressTick).toBe(22);
    expect(log.recordAccepted({ ...order, tick: 120, method: 'brace' }, u).changeKind).toBe('method-changed');
  });
  it('matches tools/neural/match.ts counts and official winner on Salt Plain', () => {
    const check = crossCheckWithMatchRunner('neon_salt_plain_standard', 16000000, 0);
    expect(check.winnerMatches).toBe(true);
    expect(check.countsMatch).toBe(true);
    expect(check.tracker.accepted[0] + check.tracker.accepted[1]).toBeGreaterThan(0);
  });

  it('classifies null control no-op repeat and live manual-lock interruption cleanly', () => {
    const ctrl = runNullControl();
    expect(ctrl.syntheticNoopOutcome).toBe('noop-repeat');
    expect(ctrl.syntheticNoopArrived).toBe(0);
    expect(ctrl.syntheticNoopProgress).toBe(0);
    expect(ctrl.liveManualLockOutcome).toBe('interrupted-manual-lock');
    expect(ctrl.liveManualLockEndedTick).toBeGreaterThan(ctrl.liveManualLockAcceptedTick);
  });

  it('traces physical progress on a short prefix of District', () => {
    const traced = traceMatch('v3_district', 16000000, 0, 120);
    expect(traced.records.length).toBeGreaterThan(0);
    const withEffect = traced.records.find((r) => r.firstProgressTick !== null && r.maxProgressMeters >= 2);
    expect(withEffect).toBeDefined();
    expect(traced.sides[0].accepted + traced.sides[1].accepted).toBe(traced.records.length);
  });
});
