import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { contestedRidge, FIELD_RULES } from '@battlelab/scenario-schema';
import {
  enableEmptyQuiverClear,
  isEmptyQuiverClearEnabled,
  emptyQuiverClearZ,
} from '../packages/simulation-core/src/v3/emptyQuiverClear.js';

function context(formation: string, contributing = false, zoneZ = 0) {
  return {
    formation,
    contributing,
    zoneZ,
    order: { tick: 20, task: 'secure', method: 'push', issuer: { slot: 1, duty: 'press', tactic: 'drive' } },
  } as const;
}

function makeBalVsDisc() {
  const cfg = contestedRidge(18100000);
  cfg.mission!.commandRules = FIELD_RULES;
  cfg.mission!.generals = ['balanced-v1', 'disciplined-v1'];
  return cfg;
}

async function runTicks(sim: BattleSimulation, maxTick: number) {
  let batch = 0;
  while (sim.winnerArmyId < 0 && sim.tick < maxTick) {
    sim.step();
    if (++batch % 400 === 0) await new Promise((r) => setImmediate(r));
  }
}

describe('neon-empty-quiver-clear (opt-in empty-quiver forward-march guard)', () => {
  it('limits only forward movement of spent bows, for both home directions and one world at a time', () => {
    const a = new BattleSimulation(makeBalVsDisc(), false);
    const b = new BattleSimulation(makeBalVsDisc(), false);
    enableEmptyQuiverClear(a);
    expect(isEmptyQuiverClearEnabled(b)).toBe(false);
    for (const home of [1, -1]) {
      const z = 35 * home;
      expect(emptyQuiverClearZ(a, 'bow', z, -home, home, 64)).toBe(z);
      expect(emptyQuiverClearZ(b, 'bow', z, -home, home, 64)).toBe(11 * home);
      expect(emptyQuiverClearZ(a, 'support', z, -home, home, 64)).toBe(11 * home);
      expect(emptyQuiverClearZ(a, 'bow', z, 40 * home, home, 20)).toBe(45 * home);
    }
    b.step();
    expect(() => enableEmptyQuiverClear(b)).toThrow(/before starting/);
  });

  it('keeps the selected formation list independent of other worlds and later edits', () => {
    const enabled = new BattleSimulation(makeBalVsDisc(), false);
    const disabled = new BattleSimulation(makeBalVsDisc(), false);
    const ids = ['side0_5'];
    enableEmptyQuiverClear(enabled, { formations: ids });
    ids[0] = 'side1_5';
    enableEmptyQuiverClear(disabled, { formations: [] });
    expect(isEmptyQuiverClearEnabled(disabled)).toBe(false);
    const aim = (w: BattleSimulation, id: string) => emptyQuiverClearZ(w, 'bow', 35, 0, 1, 64, context(id));
    expect(aim(enabled, 'side0_5')).toBe(35);
    expect(aim(enabled, 'side1_5')).toBe(12);
    expect(aim(disabled, 'side0_5')).toBe(12);
    expect(() => enableEmptyQuiverClear(disabled, { formations: ['absent'] })).toThrow(/Unknown formation/);
  });

  it('tests an opt-in restriction without preventing orders to enter the objective', () => {
    const w = new BattleSimulation(makeBalVsDisc(), false);
    enableEmptyQuiverClear(w, { mode: 'contributing' });
    for (const home of [-1, 1]) {
      const z = 60 * home;
      expect(emptyQuiverClearZ(w, 'bow', z, 0, home, 64, context('side0_4'))).toBe(12 * home);
      expect(emptyQuiverClearZ(w, 'bow', z, 0, home, 64, context('side0_4', true))).toBe(z);
      expect(emptyQuiverClearZ(w, 'bow', z, 70 * home, home, 64, context('side0_4', true))).toBe(82 * home);
    }
  });

  it('separates clearing the objective from entering it on a specific press order', () => {
    const outside = new BattleSimulation(makeBalVsDisc(), false);
    const obey = new BattleSimulation(makeBalVsDisc(), false);
    enableEmptyQuiverClear(outside, { mode: 'outside' });
    enableEmptyQuiverClear(obey, { mode: 'press-entry' });
    for (const home of [-1, 1]) {
      const c = context('side0_4', false, 19);
      const z = 19 + 60 * home;
      const target = (w: BattleSimulation) => emptyQuiverClearZ(w, 'bow', z, 19, home, 64, c);
      expect(target(outside)).toBe(19 + 72 * home);
      expect(target(obey)).toBe(19 + 12 * home);
      expect(emptyQuiverClearZ(outside, 'bow', 19 + 74 * home, 19, home, 64, c)).toBe(19 + 74 * home);
      expect(emptyQuiverClearZ(outside, 'support', z, 19, home, 64, c)).toBe(19 + 12 * home);
      expect(emptyQuiverClearZ(obey, 'bow', z, 19, home, 64, { ...c, contributing: true })).toBe(z);
      for (const order of [
        { ...c.order, method: 'anchor' },
        { ...c.order, task: 'wing' },
        { ...c.order, issuer: undefined },
        { ...c.order, issuer: { ...c.order.issuer, duty: 'protect' } },
      ] as const)
        expect(emptyQuiverClearZ(obey, 'bow', z, 19, home, 64, { ...c, order })).toBe(z);
    }
  });

  it('keeps profiles-v8 exact baseline unchanged when opt-in is disabled', async () => {
    const baseCfg = makeBalVsDisc();
    const base = new BattleSimulation(structuredClone(baseCfg), false);
    await runTicks(base, baseCfg.mission!.seconds * 20);

    const baseAlive = base.formations.reduce((s, f) => s + f.aliveCount, 0);
    const baseS05 = base.formations.find((f) => f.id === 'side0_5')!.aliveCount;

    // From the original 20-game field report, before this experiment.
    expect(base.getStateDigest()).toBe('1bde4edb25880095');
    expect(base.tick).toBe(5264);
    expect(base.winnerArmyId).toBe(1);
    expect(baseAlive).toBe(1252);
    expect(baseS05).toBe(30);
  }, 60_000);

  it('saves side0_5 archers on Ridge 18100000 Balanced vs Disciplined when enabled', async () => {
    const fixCfg = makeBalVsDisc();
    const fix = new BattleSimulation(structuredClone(fixCfg), false);
    enableEmptyQuiverClear(fix);
    await runTicks(fix, fixCfg.mission!.seconds * 20);

    const fixAlive = fix.formations.reduce((s, f) => s + f.aliveCount, 0);
    const fixS05 = fix.formations.find((f) => f.id === 'side0_5')!.aliveCount;

    expect(fix.winnerArmyId).toBe(1);
    expect(fix.tick).toBe(5256);
    expect(fixS05).toBe(101);
    expect(fixAlive).toBe(1382);
  }, 60_000);

  it('preserves exact resumeMission determinism across the tick-3405 trigger', async () => {
    const cfg = makeBalVsDisc();
    const w1 = new BattleSimulation(structuredClone(cfg), false);
    enableEmptyQuiverClear(w1);
    await runTicks(w1, 3400);
    const mid = w1.getStateDigest();
    const snap = structuredClone(w1.captureSnapshot());
    await runTicks(w1, 3800);
    const d1 = w1.getStateDigest();

    const w2 = new BattleSimulation(structuredClone(cfg), false);
    enableEmptyQuiverClear(w2);
    w2.resumeMission(snap);
    expect(w2.getStateDigest()).toBe(mid);
    await runTicks(w2, 3800);
    expect(w2.getStateDigest()).toBe(d1);
  }, 60_000);

  it('preserves army-listing-order symmetry', async () => {
    const cfg = makeBalVsDisc();
    const w1 = new BattleSimulation(structuredClone(cfg), false);
    enableEmptyQuiverClear(w1);
    await runTicks(w1, 3600);

    const rev = structuredClone(cfg);
    rev.formations = [
      ...rev.formations.filter((f) => f.armyId === 1),
      ...rev.formations.filter((f) => f.armyId === 0),
    ];
    const wRev = new BattleSimulation(rev, false);
    enableEmptyQuiverClear(wRev);
    await runTicks(wRev, 3600);

    const aliveA = [0, 0];
    const aliveB = [0, 0];
    for (const f of w1.formations) aliveA[f.armyId] += f.aliveCount;
    for (const f of wRev.formations) aliveB[f.armyId] += f.aliveCount;
    expect(aliveB).toEqual(aliveA);
    const units = (w: BattleSimulation) =>
      w.formations.map((f) => [f.id, f.aliveCount, f.centroidX, f.centroidZ, f.kills]).sort();
    expect(units(wRev)).toEqual(units(w1));
  }, 60_000);
});
