import { beforeAll, describe, expect, it } from 'vitest';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { fieldScenario } from '../apps/web/src/livemap/fieldGames.js';
import { fieldStep } from '../apps/web/src/livemap/fieldStep.js';
import { describeReply } from '../apps/web/src/command/fieldReply.js';

function fresh(seed: number) {
  const game = fieldScenario('wait');
  game.seed = seed;
  return new BattleSimulation(game, false);
}
const step = (w: BattleSimulation) => fieldStep(w, 'wait');
const reach = (w: BattleSimulation, tick: number) => {
  while (w.tick < tick && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(tick);
};
type Snap = ReturnType<BattleSimulation['captureSnapshot']>;
let prefix: Snap;
beforeAll(() => {
  const w = fresh(68900004);
  expect(step(w).stop).toBe(1119);
  reach(w, 1119);
  prefix = w.captureSnapshot();
});
function atChoice() {
  const w = fresh(68900004);
  w.resumeMission(structuredClone(prefix));
  return w;
}
function decline() {
  const w = atChoice();
  expect(step(w).canAsk).toBe(true);
  expect(w.mission!.queue(w, 1, 'ask-combine')).toBe(true);
  expect(step(w).stop).toBe(1120);
  expect(step(w).canAsk).toBe(false);
  w.step();
  expect(step(w).first?.status).toBe('refused');
  return w;
}
describe('A second request belongs to the player', () => {
  it('reports a recent order without exposing another army, making a promise or resubmitting', () => {
    const w = decline();
    const earlier = step(w).first!;
    const old = w.getStateDigest();
    expect(describeReply(w, 0, earlier)).toMatch(/Declined.*1:01/);
    expect(describeReply(w, 1, earlier)).toBe('');
    expect(w.getStateDigest()).toBe(old);
    expect(step(w).canAsk).toBe(true);
    expect(step(w).stop).toBeUndefined();
    reach(w, 1220);
    expect(step(w).canAsk).toBe(false);
    expect(step(w).second).toBeUndefined();
    expect(describeReply(w, 0, earlier)).not.toContain('1:01');
    expect(w.mission!.spec.orders).toHaveLength(1);
    expect(w.mission!.current.fieldOrders).toHaveLength(1);
  });
  it('replays the second request, keeps the earlier refusal and changes the real archer target', () => {
    const w = decline();
    const first = w.mission!.current.groups[4].field!.order;
    const priorZ = first.z;
    expect(w.mission!.queue(w, 1, 'ask-combine')).toBe(true);
    expect(step(w).canAsk).toBe(false);
    expect(step(w).repeated).toBe(true);
    expect(w.mission!.spec.orders.map((o) => o.tick)).toEqual([1120, 1121]);
    const game = fieldScenario('wait');
    game.mission!.orders = structuredClone(w.mission!.spec.orders);
    const restored = new BattleSimulation(game, false);
    restored.resumeMission(structuredClone(w.captureSnapshot()));
    reach(restored, 1220);
    reach(w, 1220);
    expect(restored.getStateDigest()).toEqual(w.getStateDigest());
    expect(step(w).first?.status).toBe('refused');
    expect(step(w).second?.status).toBe('accepted');
    expect(describeReply(w, 0, step(w).second!)).toContain('Right Archers received a cover order');
    expect(w.mission!.current.groups[4].field!.order.z - priorZ).toBeCloseTo(-13.44);
  });
  it('lets a player hold or a handoff close the retry and never reuses the request for another start', () => {
    const w = decline();
    expect(fieldStep(w, 'link').canAsk).toBe(false);
    const mem = w.mission!.current.generalDecision!.sides[0].chain!.commanders[1];
    const original = mem.members;
    mem.members = original.filter((i) => i !== 1);
    expect(step(w).canAsk).toBe(false);
    mem.members = original;
    expect(w.mission!.queue(w, 1, 'hold')).toBe(true);
    expect(step(w).canAsk).toBe(false);
    reach(w, 1220);
    expect(w.mission!.current.groups[1].lock).toBe('hold');
    expect(w.mission!.current.fieldOrders).toHaveLength(1);
  });
  it('does not infer a delay when the archers already received the cover assignment', () => {
    const w = fresh(68900001);
    reach(w, 1119);
    expect(w.mission!.queue(w, 1, 'ask-combine')).toBe(true);
    w.step();
    const report = step(w).first!;
    const before = digestState(w.captureSnapshot());
    expect(describeReply(w, 0, report)).toMatch(/already have cover orders/);
    expect(digestState(w.captureSnapshot())).toBe(before);
  });
});
