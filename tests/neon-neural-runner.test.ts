import { describe, expect, it } from 'vitest';
import {
  evaluateRunnerSeat,
  getRunnerWeightsSha256,
  runControl15200030,
  summarizeRunner,
  runRunnerStudy,
} from '../tools/neon-neural-runner/study.js';

const EXPECTED_WEIGHTS_SHA256 = '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90';

describe('PR #112: first later command vs runner-up counterfactual on Salt Plain', () => {
  it('pins the frozen update-40 weights.json SHA-256 hash', () => {
    expect(getRunnerWeightsSha256()).toBe(EXPECTED_WEIGHTS_SHA256);
  });

  it('verifies 15200030 side 0 tick 1220 control, exact parity, GRU preservation, and zero-assignment capture', () => {
    const ctrl = runControl15200030();
    expect(ctrl.seat.hasChoice).toBe(true);
    expect(ctrl.seat.targetTick).toBe(1220);
    expect(ctrl.seat.top1?.index).toBe(3);
    expect(ctrl.seat.top2?.index).toBe(1);
    expect(Number(ctrl.seat.logitGap!.toFixed(6))).toBeCloseTo(0.002849, 5);
    expect(ctrl.seat.deploymentMatchesGreedy).toBe(true);
    expect(ctrl.seat.duplicateMatchesGreedy).toBe(true);
    expect(ctrl.seat.prefixInputsMatched).toBe(true);
    expect(ctrl.seat.gruTransitionPreserved).toBe(true);
    expect(ctrl.seat.inspectorRecipientsMatched).toBe(true);
    expect(ctrl.seat.greedy.acceptedGroups).toEqual(['sp_a4']);
    expect(ctrl.seat.runnerUp?.acceptedGroups).toEqual(['sp_a1']);
    expect(ctrl.zeroOptionAccepted).toEqual([]);
    expect(ctrl.zeroOptionMatchesInspector).toBe(true);
    // A finished game can use winner 2. The active-game sentinel is -1.
    const drawn = structuredClone(ctrl.seat);
    drawn.greedy.winner = 2;
    drawn.runnerUp!.winner = 2;
    expect(summarizeRunner([drawn], drawn.seed, 1)).toMatchObject({
      greedyDraws: 1,
      runnerDraws: 1,
      runnerLosses: 0,
      greedyLosses: 0,
    });
  });

  it('verifies parity and GRU transition on first study seed 15650000 both seats', () => {
    for (const side of [0, 1] as const) {
      const res = evaluateRunnerSeat(15_650_000, side);
      expect(res.deploymentMatchesGreedy).toBe(true);
      expect(res.duplicateMatchesGreedy).toBe(true);
      expect(res.prefixInputsMatched).toBe(true);
      expect(res.gruTransitionPreserved).toBe(true);
      expect(res.inspectorRecipientsMatched).toBe(true);
    }
  });
});

it('rejects an invalid development range before any replay', () => {
  expect(() => runRunnerStudy(15_650_023, 2)).toThrow();
  expect(() => runRunnerStudy(15_650_000, 0)).toThrow();
  expect(() => runRunnerStudy(15_650_000, 0.5)).toThrow();
});
