import { beforeAll, describe, it, expect } from 'vitest';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import {
  FIELD_RULES,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  requestReview,
  type RecordedDirective,
} from '@battlelab/scenario-schema';
import { TakeCommandController } from '../apps/web/src/command/TakeCommandController.js';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';
import { fieldScenario, readFieldGame } from '../apps/web/src/livemap/fieldGames.js';

const setup = (orders: RecordedDirective[] = []) => {
  const game = fieldScenario('edge');
  game.mission!.orders = orders;
  return game;
};
const create = (orders: RecordedDirective[] = []) =>
  new BattleSimulation(parseScenarioJson(serializeScenario(setup(orders))).value!, false);
const until = (w: BattleSimulation, t: number) => {
  while (w.tick < t) w.step();
};
const s = (w: BattleSimulation) => w.mission!.current;
const team = (w: BattleSimulation) => s(w).generalDecision!.sides[0].chain!;
// The general-purpose digest includes the full scenario and future player tape.
const liveState = (w: BattleSimulation) => digestState([w.captureSnapshot(), w.maxHp, w.formations]);
const request: RecordedDirective = { tick: 520, group: 'side0_3', order: 'ask-near' };
type Snapshot = ReturnType<BattleSimulation['captureSnapshot']>;
let earlier: Snapshot, prefix: Snapshot;
function from(snap: Snapshot, orders: RecordedDirective[] = []) {
  const w = create(orders);
  w.resumeMission(structuredClone(snap));
  return w;
}
beforeAll(() => {
  const w = create();
  until(w, 420);
  earlier = w.captureSnapshot();
  until(w, 519);
  prefix = w.captureSnapshot();
});
describe('One review at the field command post', () => {
  it('requires an existing hierarchy, compatible rules, a proper recipient and time for one review', () => {
    expect(readFieldGame('edge')).toBe('edge');
    expect(() => readFieldGame('toString')).toThrow();
    expect([21, 119, 120, 121, 519, 520, 521].map(requestReview)).toEqual([
      120, 120, 120, 220, 520, 520, 620,
    ]);
    const game = setup([request]);
    expect(game.mission!.commandRules).toBe(FIELD_RULES);
    expect(validateScenario(game).ok).toBe(true);
    for (const tick of [20, 3521, 3600])
      expect(validateScenario(setup([{ ...request, tick }])).ok).toBe(false);
    game.mission!.commandRules = 'profiles-v7';
    expect(validateScenario(game).ok).toBe(false);
    game.mission!.commandRules = FIELD_RULES;
    game.mission!.generals![0] = 'fair';
    expect(validateScenario(game).ok).toBe(false);
    const w = create();
    expect(w.mission!.queue(w, 2, 'ask-near')).toBe(false);
    const live = from(prefix),
      adapter = new MatchContinuityAdapter();
    adapter.setUiState({ controlledSide: 1 });
    expect(adapter.issueOrder(live, request.group, 'ask-near').ok).toBe(false);
    expect(live.mission!.spec.orders).toEqual([]);
  });
  it('uses a public player instruction without changing the General, opponent, model memory or control authority', () => {
    const a = from(prefix),
      b = from(prefix, [request]);
    expect(a.getStateDigest()).not.toEqual(b.getStateDigest());
    expect(liveState(a)).toEqual(liveState(b));
    a.step();
    b.step();
    expect(s(b).fieldOrders).toEqual([
      { source: 0, tick: 520, unit: 2, slot: 2, status: 'accepted', request: 'ask-near', normal: 'combine' },
    ]);
    expect(team(b).directive).toBe(team(a).directive);
    expect(team(b).transfers).toEqual(team(a).transfers);
    expect(team(b).memory).toEqual(team(a).memory);
    for (const [slot, c] of team(a).commanders.entries()) {
      const revised = team(b).commanders[slot];
      expect(revised.memory).toEqual(c.memory);
      if (slot !== 2) expect(revised).toEqual(c);
    }
    expect(s(b).generalDecision!.sides[1]).toEqual(s(a).generalDecision!.sides[1]);
    expect(team(b).commanders[2].tactic).toBe('near');
    const order = (w: BattleSimulation) => s(w).groups[2].field!.order;
    expect(order(b).method).toBe('brace');
    expect(order(b).z - order(a).z).toBeCloseTo(17.28, 6);
    expect(s(b).groups[2].lock).toBeNull();
    until(a, 544);
    until(b, 544);
    const distance = () =>
      Math.hypot(
        a.formations[2].centroidX - b.formations[2].centroidX,
        a.formations[2].centroidZ - b.formations[2].centroidZ,
      );
    expect(distance()).toBeLessThanOrEqual(0.01);
    a.step();
    b.step();
    expect(distance()).toBeGreaterThan(0.01);
    until(b, 620);
    expect(s(b).fieldOrders).toHaveLength(1);
  });
  it('records an actual panel request while waiting, restores before and after execution and rejects mismatched receipts', () => {
    const w = from(earlier);
    const ctrl = new TakeCommandController();
    ctrl.setPlayMode('play-0', w);
    expect(ctrl.selectGroup(request.group, false, w)).toBe(true);
    const [receipt] = ctrl.issueOrder(w, request.order, {
      queueOrder: (i, order) => w.mission!.queue(w, i, order),
    });
    expect(receipt.status).toBe('pending');
    until(w, 470);
    ctrl.sync(w);
    expect(receipt.status).toBe('pending');
    expect(s(w).fieldOrders).toBeUndefined();
    const tape = w.mission!.spec.orders;
    const replay = from(w.captureSnapshot(), tape);
    until(replay, 520);
    until(w, 520);
    ctrl.sync(w);
    expect(receipt.status).toBe('achieved');
    expect(w.getStateDigest()).toBe(replay.getStateDigest());
    const saved = w.captureSnapshot();
    expect(from(saved, tape).getStateDigest()).toBe(w.getStateDigest());
    for (const kind of ['missing', 'wrong', 'issuer', 'early', 'side', 'duplicate', 'skipped']) {
      const bad = structuredClone(saved);
      const orders = bad.mission!.fieldOrders!;
      if (kind === 'missing') delete bad.mission!.fieldOrders;
      if (kind === 'wrong') orders[0].request = 'ask-drive';
      if (kind === 'issuer') orders[0].slot = 28;
      if (kind === 'early') orders[0].tick = 420;
      if (kind === 'side') orders[0].unit = 12;
      if (kind === 'duplicate') orders.push(orders[0]);
      if (kind === 'skipped') bad.mission!.delivered = 0;
      expect(() => from(bad, tape)).toThrow();
    }
  });
  it('refuses a missing option, honors a direct lock and skips a canceled request after handback', () => {
    const no = from(prefix, [{ ...request, order: 'ask-rotate' }]);
    const base = from(prefix);
    no.step();
    base.step();
    expect(s(no).fieldOrders![0].status).toBe('refused');
    expect(team(no)).toEqual(team(base));
    const locked = from(prefix, [request, { ...request, order: 'hold' }]);
    locked.step();
    expect(s(locked).fieldOrders![0].status).toBe('manual');
    expect(s(locked).groups[2].lock).toBe('hold');
    expect(locked.mission!.queue(locked, 2, request.order)).toBe(false);
    const canceled = from(prefix, [request, { ...request, order: 'hold' }, { ...request, order: 'release' }]);
    canceled.step();
    expect(s(canceled).groups[2].lock).toBeNull();
    expect(s(canceled).fieldOrders![0].status).toBe('manual');
  });
  it('retains the last 64 replies in delivery order across armies and rejects an edited sequence', () => {
    const tape = Array.from({ length: 70 }, (_, i) => ({
      ...request,
      group: i % 2 ? 'side0_3' : 'side1_3',
    }));
    const w = from(prefix, tape);
    w.step();
    const rows = s(w).fieldOrders!;
    expect(rows.map((r) => r.source)).toEqual(tape.slice(6).map((_, i) => i + 6));
    expect(rows.slice(0, -2).every((r) => r.status === 'superseded')).toBe(true);
    expect(rows.at(-1)).toMatchObject({ source: 69, status: 'accepted', unit: 2 });
    const snapshot = w.captureSnapshot();
    expect(from(snapshot, tape).getStateDigest()).toBe(w.getStateDigest());
    snapshot.mission!.fieldOrders!.reverse();
    expect(() => from(snapshot, tape)).toThrow();
  });
  it('honors the last request per commander, ignores future orders and never borrows from an adjacent review', () => {
    const last = { ...request, group: 'side0_7' };
    const batch: RecordedDirective[] = [{ ...request, order: 'ask-combine' }, last];
    const one = from(prefix, batch),
      future = from(prefix, [...batch, { ...request, tick: 521 }]);
    one.step();
    future.step();
    expect(s(one).fieldOrders!.map((r) => r.status)).toEqual(['superseded', 'accepted']);
    expect(one.getStateDigest()).not.toEqual(future.getStateDigest());
    expect(liveState(one)).toEqual(liveState(future));
    until(future, 619);
    expect(s(future).fieldOrders).toHaveLength(2);
    future.step();
    expect(s(future).fieldOrders!.at(-1)).toMatchObject({ tick: 620, source: 2 });
  });
});
