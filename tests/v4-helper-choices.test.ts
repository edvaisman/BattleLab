import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';
import { describeCall } from '../apps/web/src/command/reinforcement.js';
import { directStep, directStop, directResult } from '../apps/web/src/livemap/directStep.js';
import { fieldScenario, readFieldGame } from '../apps/web/src/livemap/fieldGames.js';
import { PostControl, comparePosts, countResponders } from '../apps/web/src/livemap/postControl.js';
import { buildOrderBookmarks } from '../apps/web/src/timeline/orders/index.js';

function until(w: BattleSimulation, tick: number) {
  while (w.tick < tick && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(tick);
}
const tape = (sim: BattleSimulation, visibleSide: 0 | 1 = 0) =>
  buildOrderBookmarks({ sim, visibleSide }).bookmarks.filter((b) => b.source === 'tape');

function choose(key: 'riders' | 'gallop', pick: 0 | 1) {
  expect(readFieldGame(key)).toBe(key);
  const w = new BattleSimulation(fieldScenario(key), false);
  expect(directStop(w, key)).toBe(520);
  expect(directStep(w, key).actions.every((a) => !a.available)).toBe(true);
  until(w, 520);
  expect(directResult(w, key).title).toBe('Delegated');
  expect(directResult(w, key).remaining).toContain('Riders 100/100 · Spears 200/200');
  const step = directStep(w, key);
  expect(step.actions.map((a) => [a.group, a.label, a.available, a.order])).toEqual([
    ['side0_9', '200 spears', true, 'reinforce-center'],
    ['side0_10', '100 riders', true, 'reinforce-center'],
  ]);
  const { group, order } = step.actions[pick];
  const api = new MatchContinuityAdapter();
  api.setUiState({ controlledSide: 1 });
  expect(api.issueOrder(w, group, order).ok).toBe(false);
  api.setUiState({ controlledSide: 0 });
  expect(api.issueOrder(w, group, order).ok).toBe(true);
  const queued = directStep(w, key);
  expect(queued.actions.map((a) => a.selected)).toEqual([pick === 0, pick === 1]);
  expect(queued.actions.some((a) => a.available)).toBe(false);
  expect(queued.proceed).toBe('Continue');
  w.step();
  expect(w.mission!.spec.orders).toEqual([{ tick: 521, group, order }]);
  expect(directStep(w, key).actions.map((a) => a.group)).toEqual([group, group]);
  expect(countResponders(w)).toEqual([]);
  return w;
}

describe('Choosing who answers the center', () => {
  it('counts riders passing through before dispatch and gives the order no credit for their movement', () => {
    const w = choose('riders', 1);
    const history = new PostControl(180);
    until(w, 1191);
    const s = w.mission!.current;
    const r = s.reinforcements![0];
    expect(r).toMatchObject({ unit: 9, post: 1, at: 1191, status: 'called' });
    expect(s.groups[9].post).toBe(0);
    expect(s.groups[9].field!.inside).toBe(0);
    const digest = w.getStateDigest();
    history.onCall(w);
    expect(w.getStateDigest()).toBe(digest);
    const counts = history.callCounts(w.tick)!;
    expect(counts).toEqual([{ source: 0, tick: 1191, unit: 9, post: 1, inside: 76, people: 100 }]);
    expect(history.callCounts(w.tick - 1)).toEqual([]);
    expect(describeCall(w, 1, r, counts)).toBe('');
    expect(describeCall(w, 0, { ...r, at: 1192 }, counts)).toBe('');
    expect(describeCall(w, 0, r, [{ ...counts[0], source: 3 }])).not.toContain('already inside');
    expect(describeCall(w, 0, r, counts)).toContain('76 of 100 already inside');
    expect(tape(w, 1)).toHaveLength(0);
    expect(tape(w)[0].statusLabel).toBe('Help requested');
    w.step();
    expect(countResponders(w)).toEqual([]);
    expect(w.mission!.current.reinforcements![0]).toMatchObject({ status: 'arrived', at: 1192, inside: 78 });
    const step = directStep(w, 'riders', counts);
    expect(step.advice).toContain('76 of 100 already inside');
    expect(step.advice).toContain('First count after orders · 78 of 100 at the post');
    expect(step.advice).not.toContain('reached');
    expect(tape(w)[0].statusLabel).toBe('In place on first count');
    expect(tape(w)[0].physicalTick).toBeUndefined();
    expect(directResult(w, 'riders', counts).title).toBe('Cavalry');
    expect(directResult(w, 'riders', counts).remaining).toMatch(/^At 0:59\.60 ·/);
    expect(directResult(w, 'riders', counts).remaining).toMatch(/Riders 100\/100 · Spears 200\/200/);
    history.truncate(1190);
    expect(history.callCounts(1192)).toBeUndefined();
    expect(directStep(w, 'riders', history.callCounts(1192)).advice).not.toContain('already inside');
    expect(directStep(w, 'riders').advice).toContain('First count');
  }, 120000);
  it('still records a later threshold crossing when fewer than half were already at the post', () => {
    const w = choose('gallop', 1);
    until(w, 1178);
    const counts = countResponders(w);
    expect(counts).toMatchObject([{ inside: 42, people: 100 }]);
    w.step();
    expect(w.mission!.current.reinforcements![0].status).toBe('sent');
    until(w, 1190);
    const step = directStep(w, 'gallop', counts);
    expect(step.advice).toContain('42 of 100 already inside');
    expect(step.advice).toContain('50 of 100 reached the post by 0:59.50');
    expect(tape(w)[0].physicalTick).toBe(1190);
    expect(directResult(w, 'gallop', counts).remaining).toContain('42 of 100 already inside');
  }, 120000);
  it('marks the other group and allows a handback before dispatch', () => {
    const w = choose('riders', 0);
    expect(directResult(w, 'riders').title).toBe('Spears');
    expect(w.mission!.queue(w, 8, 'release')).toBe(true);
    w.step();
    expect(w.mission!.current.reinforcements![0].status).toBe('cancelled');
    expect(directResult(w, 'riders').title).toBe('Plan cancelled');
    expect(countResponders(w)).toEqual([]);
  }, 120000);
  it('compares both choices at a shared finish even when delegation was tried first', () => {
    const runs = new Map([['Delegated', Uint8Array.from([0, 0, 0])]]);
    runs.set('Spears', Uint8Array.from([1, 2]));
    expect(comparePosts(runs)).toContain('Spears vs delegating');
    runs.set('Cavalry', Uint8Array.from([2, 2, 1]));
    expect(comparePosts(runs)).toBe(
      'Cavalry vs spears through 0:00.10\nTime held · West −0.05s · Center +0.05s',
    );
  });
});
