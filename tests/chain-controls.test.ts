import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { TakeCommandController } from '../apps/web/src/command/TakeCommandController.js';
import { execution, orderStatus, sectorName, unitCommand } from '../apps/web/src/command/commandTree.js';
import { buildBattleTimeline } from '../apps/web/src/timeline/BattleTimelineModel.js';

function district() {
  const setup = loadGame('v3_district')!;
  setup.mission!.generals = ['command-rules', 'command-rules'];
  const sim = new BattleSimulation(setup, false);
  while (sim.tick < 20) sim.step();
  return sim;
}
describe('Review and take over a command', () => {
  it('identifies the command that issued each new order in the review and group view', () => {
    const sim = district();
    const state = sim.mission!.current;
    for (const side of [0, 1] as const) {
      const c = state.generalDecision!.sides[side].chain!;
      expect(c.lastOrders.length).toBe(4);
      for (const r of c.lastOrders) {
        expect(unitCommand(sim, r.groupIndex)).toContain(sectorName(sim, side, r.slot));
        expect(unitCommand(sim, r.groupIndex)).toContain('Tick 20');
      }
    }
    const rows = buildBattleTimeline({ sim }).entries.filter((e) => e.isLatestOnly);
    expect(rows.filter((e) => e.observedChange.includes('4 transfers'))).toHaveLength(2);
  });
  it('distinguishes a delegated task from space, reserve and local movement', () => {
    const sim = district(),
      side = sim.mission!.current.generalDecision!.sides[0];
    const j = side.chain!.lastOrders[0].groupIndex;
    const f = sim.formations[j],
      g = sim.mission!.current.groups[j];
    f.movement.phase = 'waiting';
    expect(unitCommand(sim, j)).toContain('ordered');
    expect(unitCommand(sim, j)).toContain('Now waiting for space');
    f.movement.phase = 'advance';
    g.stuck = false;
    expect(unitCommand(sim, j)).toContain('Now advancing');
    g.released = false;
    f.movement.phase = 'waiting';
    expect(execution(sim, j)).toBe('in reserve');
  });
  it('selects an allied roster once and sends the normal player orders with per-unit receipts', () => {
    const sim = district(),
      ctrl = new TakeCommandController();
    expect(ctrl.selectCommand(0, sim)).toBeUndefined();
    ctrl.setPlayMode('play-1');
    const members = ctrl.commandMembers(1, sim),
      before = sim.getStateDigest();
    expect(members).toHaveLength(5);
    expect(ctrl.selectCommand(1, sim)).toBe(members[0]);
    expect([...ctrl.selectedIds]).toEqual(members.map((i) => sim.formations[i].id));
    expect(members.every((i) => sim.formations[i].armyId === 1)).toBe(true);
    expect(sim.getStateDigest()).toBe(before);
    const saved = [...ctrl.selectedIds];
    const receipts = ctrl.issueOrder(sim, 'hold', {
      queueOrder: (idx, order) => sim.mission!.queue(sim, idx, order),
    });
    expect(receipts).toHaveLength(5);
    while (sim.tick < 40) {
      sim.step();
      ctrl.sync(sim);
    }
    expect(ctrl.commandMembers(1, sim)).toEqual([]);
    expect(ctrl.selectCommand(1, sim)).toBeUndefined();
    expect([...ctrl.selectedIds]).toEqual(saved);
    for (const i of members) {
      const g = sim.mission!.current.groups[i];
      expect(g.lock).toBe('hold');
      expect(g.field!.order.issuer).toBeUndefined();
      expect(unitCommand(sim, i)).toContain('Player control');
    }
    while (sim.tick < 120) sim.step();
    expect([...ctrl.selectedIds]).toEqual(saved);
    expect(sim.mission!.current.generalDecision!.sides[1].chain!.unavailable).toEqual(
      expect.arrayContaining(members),
    );
    ctrl.setPlayMode('play-0');
    expect(ctrl.selectedIds.size).toBe(0);
    expect(ctrl.commandMembers(9, sim)).toEqual([]);
  });
});

it('reads relief, replacement and failed progress from the current frame without changing decisions', () => {
  const sim = district();
  const side = sim.mission!.current.generalDecision!.sides[0].chain!;
  const r = side.lastOrders[0],
    i = r.groupIndex,
    other = side.lastOrders[1].groupIndex;
  const g = sim.mission!.current.groups[i],
    field = g.field!;
  const before = sim.getStateDigest();
  orderStatus(sim, i);
  expect(sim.getStateDigest()).toBe(before);
  g.stuck = true;
  expect(orderStatus(sim, i)).toContain('progress check failed');
  g.stuck = false;
  field.order.partner = other;
  field.order.task = 'rally';
  expect(orderStatus(sim, i)).toContain('Waiting for ' + sim.formations[other].name);
  field.handedOver = true;
  field.reliefArrived = sim.tick;
  expect(orderStatus(sim, i)).toBe('Relief arrived at tick 20');
  field.order.task = 'secure';
  field.order.tick = 120;
  expect(orderStatus(sim, i)).toContain('Superseded the order from tick 20');
  g.lock = 'hold';
  expect(orderStatus(sim, i)).toBe('');
});
