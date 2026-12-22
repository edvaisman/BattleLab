import { describe, it, expect } from 'vitest';
import {
  ARCHER_HOLD_RULES,
  ARCHER_ONCE_RULES,
  ARCHER_REPEAT_RULES,
  FIELD_RULES,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { checkpoint, validCheckpoint } from '../apps/web/src/recovery.js';
import { startConfig, schedule } from '../tools/profiles/archer-battles.js';
import {
  recordPressEntry,
  emptyQuiverClearZ,
  compatiblePressEntry,
  enableEmptyQuiverClear,
} from '../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { mapOrder, readArcherOrderFacts, sectorName } from '../apps/web/src/command/commandTree.js';

describe('A single push per accepted archer order', () => {
  it('blocks renewed forward motion only for a fulfilled order, clearing on a new order or player lock', () => {
    const cfg = startConfig(schedule()[9]);
    cfg.mission!.commandRules = ARCHER_ONCE_RULES;
    const w = new BattleSimulation(cfg, false);
    const state = w.mission!.current;
    const i = w.formations.findIndex((f) => f.id === 'side1_4');
    const group = state.groups[i],
      field = group.field!;
    const ctx = () => ({
      formation: 'side1_4',
      contributing: false,
      zoneZ: 0,
      order: field.order,
      pressEntryTick: field.pressEntryTick,
    });
    const aim = () => emptyQuiverClearZ(w, 'bow', -56, 0, -1, 64, ctx());
    expect(() => enableEmptyQuiverClear(w)).toThrow(/Fixed/);
    Object.assign(field.order, {
      tick: 20,
      issuer: { slot: 0, duty: 'press', tactic: 'drive' },
      task: 'secure',
      method: 'push',
    });
    group.active = 100;
    field.inside = 61;
    recordPressEntry(state);
    expect(aim()).toBe(-12);
    field.inside = 62;
    recordPressEntry(state);
    expect(field.pressEntryTick).toBe(20);
    field.inside = 0;
    recordPressEntry(state);
    expect(aim()).toBe(-56);
    expect(compatiblePressEntry(group, ARCHER_ONCE_RULES, 33)).toBe(true);
    for (const old of [FIELD_RULES, ARCHER_HOLD_RULES, ARCHER_REPEAT_RULES] as const)
      expect(compatiblePressEntry(group, old, 33)).toBe(false);
    field.order.tick = 120;
    expect(aim()).toBe(-12);
    recordPressEntry(state);
    expect(field).not.toHaveProperty('pressEntryTick');
    field.inside = 63;
    recordPressEntry(state);
    expect(field.pressEntryTick).toBe(120);
    group.lock = 'hold';
    recordPressEntry(state);
    expect(field).not.toHaveProperty('pressEntryTick');
  });

  it('reproduces the Ridge reversal even when both groups have the same survivors', () => {
    for (const once of [false, true]) {
      const cfg = startConfig(schedule()[254]);
      cfg.mission!.commandRules = once ? ARCHER_ONCE_RULES : ARCHER_REPEAT_RULES;
      const w = new BattleSimulation(cfg, false);
      const i = w.formations.findIndex((f) => f.id === 'side0_4');
      while (w.tick < 8400 && w.winnerArmyId < 0) {
        w.step();
        if (w.tick === 5933) {
          expect(w.formations[i].aliveCount).toBe(149);
          expect(w.mission!.current.groups[i].field!.inside).toBe(once ? 91 : 103);
        }
      }
      expect(w.tick).toBe(8400);
      expect(w.winnerArmyId).toBe(once ? 1 : 0);
      expect(w.mission!.current.score.controlTicks).toEqual(once ? [1091, 1557] : [2245, 1455]);
    }
  }, 180000);

  for (const once of [true, false])
    it(
      'matches Neon’s Valley outcome and preserves the order through reload for ' +
        (once ? 'one push' : 'repeated pushes'),
      () => {
        const cfg = startConfig(schedule()[9]);
        cfg.mission!.commandRules = once ? ARCHER_ONCE_RULES : ARCHER_REPEAT_RULES;
        const w = new BattleSimulation(cfg, false);
        const i = w.formations.findIndex((f) => f.id === 'side1_4');
        const advance = (game: BattleSimulation, to: number) => {
          while (game.tick < to && game.winnerArmyId < 0) game.step();
        };
        advance(w, 7713);
        const g = w.mission!.current.groups[i];
        expect([w.tick, g.field!.order.tick, g.field!.inside, w.formations[i].aliveCount]).toEqual([
          7713, 7220, 44, 73,
        ]);
        expect(g.field!.pressEntryTick).toBe(once ? 7220 : undefined);
        expect(mapOrder(w, i, 0)).toBe('');
        expect(mapOrder(w, i, 1).includes('Push completed')).toBe(once);
        expect(readArcherOrderFacts(w, i, 1, sectorName)?.orderedTick).toBe(7220);
        const saved = structuredClone(checkpoint(w));
        expect(validCheckpoint(saved)).toBe(true);
        const resumed = new BattleSimulation(saved.scenario, false);
        const bad = structuredClone(saved.snapshot);
        bad.mission!.groups[i].field!.pressEntryTick = once ? 7120 : 7220;
        expect(() => resumed.resumeMission(bad)).toThrow(/archer order/);
        resumed.resumeMission(saved.snapshot);
        expect(resumed.getStateDigest()).toBe(w.getStateDigest());
        for (const tick of [7714, 8113, 8400]) {
          advance(resumed, tick);
          advance(w, tick);
          expect(resumed.getStateDigest()).toEqual(w.getStateDigest());
          if (tick === 8113) expect(w.formations[i].aliveCount).toBe(once ? 63 : 51);
        }
        expect(w.tick).toBe(8400);
        expect(w.winnerArmyId).toBe(1);
        expect(w.mission!.current.score.controlTicks).toEqual([1435, 1938]);
        expect(
          [0, 1].map((side) =>
            w.formations.filter((f) => f.armyId === side).reduce((n, f) => n + f.aliveCount, 0),
          ),
        ).toEqual(once ? [565, 421] : [568, 414]);
      },
      180000,
    );
});
