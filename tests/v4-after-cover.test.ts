import { expect, it } from 'vitest';
import {
  convoyLive150,
  contestedRidge,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  coverInstruction,
  type Directive,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';

const guard = 'side0_rearguard';
const field = () => new BattleSimulation(convoyLive150(80000000), false);
const index = (w: BattleSimulation) => w.formations.find((f) => f.id === guard)!.index;
const group = (w: BattleSimulation) => w.mission!.current.groups[index(w)];
const send = (w: BattleSimulation, order: Directive) => w.mission!.queue(w, index(w), order);
const waiting = (w: BattleSimulation) =>
  coverInstruction(w.mission!.spec, guard, w.mission!.current.delivered, w.tick);
const until = (w: BattleSimulation, time: number) => {
  while (w.tick < time && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(time);
};
const resume = (w: BattleSimulation) => {
  const game = parseScenarioJson(serializeScenario(w.scenario)).value!;
  const copy = new BattleSimulation(game, false);
  copy.resumeMission(w.captureSnapshot());
  expect(copy.getStateDigest()).toBe(w.getStateDigest());
  return copy;
};

it('accepts a conditional route only for the rear guard, never on an unrelated mission or an active player lock', () => {
  const w = field();
  for (const game of [contestedRidge(), convoyLive150()]) {
    const other = new BattleSimulation(game, false);
    for (const f of other.formations.filter((f) => f.id !== guard)) {
      expect(other.mission!.queue(other, f.index, 'after-cover-west')).toBe(false);
    }
    game.mission!.orders = [{ tick: 2, group: game.formations[0].id, order: 'after-cover-west' }];
    expect(validateScenario(game).ok).toBe(false);
  }
  expect(send(w, 'hold')).toBe(true);
  expect(send(w, 'after-cover-east')).toBe(false);
  w.step();
  expect(group(w).lock).toBe('hold');
  expect(send(w, 'after-cover-east')).toBe(false);
  expect(send(w, 'release')).toBe(true);
  w.step();
  expect(send(w, 'after-cover-bridge')).toBe(true);
  w.step();
  expect(waiting(w)).toBe('cross-bridge');
  expect(group(w).lock).toBeNull();
});

it('supports replacement, cancellation and future instructions without acting on future intent', () => {
  const w = field();
  expect(send(w, 'after-cover-west')).toBe(true);
  expect(waiting(w)).toBeUndefined();
  w.step();
  expect(waiting(w)).toBe('cross-west');
  expect(send(w, 'after-cover-east')).toBe(true);
  expect(waiting(w)).toBe('cross-west');
  w.step();
  expect(waiting(w)).toBe('cross-east');
  const copy = resume(w);
  expect(send(copy, 'release')).toBe(true);
  copy.step();
  expect(waiting(copy)).toBeUndefined();
  expect(group(copy).lock).toBeNull();
  expect(waiting(w)).toBe('cross-east');
  expect(send(w, 'hold')).toBe(true);
  w.step();
  expect(waiting(w)).toBeUndefined();
  expect(group(w).lock).toBe('hold');
  expect(send(w, 'release')).toBe(true);
  w.step();
  expect(waiting(w)).toBeUndefined();
  expect(group(w).lock).toBeNull();
});

it('waits for 60 actual cover ticks, executes once, respects same-tick overrides and replays the decision', () => {
  const w = field();
  expect(send(w, 'after-cover-east')).toBe(true);
  const replay = new BattleSimulation(parseScenarioJson(serializeScenario(w.scenario)).value!, false);
  until(w, 1539);
  expect(w.convoy!.current.rearGuardHoldTicks).toBe(59);
  expect(group(w).lock).toBeNull();
  const restored = resume(w);
  w.step();
  restored.step();
  expect(w.convoy!.current.phase).toBe('WITHDRAW_EVAC');
  expect(group(w).lock).toBeNull();
  expect(send(w, 'after-cover-west')).toBe(false);
  for (const order of ['hold', 'release', 'cross-west'] as const) {
    const branch = resume(w);
    expect(send(branch, order)).toBe(true);
    until(branch, 1545);
    expect(group(branch).lock).toBe(order === 'release' ? null : order);
  }
  const final = resume(w);
  w.step();
  expect(group(w)).toMatchObject({ lock: 'cross-east', since: 1541, intent: 'join' });
  expect(w.mission!.current.delivered).toBe(1);
  expect(w.convoy!.current.playerOverrides).toHaveLength(1);
  const after = resume(w);
  for (const key of ['cross-west', 'after-cover-east'] as const) {
    const bad = w.captureSnapshot();
    bad.mission!.groups[index(w)].lock = key;
    expect(() => after.resumeMission(bad)).toThrow();
  }
  const late = w.captureSnapshot();
  late.mission!.groups[index(w)].since--;
  expect(() => after.resumeMission(late)).toThrow();
  until(w, 1555);
  for (const b of [restored, final, after, replay]) {
    until(b, 1555);
    expect(b.getStateDigest()).toBe(w.getStateDigest());
    expect(group(b).since).toBe(1541);
  }
}, 120000);
