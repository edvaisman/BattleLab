import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { Directive } from '@battlelab/scenario-schema';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { buildOrderBookmarks, OrderBookmarkObserver } from '../apps/web/src/timeline/orders/index.js';

function start(...orders: Directive[]) {
  const s = loadGame('v3_district')!;
  s.mission!.generals = ['neural-v2', 'command-rules'];
  s.mission!.orders = orders.map((order) => ({ tick: 1, group: s.formations[0].id, order }));
  const sim = new BattleSimulation(s, true);
  const observer = new OrderBookmarkObserver();
  const read = () => buildOrderBookmarks({ sim, visibleSide: 0, observer }).bookmarks;
  const tape = () =>
    read()
      .filter((r) => r.source === 'tape')
      .sort((a, b) => a.sequenceIndex - b.sequenceIndex);
  const step = () => {
    sim.step();
    observer.observe(sim);
  };
  return { sim, observer, step, read, tape };
}

it('does not turn a delivery cursor into proof when the runtime log is missing', () => {
  const { sim, observer, tape } = start('hold');
  sim.step();
  expect(sim.mission!.current.delivered).toBe(1);
  sim.mission!.current.entries.length = 0;
  observer.observe(sim);
  expect(tape()[0].status).toBe('tape-only');
});

it('does not mistake an autonomous update at the same tick for an applied player instruction', () => {
  const { sim, observer, tape } = start('hold');
  sim.step();
  const entry = sim.mission!.current.entries.find((r) => r.group === 0 && r.kind === 'order')!;
  sim.mission!.current.entries = [{ ...entry, text: 'Advance · Move to assigned ground' }];
  observer.observe(sim);
  expect(tape()[0].status).toBe('tape-only');
});

it('keeps a real same-tick withdrawal separate from the subsequent rejected order and ignored release', () => {
  const { sim, step, tape } = start('hold', 'hold', 'leave', 'join', 'release');
  step();
  expect(sim.mission!.current.delivered).toBe(5);
  expect(tape().map((r) => r.status)).toEqual(['applied', 'applied', 'applied', 'rejected', 'tape-only']);
});

it('preserves work at the fork itself and discards physical observations from the abandoned future', () => {
  const { sim, step, tape, read, observer } = start('join');
  const orders = sim.mission!.spec.orders;
  orders.push({ tick: 140, group: sim.formations[0].id, order: 'hold' });
  while (sim.tick < 80) step();
  expect(tape()[0].physicalTick).toBeGreaterThan(1);
  sim.seek(1);
  const before = structuredClone(orders);
  sim.branchHere();
  observer.recordBranchCancellation(1, before, 'Initial', sim);
  observer.observe(sim);
  expect(
    read()
      .filter((r) => r.status === 'canceled-by-branch')
      .map((r) => r.tick),
  ).toEqual([140]);
  expect(tape().map((r) => r.status)).toEqual(['applied']);
  expect(tape()[0].physicalTick).toBeUndefined();
});

it('attributes motion only to the last accepted order for the group', () => {
  const { sim, step, tape } = start('hold', 'join');
  while (sim.tick < 45) step();
  const [first, last] = tape();
  expect([first.status, last.status]).toEqual(['applied', 'applied']);
  expect(last.physicalTick).toBeGreaterThan(1);
  expect(first.physicalTick).toBeUndefined();
});

it('does not infer a response from a position recorded later than the replay cursor', () => {
  const { sim, observer, tape } = start('join');
  while (sim.tick < 100) sim.step();
  observer.observe(sim);
  expect(tape()[0].physicalTick).toBeUndefined();
  sim.seek(2);
  observer.observe(sim);
  expect(tape()[0].physicalTick).toBeUndefined();
});

it('never links a later field event to a rejected command', () => {
  const { sim, step, read } = start();
  while (sim.tick < 21) step();
  const s = sim.mission!.current;
  const rec = s.generalDecision!.sides[0].chain!.lastOrders[0];
  expect(rec).toBeDefined();
  rec.accepted = false;
  s.command!.history.push({ tick: 21, group: rec.groupIndex, kind: 'act', text: 'New movement' });
  const row = read().find(
    (b) => b.source === 'chain' && b.status === 'rejected' && b.groupIndex === rec.groupIndex,
  );
  expect(row).toBeDefined();
  expect(row!.physicalTick).toBeUndefined();
});

it('bounds the entire list even when the saved orders use every display row', () => {
  const { sim, step, observer } = start('hold');
  while (sim.tick < 30) step();
  const limited = (maxBookmarks: number) => buildOrderBookmarks({ sim, observer, maxBookmarks }).bookmarks;
  expect(limited(50).length).toBeGreaterThan(1);
  expect(limited(1).map((x) => x.source)).toEqual(['tape']);
  expect(limited(0)).toEqual([]);
});
