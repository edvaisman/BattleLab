import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  cavalryBreakClearDistance,
  enableCavalryCycle,
  isCavalryCycleEnabled,
} from '../packages/simulation-core/src/v3/cavalryCycle.js';
import { schedule } from '../tools/profiles/league.js';

describe('neon-chain-cavalry-cycle (isolated opt-in heavy cavalry break-clear)', () => {
  it('isolates opt-in per simulation instance and preserves exact profiles-v4 baseline digest when disabled', () => {
    const game = structuredClone(schedule('initial')[0]);
    game.mission!.commandRules = 'profiles-v4';
    const w = new BattleSimulation(game, false);
    const wOpt = new BattleSimulation(structuredClone(game), false);
    enableCavalryCycle(wOpt);

    expect(isCavalryCycleEnabled(w)).toBe(false);
    expect(cavalryBreakClearDistance(w)).toBe(19);
    expect(isCavalryCycleEnabled(wOpt)).toBe(true);
    expect(cavalryBreakClearDistance(wOpt)).toBe(30);

    for (let t = 0; t < 1800 && w.winnerArmyId < 0; t++) w.step();
    expect(w.getStateDigest()).toBe('94724280d21a2ad0');
  }, 60_000);

  it('activates 30m break-clear and preserves exact resumeMission determinism when opted in', () => {
    const baseCfg = structuredClone(schedule('initial')[0]);
    baseCfg.mission!.commandRules = 'profiles-v4';

    const w1 = new BattleSimulation(structuredClone(baseCfg), false);
    enableCavalryCycle(w1);
    for (let t = 0; t < 1800 && w1.winnerArmyId < 0; t++) w1.step();
    const d1 = w1.getStateDigest();

    const w2 = new BattleSimulation(structuredClone(baseCfg), false);
    enableCavalryCycle(w2);
    for (let t = 0; t < 900 && w2.winnerArmyId < 0; t++) w2.step();
    const midDigest = w2.getStateDigest();
    const snap = structuredClone(w2.captureSnapshot());

    const w3 = new BattleSimulation(structuredClone(baseCfg), false);
    enableCavalryCycle(w3);
    w3.resumeMission(snap);
    expect(w3.getStateDigest()).toBe(midDigest);
    for (let t = 900; t < 1800 && w3.winnerArmyId < 0; t++) w3.step();
    expect(w3.getStateDigest()).toBe(d1);
    expect(d1).not.toBe('94724280d21a2ad0');
  }, 60_000);
});
