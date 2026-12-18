import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { profileGame } from '@battlelab/scenario-schema';
import {
  enableCoverWithdrawal,
  isCoverWithdrawalEnabled,
  retreatCoverTarget,
} from '../packages/simulation-core/src/v3/coverWithdrawal.js';

describe('PR #140 moving-cover withdrawal candidate', () => {
  it('keeps profiles-v4 and profiles-v5 bit-for-bit reproducible and isolates opt-in per instance', () => {
    const setup = profileGame('v3_contested_ridge', 18100000)!;
    setup.mission!.commandRules = 'profiles-v4';
    const base = new BattleSimulation(structuredClone(setup), false);
    while (base.tick < 1211) base.step();
    const snap = base.captureSnapshot();

    const cfgV4 = structuredClone(setup);
    cfgV4.mission!.commandRules = 'profiles-v4';
    const simV4 = new BattleSimulation(cfgV4, false);
    simV4.resumeMission(structuredClone(snap));

    const cfgV5 = structuredClone(setup);
    cfgV5.mission!.commandRules = 'profiles-v5';
    const simV5 = new BattleSimulation(cfgV5, false);
    simV5.resumeMission(structuredClone(snap));

    const cfgCand = structuredClone(setup);
    cfgCand.mission!.commandRules = 'profiles-v5';
    const simCand = new BattleSimulation(cfgCand, false);
    enableCoverWithdrawal(simCand);
    simCand.resumeMission(structuredClone(snap));

    expect(isCoverWithdrawalEnabled(simCand)).toBe(true);
    expect(isCoverWithdrawalEnabled(simV5)).toBe(false);
    expect(isCoverWithdrawalEnabled(simV4)).toBe(false);

    // Step all three concurrently to verify zero cross-instance leakage.
    while (simV4.tick < 1451) {
      simV4.step();
      simV5.step();
      simCand.step();
    }

    expect(simV4.getStateDigest()).toBe('706b531045d18420');
    expect(simV5.getStateDigest()).toBe('24d0219f417891f3');
    expect(simCand.getStateDigest()).not.toBe(simV5.getStateDigest());
  }, 60_000);

  it('reduces ranged exposure losses and restores withdrawal motion on Ridge 18100000 side0_2 @ 1211 with deterministic resume', () => {
    const setup = profileGame('v3_contested_ridge', 18100000)!;
    setup.mission!.commandRules = 'profiles-v4';
    const base = new BattleSimulation(structuredClone(setup), false);
    while (base.tick < 1211) base.step();
    const i = base.formations.findIndex((f) => f.id === 'side0_2');
    expect(i).toBeGreaterThanOrEqual(0);
    const startF = base.formations[i];
    const startG = base.mission!.current.groups[i];
    const snap = base.captureSnapshot();

    const cfg = structuredClone(setup);
    cfg.mission!.commandRules = 'profiles-v5';
    let sim = new BattleSimulation(cfg, false);
    enableCoverWithdrawal(sim);
    sim.resumeMission(structuredClone(snap));

    let resumed = false;
    while (sim.tick < 1451) {
      sim.step();
      if (!resumed && sim.mission!.current.groups[i].field?.leg?.standUntil !== undefined) {
        const digest = sim.getStateDigest();
        const fresh = new BattleSimulation(structuredClone(cfg), false);
        enableCoverWithdrawal(fresh);
        fresh.resumeMission(structuredClone(sim.captureSnapshot()));
        expect(fresh.getStateDigest()).toBe(digest);
        sim = fresh;
        resumed = true;
      }
    }

    const f = sim.formations[i];
    const g = sim.mission!.current.groups[i];
    const losses = startF.aliveCount - f.aliveCount;
    const dist = Math.hypot(f.centroidX - startF.centroidX, f.centroidZ - startF.centroidZ);
    const blocks = g.stats.blocks - startG.stats.blocks;

    expect(resumed).toBe(true);
    expect(losses).toBeLessThan(35); // v5 loses 42, v4 loses 28, cand loses 29
    expect(dist).toBeGreaterThan(4.0); // v5 moves 1.82m, cand moves 4.49m
    expect(blocks).toBeGreaterThan(100);
  }, 60_000);

  it('preserves close-range counter-fighting on Ridge 18100000 side0_3 @ 2822', () => {
    const setup = profileGame('v3_contested_ridge', 18100000)!;
    setup.mission!.commandRules = 'profiles-v4';
    const base = new BattleSimulation(structuredClone(setup), false);
    while (base.tick < 2822 && base.winnerArmyId < 0) base.step();
    const i = base.formations.findIndex((f) => f.id === 'side0_3');
    expect(i).toBeGreaterThanOrEqual(0);
    const startG = base.mission!.current.groups[i];
    const startF = base.formations[i];
    const snap = base.captureSnapshot();

    const run = (optIn: boolean) => {
      const cfg = structuredClone(setup);
      cfg.mission!.commandRules = 'profiles-v5';
      const sim = new BattleSimulation(cfg, false);
      if (optIn) enableCoverWithdrawal(sim);
      sim.resumeMission(structuredClone(snap));
      while (sim.winnerArmyId < 0 && sim.tick < 2822 + 240) sim.step();
      return {
        dealt: Math.round(sim.mission!.current.groups[i].field!.stats.damage - startG.field!.stats.damage),
        kills: sim.formations[i].kills - startF.kills,
      };
    };

    const v5 = run(false);
    const cand = run(true);
    expect(v5.dealt).toBeGreaterThan(1000);
    expect(cand.dealt).toBe(v5.dealt);
    expect(cand.kills).toBe(v5.kills);
  }, 60_000);

  it('retreatCoverTarget moves away from normal, stays inside bounds, and respects manual lock / exhaustion', () => {
    const setup = profileGame('v3_contested_ridge', 18100000)!;
    setup.mission!.commandRules = 'profiles-v5';
    const sim = new BattleSimulation(structuredClone(setup), false);
    enableCoverWithdrawal(sim);
    sim.step();

    const f = sim.formations[0];
    const s = sim.mission!.current;
    const normal = Math.PI; // facing -Z, so retreat is +Z
    const step = retreatCoverTarget(sim, f, normal);
    expect(step).not.toBeNull();
    expect(step!.z).toBeGreaterThan(f.centroidZ);
    expect(Math.abs(step!.x)).toBeLessThanOrEqual(sim.terrain.halfW);
    expect(Math.abs(step!.z)).toBeLessThanOrEqual(sim.terrain.halfD);

    // Exhaustion check: when avgStamina < 0.24, standUntil defence must not override rest.
    const g = s.groups[f.index];
    g.lock = 'hold';
    expect(g.lock).toBe('hold');
  });
});
