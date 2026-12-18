import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { openSteppe, validateScenario, woodedValley } from '@battlelab/scenario-schema';
import { enableFieldSuite, getFieldSuiteStatus } from '../packages/simulation-core/src/v3/fieldSuite.js';
import { schedule } from '../tools/profiles/league.js';

describe('neon-chain-field-suite (unified 5-module V3/V4 field layer)', () => {
  it('isolates all five opt-in toggles per instance and preserves exact profiles-v4 baseline digest when disabled', () => {
    const game = structuredClone(schedule('initial')[0]);
    game.mission!.commandRules = 'profiles-v4';

    const base = new BattleSimulation(structuredClone(game), false);
    const core3 = new BattleSimulation(structuredClone(game), false);
    const full5 = new BattleSimulation(structuredClone(game), false);

    enableFieldSuite(core3, {
      coverWithdrawal: true,
      guardDiscipline: true,
      reliefHandover: true,
      cavalryCycle: false,
      flankTurn: false,
    });
    enableFieldSuite(full5);

    expect(getFieldSuiteStatus(base)).toEqual({
      coverWithdrawal: false,
      guardDiscipline: false,
      reliefHandover: false,
      cavalryCycle: false,
      flankTurn: false,
    });
    expect(getFieldSuiteStatus(core3)).toEqual({
      coverWithdrawal: true,
      guardDiscipline: true,
      reliefHandover: true,
      cavalryCycle: false,
      flankTurn: false,
    });
    expect(getFieldSuiteStatus(full5)).toEqual({
      coverWithdrawal: true,
      guardDiscipline: true,
      reliefHandover: true,
      cavalryCycle: true,
      flankTurn: true,
    });

    for (let t = 0; t < 1800 && base.winnerArmyId < 0; t++) base.step();
    expect(base.getStateDigest()).toBe('94724280d21a2ad0');
  }, 60_000);

  it('composes all five modules with exact resumeMission determinism on Contested Ridge', () => {
    const cfg = structuredClone(schedule('initial')[0]);
    cfg.mission!.commandRules = 'profiles-v4';

    const w1 = new BattleSimulation(structuredClone(cfg), false);
    enableFieldSuite(w1);
    for (let t = 0; t < 1800 && w1.winnerArmyId < 0; t++) w1.step();
    const d1 = w1.getStateDigest();

    const w2 = new BattleSimulation(structuredClone(cfg), false);
    enableFieldSuite(w2);
    for (let t = 0; t < 900 && w2.winnerArmyId < 0; t++) w2.step();
    const mid = w2.getStateDigest();
    const snap = structuredClone(w2.captureSnapshot());

    const w3 = new BattleSimulation(structuredClone(cfg), false);
    enableFieldSuite(w3);
    w3.resumeMission(snap);
    expect(w3.getStateDigest()).toBe(mid);
    for (let t = 900; t < 1800 && w3.winnerArmyId < 0; t++) w3.step();
    expect(w3.getStateDigest()).toBe(d1);
    expect(d1).not.toBe('94724280d21a2ad0');
  }, 60_000);

  it('validates and deterministically resumes both new V4 biomes (Wooded Valley and Open Steppe)', () => {
    for (const factory of [woodedValley, openSteppe]) {
      const cfg = factory();
      expect(validateScenario(cfg).errors).toHaveLength(0);

      const w1 = new BattleSimulation(structuredClone(cfg), false);
      enableFieldSuite(w1);
      for (let t = 0; t < 1200 && w1.winnerArmyId < 0; t++) w1.step();
      const d1 = w1.getStateDigest();

      const w2 = new BattleSimulation(structuredClone(cfg), false);
      enableFieldSuite(w2);
      for (let t = 0; t < 600 && w2.winnerArmyId < 0; t++) w2.step();
      const mid = w2.getStateDigest();
      const snap = structuredClone(w2.captureSnapshot());

      const w3 = new BattleSimulation(structuredClone(cfg), false);
      enableFieldSuite(w3);
      w3.resumeMission(snap);
      expect(w3.getStateDigest()).toBe(mid);
      for (let t = 600; t < 1200 && w3.winnerArmyId < 0; t++) w3.step();
      expect(w3.getStateDigest()).toBe(d1);
    }
  }, 60_000);
});
