import { beforeAll, describe, expect, it } from 'vitest';
import {
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  REINFORCE_ORDERS,
  type RecordedDirective,
} from '@battlelab/scenario-schema';
import { BattleSimulation, digestState, type Reinforcement } from '@battlelab/simulation-core';
import { observeReinforcements, respondToCalls } from '../packages/simulation-core/src/v3/reinforcement.js';
import { PostControl, comparePosts } from '../apps/web/src/livemap/postControl.js';
import { buildOrderBookmarks } from '../apps/web/src/timeline/orders/index.js';
import { describeCall } from '../apps/web/src/command/reinforcement.js';
import { TakeCommandController } from '../apps/web/src/command/TakeCommandController.js';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';
import { directStep, directStop, directResult } from '../apps/web/src/livemap/directStep.js';
import { fieldScenario, readFieldGame } from '../apps/web/src/livemap/fieldGames.js';

const plan: RecordedDirective = { tick: 521, group: 'side0_9', order: 'reinforce-center' };
const s = (w: BattleSimulation) => w.mission!.current;
const receipt = (w: BattleSimulation) => s(w).reinforcements![0];
const group = (w: BattleSimulation) => s(w).groups[8];
type Snap = ReturnType<BattleSimulation['captureSnapshot']>;
function scenario(orders: RecordedDirective[] = []) {
  const game = fieldScenario('signal');
  game.mission!.orders = structuredClone(orders);
  return game;
}
function start(orders: RecordedDirective[] = [], history = false) {
  const parsed = parseScenarioJson(serializeScenario(scenario(orders)));
  if (!parsed.ok) throw Error(JSON.stringify(parsed.errors));
  return new BattleSimulation(parsed.value!, history);
}
function resume(snap: Snap, orders = [plan], history = false) {
  const w = start(orders, history);
  w.resumeMission(structuredClone(snap));
  return w;
}
function until(w: BattleSimulation, tick: number) {
  while (w.tick < tick && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(tick);
}
let begin: Snap, waiting: Snap, called: Snap, sent: Snap, arrived: Snap;
beforeAll(() => {
  const w = start([plan]);
  until(w, 520);
  begin = w.captureSnapshot();
  until(w, 521);
  waiting = w.captureSnapshot();
  until(w, 1137);
  called = w.captureSnapshot();
  until(w, 1138);
  sent = w.captureSnapshot();
  until(w, 1903);
  arrived = w.captureSnapshot();
}, 120000);

describe('Sending help on a friendly loss signal', () => {
  it('requires the right field, time, seat and version, with no silent rewrite of an old replay', () => {
    expect(readFieldGame('signal')).toBe('signal');
    expect(readFieldGame('cost')).toBe('cost');
    for (const order of REINFORCE_ORDERS)
      expect(validateScenario(scenario([{ ...plan, order }])).ok).toBe(true);
    const old = scenario([plan]);
    old.mission!.commandRules = 'profiles-v7';
    expect(validateScenario(old).ok).toBe(false);
    const elsewhere = fieldScenario('wing');
    elsewhere.mission!.orders = [plan];
    expect(validateScenario(elsewhere).ok).toBe(false);
    expect(validateScenario(scenario([{ ...plan, tick: 3600 }])).ok).toBe(false);
    expect(validateScenario(scenario([{ ...plan, order: 'hold' }, plan])).ok).toBe(false);
    const api = new MatchContinuityAdapter(),
      w = resume(begin, []);
    api.setUiState({ controlledSide: 1 });
    expect(api.issueOrder(w, plan.group, plan.order).ok).toBe(false);
    api.setUiState({ controlledSide: 0 });
    expect(api.describeCapabilities(w).legalDirectives).toEqual(
      expect.arrayContaining([...REINFORCE_ORDERS]),
    );
    expect(api.issueOrder(w, plan.group, plan.order).ok).toBe(true);
    expect(api.issueOrder(w, plan.group, plan.order).ok).toBe(false);
    expect(w.mission!.queue(w, 8, 'reinforce-west')).toBe(false);
    w.step();
    expect(api.issueOrder(w, plan.group, plan.order).ok).toBe(false);
    expect(w.mission!.spec.orders).toEqual([plan]);
    expect(w.getStateDigest()).toBe(resume(waiting).getStateDigest());
    const forbidden = new BattleSimulation(fieldScenario('wing'), false);
    expect(forbidden.mission!.queue(forbidden, 8, 'reinforce-center')).toBe(false);
  });
  it('keeps the commander in charge until the call, then counts people at the post instead of the assignment', () => {
    const w = resume(begin, []),
      ctrl = new TakeCommandController();
    expect(directStop(start(), 'signal')).toBe(520);
    expect(directStep(w, 'signal').actions.map((a) => a.order)).toEqual([
      'reinforce-center',
      'supply-center',
    ]);
    ctrl.setPlayMode('play-0', w);
    expect(ctrl.selectGroup(plan.group, false, w)).toBe(true);
    const [row] = ctrl.issueOrder(w, plan.order, { queueOrder: (i, o) => w.mission!.queue(w, i, o) });
    expect(row.status).toBe('pending');
    expect(directStep(w, 'signal').proceed).toBe('Continue');
    const frames = [waiting, called, sent, arrived];
    const expected = ['waiting', 'called', 'sent', 'arrived'];
    for (const [i, snap] of frames.entries()) {
      until(w, snap.tick);
      ctrl.sync(w);
      expect(receipt(w).status).toBe(expected[i]);
      expect(row.status).toBe(['pending', 'pending', 'accepted', 'achieved'][i]);
      expect(group(w).lock).toBe(i < 2 ? null : 'join');
      expect(describeCall(w, 1, receipt(w))).toBe('');
      expect(row.reason).toBe(describeCall(w, 0, receipt(w)));
      expect(w.getStateDigest()).toBe(resume(snap).getStateDigest());
      if (i === 1) {
        expect(receipt(w).signal).toEqual({ tick: 1137, unit: 1, left: 159, inside: 159 });
        expect(directStep(w, 'signal').actions[0].label).toBe('Cancel plan');
      }
      if (i === 2) {
        expect(group(w)).toMatchObject({ post: 1, since: 1138 });
        expect(group(w).field!.inside).toBeLessThan(100);
      }
    }
    expect(row.resolvedTick).toBe(1903);
    expect(row.reason).toContain('101 of 200');
    expect(directResult(w, 'signal').title).toBe('Wait for losses');
    expect(w.mission!.spec.orders).toEqual([plan]);
  }, 120000);
  it('prioritizes a later direct command, even at dispatch, and permits a clean handback or change of plan', () => {
    for (const order of ['hold', 'release', 'reinforce-east'] as const) {
      const w = resume(called);
      expect(w.mission!.queue(w, 8, order)).toBe(true);
      w.step();
      expect(receipt(w)).toMatchObject({ status: 'cancelled', at: 1138 });
      expect(group(w).lock).toBe(order === 'hold' ? 'hold' : null);
      if (order === 'hold') expect(w.mission!.queue(w, 8, 'reinforce-west')).toBe(false);
      if (order === 'reinforce-east')
        expect(s(w).reinforcements![1]).toMatchObject({ post: 2, status: 'waiting' });
      expect(resume(w.captureSnapshot(), w.mission!.spec.orders).getStateDigest()).toBe(w.getStateDigest());
    }
    const w = resume(begin, []);
    expect(w.mission!.queue(w, 8, 'reinforce-center')).toBe(true);
    expect(w.mission!.queue(w, 8, 'hold')).toBe(true);
    w.step();
    expect(receipt(w).status).toBe('cancelled');
    expect(group(w).lock).toBe('hold');
    expect(resume(w.captureSnapshot(), w.mission!.spec.orders).getStateDigest()).toBe(w.getStateDigest());
    const underway = resume(sent);
    expect(underway.mission!.queue(underway, 8, 'release')).toBe(true);
    underway.step();
    expect(receipt(underway).status).toBe('interrupted');
    expect(group(underway).lock).toBeNull();
    expect(resume(underway.captureSnapshot(), underway.mission!.spec.orders).getStateDigest()).toBe(
      underway.getStateDigest(),
    );
  });
  it('compares public post history to the earlier finish and discards abandoned ticks', () => {
    const record = new PostControl(1);
    const west = [{ leader: 0 }, { leader: 1 }],
      middle = [{ leader: -1 }, { leader: 0 }];
    record.capture(1, west);
    record.capture(2, west);
    const saved = record.complete(2)!;
    record.truncate(1);
    expect(record.complete(2)).toBeUndefined();
    record.capture(2, middle);
    record.capture(3, middle);
    const results = new Map([['Wait for losses', record.complete(3)!]]);
    expect(comparePosts(results)).toBe('');
    results.set('Delegated', saved);
    expect(comparePosts(results)).toContain('through 0:00.10\nTime held · West −0.05s · Center +0.05s');
    const short = new PostControl(1);
    short.capture(2, middle);
    expect(short.complete(2)).toBeUndefined();
  });
  it('shows the first real arrival in the timeline without claiming motion during standby', () => {
    for (const [frame, statusLabel] of [
      [waiting, 'Waiting for losses'],
      [called, 'Help requested'],
      [sent, 'Sent'],
      [arrived, 'Half arrived'],
    ] as const) {
      const sim = resume(frame);
      const list = (visibleSide: 0 | 1) =>
        buildOrderBookmarks({ sim, visibleSide }).bookmarks.filter((b) => b.source === 'tape');
      expect(list(1)).toHaveLength(0);
      expect(list(0)).toHaveLength(1);
      const row = list(0)[0];
      expect(row.statusLabel).toEqual(statusLabel);
      expect(row.physicalTick).toBe(frame === arrived ? 1903 : undefined);
      expect(row.sourceDetail).toBe(describeCall(sim, 0, receipt(sim)));
    }
    const sim = resume(begin, []);
    sim.mission!.queue(sim, 8, 'reinforce-center');
    sim.mission!.queue(sim, 8, 'hold');
    sim.step();
    const tape = buildOrderBookmarks({ sim, visibleSide: 0 }).bookmarks.filter((b) => b.source === 'tape');
    expect(tape.map((b) => b.statusLabel).sort()).toEqual(['Applied', 'Cancelled']);
  });
  it('forks the retained game before dispatch and forgets the discarded future', () => {
    const w = resume(called, [plan], true);
    w.step();
    expect(receipt(w).status).toBe('sent');
    w.seek(1137);
    expect(receipt(w).status).toBe('called');
    expect(w.mission!.queue(w, 8, 'hold')).toBe(true);
    w.step();
    expect(receipt(w).status).toBe('cancelled');
    expect(group(w).lock).toBe('hold');
    expect(w.mission!.spec.orders).toEqual([plan, { tick: 1138, group: plan.group, order: 'hold' }]);
    const b = resume(called, w.mission!.spec.orders);
    b.step();
    expect(w.getStateDigest()).toBe(b.getStateDigest());
  });
  it('uses the exact one-fifth loss and half-present thresholds, ignoring enemy positions, the responder and absent allies', () => {
    const w = resume(waiting);
    const state = s(w);
    for (const g of state.groups) g.post = 0;
    function set(index: number, left: number, inside: number) {
      const g = state.groups[index];
      g.post = 1;
      g.released = true;
      g.field!.inside = inside;
      w.formations[index].aliveCount = left;
    }
    set(8, 100, 100);
    const enemy = w.formations.find((f) => f.armyId === 1)!;
    set(enemy.index, 1, 1);
    set(1, 161, 161);
    const observe = () => observeReinforcements(w, state);
    observe();
    expect(receipt(w).status).toBe('waiting');
    const prior = digestState(receipt(w));
    enemy.centroidZ += 200;
    enemy.isRouting = true;
    observe();
    expect(digestState(receipt(w))).toBe(prior);
    set(1, 160, 79);
    observe();
    expect(receipt(w).status).toBe('waiting');
    set(1, 160, 80);
    w.formations[1].isRouting = true;
    observe();
    expect(receipt(w).status).toBe('waiting');
    w.formations[1].isRouting = false;
    observe();
    expect(receipt(w)).toMatchObject({
      status: 'called',
      signal: { tick: 521, unit: 1, left: 160, inside: 80 },
    });
  });
  it('sends nothing when already in place or unavailable and never treats deaths en route as arrivals', () => {
    for (const status of ['covered', 'refused'] as const) {
      const w = resume(sent);
      const state = s(w);
      state.reinforcements = structuredClone(called.mission!.reinforcements);
      const g = group(w);
      g.lock = null;
      g.field!.inside = 100;
      if (status === 'refused') w.formations[8].isRouting = true;
      respondToCalls(w, state, () => {
        throw Error('unexpected dispatch');
      });
      expect(receipt(w).status).toBe(status);
      expect(receipt(w).sent).toBeUndefined();
    }
    const w = resume(sent),
      state = s(w);
    w.formations[8].aliveCount = 110;
    group(w).field!.inside = 99;
    observeReinforcements(w, state);
    expect(receipt(w).status).toBe('sent');
    state.score.reason = 'control-target';
    observeReinforcements(w, state);
    expect(receipt(w).status).toBe('expired');
  });
  it('rejects fabricated orders, losses, commitments, and arrivals before mutating the running battle', () => {
    function rejects(snap: Snap, change: (r: Reinforcement, b: Snap) => void) {
      const b = structuredClone(snap);
      change(b.mission!.reinforcements![0], b);
      const live = start([plan]),
        prior = live.getStateDigest();
      expect(() => live.resumeMission(b)).toThrow(/Incompatible/);
      expect(live.getStateDigest()).toBe(prior);
    }
    rejects(waiting, (_, b) => {
      delete b.mission!.reinforcements;
    });
    rejects(waiting, (r) => (r.source = 3));
    rejects(waiting, (r) => (r.unit = 9));
    rejects(waiting, (r) => (r.post = 2));
    rejects(waiting, (_, b) => (b.mission!.groups[8].lock = 'hold'));
    rejects(waiting, (r) => {
      r.signal = { tick: 521, unit: 1, left: 120, inside: 120 };
      r.status = 'called';
    });
    rejects(called, (r) => (r.signal!.unit = 8));
    rejects(called, (r) => (r.signal!.unit = 11));
    rejects(called, (r) => r.signal!.tick--);
    rejects(called, (r) => (r.signal!.inside = 79));
    rejects(called, (r, b) => {
      r.signal!.inside = 158;
      b.mission!.groups[1].field!.inside = 158;
    });
    rejects(called, (r, b) => {
      r.signal!.left = 150;
      r.signal!.inside = 150;
      b.mission!.groups[1].field!.inside = 150;
      b.formations[1].aliveCount = 150;
    });
    rejects(called, (r) => {
      r.at = 521;
      r.status = 'waiting';
      delete r.signal;
    });
    rejects(sent, (r) => (r.sent = 201));
    rejects(sent, (_, b) => (b.mission!.groups[8].post = 2));
    rejects(sent, (_, b) => (b.mission!.groups[8].since = 100));
    rejects(arrived, (r) => (r.inside = 99));
    rejects(arrived, (r) => (r.inside = 201));
  }, 60000);
});
