import { expect, it } from 'vitest';
import {
  mixedCrossing,
  riverValley,
  validateScenario,
  parseScenarioJson,
  serializeScenario,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  evaluateCrossingOptions,
  selectV4Crossing,
  setCrossingDamaged,
  stepBridgeTraffic,
} from '@battlelab/simulation-core';

it('keeps unreported opponents out of friendly estimates and yielding, but counts friendly queues and seen threats', () => {
  const world = new BattleSimulation(riverValley(), false);
  const s = world.v4Movement!;
  const bridge = world.terrain.crossings.find((c) => c.isBridge)!;
  const actor = world.formations[0],
    enemy = world.formations.find((f) => f.armyId !== actor.armyId)!;
  const query = (contact = false) =>
    evaluateCrossingOptions(
      world.terrain,
      24,
      52,
      90,
      -120,
      actor,
      world.formations,
      s,
      contact ? { x: 0, z: 0 } : null,
    )!;
  const before = query();
  actor.centroidX = bridge.x;
  actor.centroidZ = bridge.z + 35;
  actor.movement.goalZ = -92;
  actor.movement.phase = 'advance';
  enemy.centroidX = bridge.x;
  enemy.centroidZ = bridge.z - 5;
  enemy.movement.goalZ = 75;
  enemy.movement.phase = 'advance';
  stepBridgeTraffic(world, s);
  expect(s.queues[bridge.id]).toEqual(expect.arrayContaining([actor.index, enemy.index]));
  expect(s.yields[actor.index]).toBeUndefined();
  expect(query()).toEqual(before);
  const atBridge = (c: ReturnType<typeof query>) => c.options.find((k) => k.crossingId === bridge.id)!;
  expect(atBridge(query(true)).contestedPenalty).toBeGreaterThan(0);
  s.queues[bridge.id].push(1, 2, 3);
  expect(atBridge(query()).occupiedLanePenalty).toBeGreaterThan(atBridge(before).occupiedLanePenalty);
  enemy.movement.goalZ = 0;
  expect(s.yields[actor.index]).toBeUndefined();
});

it('keeps a route on small changes and holds if all three approaches close', () => {
  const w = new BattleSimulation(riverValley(), false);
  const s = w.v4Movement!,
    f = w.formations[1];
  const first = selectV4Crossing(w, f, 0, -90, s)!;
  expect(first).toBeDefined();
  const rival = w.terrain.crossings.find((c) => c.id !== first.id)!;
  w.tick = s.config.crossingCommitTicks + 1;
  const view = evaluateCrossingOptions(w.terrain, f.centroidX, f.centroidZ, -350, -90, f, w.formations, s)!;
  const ratio =
    view.chosen.effectiveCost / view.options.find((c) => c.crossingId === first.id)!.effectiveCost;
  expect(view.chosen.crossingId).not.toBe(first.id);
  expect(ratio).toBeGreaterThan(0.82);
  expect(ratio).toBeLessThan(1);
  expect(selectV4Crossing(w, f, -350, -90, s)?.id).toBe(first.id);
  setCrossingDamaged(s, first.id, true);
  expect(selectV4Crossing(w, f, rival.x, -110, s)?.id).not.toBe(first.id);
  for (const c of w.terrain.crossings) setCrossingDamaged(s, c.id, true);
  expect(selectV4Crossing(w, f, 0, -100, s)).toBeUndefined();
});

it('starts traffic before tick zero, validates a resumed checkpoint and keeps portable replay and player locks consistent', () => {
  const sc = riverValley(68500001);
  const w = new BattleSimulation(sc, false);
  expect(w.v4Movement!.lastTrafficTick).toBe(-1);
  for (let i = 0; i < 50; i++) w.step();
  expect(w.mission!.queue(w, 0, 'hold')).toBe(true);
  for (let i = 0; i < 40; i++) w.step();
  expect(w.mission!.current.groups[0].lock).toBe('hold');
  const snap = structuredClone(w.captureSnapshot());
  expect(snap.v4Movement!.lastTrafficTick).toBe(90);
  const t = new BattleSimulation(structuredClone(w.scenario), false);
  t.resumeMission(snap);
  for (let i = 0; i < 80; i++) {
    w.step();
    t.step();
  }
  expect(w.getStateDigest()).toBe(t.getStateDigest());
  expect(w.mission!.queue(w, 0, 'release')).toBe(true);
  for (let i = 0; i < 60; i++) w.step();
  expect(w.mission!.current.groups[0].lock).toBeNull();
  const restored = parseScenarioJson(serializeScenario(w.scenario)).value!;
  const play = new BattleSimulation(restored, false);
  while (play.tick < w.tick) play.step();
  expect(play.getStateDigest()).toBe(w.getStateDigest());
  for (const corrupt of [
    (a: typeof snap) => {
      delete a.v4Movement;
    },
    (a: typeof snap) => {
      a.v4Movement!.config.congestionWeight = 2;
    },
    (a: typeof snap) => {
      a.v4Movement!.queues.central_bridge = [1, 1];
    },
    (a: typeof snap) => {
      a.v4Movement!.lastTrafficTick++;
    },
    (a: typeof snap) => {
      a.v4Movement!.yields['0'] = {
        crossingId: 'central_bridge',
        formationIdx: 0,
        yieldToIdx: 11,
        sinceTick: 10,
        expiresTick: 170,
      };
    },
  ]) {
    const other = structuredClone(snap);
    corrupt(other);
    expect(() => t.resumeMission(other)).toThrow(/checkpoint/);
  }
  const old = new BattleSimulation(mixedCrossing(), false);
  expect(old.v4Movement).toBeUndefined();
  expect(() => old.resumeMission(snap)).toThrow();
  for (const edit of [{ traffic: 'secret' }, { district: true }]) {
    const bad = structuredClone(sc);
    Object.assign(bad.mission!, edit);
    expect(validateScenario(bad).ok).toBe(false);
  }
}, 90000);
