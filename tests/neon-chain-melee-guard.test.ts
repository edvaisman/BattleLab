import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  enableGuardDiscipline,
  isGuardDisciplineEnabled,
} from '../packages/simulation-core/src/v3/guardDiscipline.js';
import { schedule } from '../tools/profiles/league.js';

describe('guard-contest discipline candidate (independent field follow-up)', () => {
  it('keeps profiles-v4 bit-for-bit reproducible and isolates opt-in per simulation instance', () => {
    const game = schedule('listing')[0]; // 18100000_daring-v1_disciplined-v1
    const cfgBase = structuredClone(game);
    cfgBase.mission!.commandRules = 'profiles-v4';
    const simBase = new BattleSimulation(cfgBase, false);

    const cfgCand = structuredClone(game);
    cfgCand.mission!.commandRules = 'profiles-v4';
    const simCand = new BattleSimulation(cfgCand, false);
    enableGuardDiscipline(simCand);

    expect(isGuardDisciplineEnabled(simBase)).toBe(false);
    expect(isGuardDisciplineEnabled(simCand)).toBe(true);

    const prevBase = simBase.formations.map(() => ({ intent: 'wait', tick: 0 }));
    const prevCand = simCand.formations.map(() => ({ intent: 'wait', tick: 0 }));
    let gcBase = 0;
    let gcCand = 0;

    // Step concurrently to prove zero cross-instance leakage.
    while (simBase.tick < 2600 && simBase.winnerArmyId < 0) {
      simBase.step();
      if (simCand.winnerArmyId < 0) simCand.step();
      for (const f of simBase.formations) {
        const i = f.index;
        const gb = simBase.mission!.current.groups[i];
        if (gb.intent !== prevBase[i].intent) {
          if (
            simBase.tick - prevBase[i].tick <= 65 &&
            ((prevBase[i].intent === 'guard' && gb.intent === 'contest') ||
              (prevBase[i].intent === 'contest' && gb.intent === 'guard'))
          )
            gcBase++;
          prevBase[i] = { intent: gb.intent, tick: simBase.tick };
        }
        const gc = simCand.mission!.current.groups[i];
        if (gc.intent !== prevCand[i].intent) {
          if (
            simCand.tick - prevCand[i].tick <= 65 &&
            ((prevCand[i].intent === 'guard' && gc.intent === 'contest') ||
              (prevCand[i].intent === 'contest' && gc.intent === 'guard'))
          )
            gcCand++;
          prevCand[i] = { intent: gc.intent, tick: simCand.tick };
        }
      }
    }

    // Continue base to match end and verify exact recorded v4 digest from benchmarks/v3/profiles/v4/fields.csv
    while (simBase.winnerArmyId < 0 && simBase.tick < cfgBase.mission!.seconds * 20) simBase.step();
    expect(simBase.getStateDigest()).toBe('97d52e74ed6bef7f');
    expect(gcCand).toBeLessThan(gcBase);
  }, 90_000);

  it('preserves deterministic snapshot/resume and mounted rider bracing under guard discipline', () => {
    const game = schedule('listing')[0];
    const cfg = structuredClone(game);
    cfg.mission!.commandRules = 'profiles-v4';
    const sim = new BattleSimulation(cfg, false);
    enableGuardDiscipline(sim);

    let sawRiderBrace = false;
    while (sim.tick < 1500 && sim.winnerArmyId < 0) {
      sim.step();
      for (const g of sim.mission!.current.groups) {
        if (g.intent === 'guard' && g.reason.includes('approaching riders')) {
          sawRiderBrace = true;
        }
      }
    }

    const digest = sim.getStateDigest();
    const fresh = new BattleSimulation(structuredClone(cfg), false);
    enableGuardDiscipline(fresh);
    fresh.resumeMission(structuredClone(sim.captureSnapshot()));
    expect(fresh.getStateDigest()).toBe(digest);

    for (let t = 0; t < 60; t++) {
      sim.step();
      fresh.step();
    }
    expect(fresh.getStateDigest()).toBe(sim.getStateDigest());
    expect(sawRiderBrace).toBe(true);
  }, 60_000);
});
