import { describe, expect, it } from 'vitest';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  buildOpponentTapeScenario,
  checkMatchedOpponentTapeGuard,
  getOpeningsWeightsSha256,
  OPENING_TAPES,
  verifyOpponentTapeExecution,
} from '../tools/neon-neural-openings/study.js';

describe('PR #109 Fair vs Neural against matching opponent openings', () => {
  it('pins the frozen update-40 actor weights SHA-256 hash', () => {
    expect(getOpeningsWeightsSha256()).toBe(
      '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    );
  });

  it('verifies opponent reserve delivery, join locks, posts, and tick-121 hand-back on both seats', () => {
    for (const seat of [0, 1] as const) {
      for (const tapeId of OPENING_TAPES) {
        const chk = verifyOpponentTapeExecution(15_450_000, seat, tapeId);
        expect(chk.deliveredAt121).toBe(tapeId === 'none' ? 0 : 8);
        expect(chk.allReleasedDuringLock).toBe(true);
        expect(chk.allJoinLockedThrough120).toBe(true);
        expect(chk.allReleasedAt121).toBe(true);
        expect(chk.postsMatchedAtTick20).toBe(true);
      }
    }
  }, 30_000);

  it('catches a mutated opponent tape with the comparison guard', () => {
    const fair = buildOpponentTapeScenario(15_450_000, 0, 'spread-abcd', 'fair').scenario;
    const neural = buildOpponentTapeScenario(15_450_000, 0, 'spread-abcd', 'neural-v1').scenario;
    expect(checkMatchedOpponentTapeGuard(fair, neural).matched).toBe(true);

    const mutated = structuredClone(neural);
    mutated.mission!.orders[0].order = 'plaza-d';
    const check = checkMatchedOpponentTapeGuard(fair, mutated);
    expect(check.matched).toBe(false);
    expect(check.reason).toContain('tape');
    const shorter = structuredClone(neural);
    shorter.mission!.seconds -= 1;
    expect(checkMatchedOpponentTapeGuard(fair, shorter).matched).toBe(false);
    const wrongGeneral = structuredClone(neural);
    wrongGeneral.mission!.generals = ['neural-v1', 'full-board'];
    expect(checkMatchedOpponentTapeGuard(fair, wrongGeneral).matched).toBe(false);
    const wrongSeat = structuredClone(neural);
    wrongSeat.mission!.generals = ['fair', 'neural-v1'];
    expect(checkMatchedOpponentTapeGuard(fair, wrongSeat).matched).toBe(false);
  });

  it('restores the original opening and hand-back through portable JSON', () => {
    const { scenario } = buildOpponentTapeScenario(15_450_000, 0, 'spread-abcd', 'neural-v1');
    const parsed = parseScenarioJson(serializeScenario(scenario));
    expect(parsed.ok).toBe(true);
    const live = new BattleSimulation(scenario, false);
    const portable = new BattleSimulation(parsed.value!, false);
    for (let i = 1; i <= 121; i++) {
      live.step();
      portable.step();
      if ([1, 20, 120, 121].includes(i)) expect(live.getStateDigest()).toBe(portable.getStateDigest());
    }
  }, 30_000);
});
